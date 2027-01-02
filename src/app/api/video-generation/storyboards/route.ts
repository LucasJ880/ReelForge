import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { HOOK_ANGLE_IDS } from "@/lib/create/hook-angles";
import {
  DIRECTOR_DESCRIPTION_MAX,
  DIRECTOR_DESCRIPTION_MIN,
  DIRECTOR_LINE_DURATIONS,
} from "@/lib/video-generation/director-line-policy";
import { SPOKEN_LANGUAGES } from "@/lib/video-generation/spoken-language";
import type { CustomerErrorTextCode } from "@/i18n/error-copy";
import { getServerLocale } from "@/i18n/server";
import { storyboardErrorResponse } from "@/lib/api/storyboard-error-response";
import { requireAuth } from "@/lib/api-auth";
import { isInternalRole } from "@/lib/auth-role-policy";
import { isQuotaExemptSession } from "@/lib/services/quota-service";
import {
  cancelStoryboardSubmission,
  createStoryboardRun,
  findResumableStoryboardRunForUser,
  findStoryboardRunToResume,
  getStoryboardRunForUser,
} from "@/lib/video-generation/storyboard-service";
import { storyboardWritingState } from "@/lib/video-generation/storyboard-writing-claim";
import {
  attachMachineVideoTaskStoryboard,
  findLinkedMachineVideoStoryboard,
  MachineVideoTaskError,
} from "@/lib/services/machine-video-task-service";
import {
  STORYBOARD_PERSON_REFS_MAX,
  canSubmitStoryboardPersonRefs,
  storyboardPersonRefsMode,
} from "@/lib/video-generation/storyboard-person-refs";

/**
 * Resume entry point: returns the caller's most recent single-video storyboard
 * that is still worth showing after a page refresh (generating, awaiting
 * approval, approved-but-undispatched, or failed), plus the creation context
 * needed to rehydrate the studio form. `?run=<id>` asks for that round instead
 * (the library lists every waiting round); `resume: null` = nothing to pick up.
 *
 * 带着 `Idempotency-Key` 来问的，是刷新之后在等那一次提交的页面：另外告诉它这一次还在不在写（`writing`）、
 * 是不是取消了（`cancelled`），没写成的不用干等几分钟。
 */
export async function GET(req: NextRequest) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  const runId = req.nextUrl.searchParams.get("run");
  const idempotencyKey = readIdempotencyKey(req);
  try {
    /// 先看登记、再找那一轮（和 joinStoryboardBeingWritten 同一个顺序）：反过来的话，两次读之间刚写完的那一份，会被看成「没在写、也没有」
    const submission = idempotencyKey ? await storyboardWritingState(guard.session.user.id, idempotencyKey) : undefined;
    const resume = runId
      ? await findStoryboardRunToResume(guard.session.user.id, runId)
      : await findResumableStoryboardRunForUser(guard.session.user.id);
    return NextResponse.json({
      ok: true,
      resume,
      ...(idempotencyKey ? { writing: submission === "writing", cancelled: submission === "cancelled" } : {}),
    });
  } catch (error) {
    return storyboardErrorResponse(error, "GET");
  }
}

function readIdempotencyKey(req: NextRequest): string | null {
  const key = req.headers.get("idempotency-key")?.trim();
  return key && key.length <= 200 ? key : null;
}

function idempotencyKeyRequired() {
  return NextResponse.json(
    { ok: false, code: "IDEMPOTENCY_KEY_REQUIRED", error: "缺少有效的提交标识。" },
    { status: 400 },
  );
}

/**
 * 取消请求头里那把幂等键的那一次提交。脚本还在写的时候页面还不知道是哪一轮，只有这把键；
 * 已经拿到故事板的用 `[id]/cancel`。`cancelled: false` = 没有这次提交，什么也没停。
 */
export async function DELETE(req: NextRequest) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  const idempotencyKey = readIdempotencyKey(req);
  if (!idempotencyKey) return idempotencyKeyRequired();
  try {
    const cancelled = await cancelStoryboardSubmission(guard.session.user.id, idempotencyKey);
    return NextResponse.json({ ok: true, cancelled });
  } catch (error) {
    return storyboardErrorResponse(error, "DELETE");
  }
}

const createSchema = z.object({
  prompt: z.string().trim().min(DIRECTOR_DESCRIPTION_MIN).max(DIRECTOR_DESCRIPTION_MAX),
  /// 导演线路做得了的时长，和创作页、服务层用同一张表
  durationSec: z.number().int().refine((value) => DIRECTOR_LINE_DURATIONS.includes(value)),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]),
  sourceAssetIds: z.array(z.string().min(1).max(200)).max(9).default([]),
  /// 主播参考图（P02-D(s)）：最多 4 张，开关 STORYBOARD_PERSON_REFS 决定谁能传（默认 off → 非空即 400）。
  personAssetIds: z.array(z.string().min(1).max(200)).max(STORYBOARD_PERSON_REFS_MAX).default([]),
  approvalPolicy: z.enum(["MANUAL", "AUTO"]).default("MANUAL"),
  purpose: z.string().trim().min(1).max(200).optional(),
  /// 已定的口播稿：写手一字不改地照念（上限与统一创作请求的口播稿一致）。
  voiceoverScript: z.string().trim().max(2_000).optional(),
  /// 创作页选的风格（不传 / null = 由写手定，见 director-line-policy）
  styleTemplateId: z.string().trim().max(60).nullable().optional(),
  /// 台词用哪种语言念（2026-12-31）。不传 = 按描述猜（旧页面、机器入口）
  spokenLanguage: z.enum(SPOKEN_LANGUAGES).optional(),
  /// 商家点名要的开场（痛点 / 结果前置 / 细节 / 对比）：单独一项，不再混在描述里让写手自己找
  openingAngle: z.enum(HOOK_ANGLE_IDS).optional(),
  /// 品牌名与行动指引：写手用来写最后一句，并保证品牌名不进画面
  brandName: z.string().trim().min(1).max(80).optional(),
  callToAction: z.string().trim().min(1).max(120).optional(),
  /// 机器视频任务的人工确认入口。有值时复用这一轮故事板，不另开任务。
  machineTaskId: z.string().trim().min(8).max(32).optional(),
}).strict();

/** 哪一项没填对：说得出具体原因的单独给 reason，界面就不用只说「有内容不完整」。 */
function invalidFieldReason(issues: readonly z.ZodIssue[]): CustomerErrorTextCode | undefined {
  if (issues.some((issue) => issue.path[0] === "prompt" && issue.code !== "too_big")) return "DESCRIPTION_TOO_SHORT";
  if (issues.some((issue) => issue.path[0] === "durationSec")) return "DURATION_NOT_SUPPORTED";
  return undefined;
}

interface StoryboardPostDependencies {
  requireAuth: typeof requireAuth;
  createStoryboardRun: typeof createStoryboardRun;
  personRefsMode: typeof storyboardPersonRefsMode;
  findLinkedMachineVideoStoryboard: typeof findLinkedMachineVideoStoryboard;
  attachMachineVideoTaskStoryboard: typeof attachMachineVideoTaskStoryboard;
  getStoryboardRunForUser: typeof getStoryboardRunForUser;
}

const defaultPostDependencies: StoryboardPostDependencies = {
  requireAuth,
  createStoryboardRun,
  personRefsMode: storyboardPersonRefsMode,
  findLinkedMachineVideoStoryboard,
  attachMachineVideoTaskStoryboard,
  getStoryboardRunForUser,
};

export function createStoryboardPostHandler(
  overrides: Partial<StoryboardPostDependencies> = {},
) {
  const dependencies = { ...defaultPostDependencies, ...overrides };
  return async function storyboardPost(req: NextRequest) {
    const guard = await dependencies.requireAuth();
    if (!guard.ok) return guard.response;
    const idempotencyKey = readIdempotencyKey(req);
    if (!idempotencyKey) return idempotencyKeyRequired();
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_FAILED",
          reason: invalidFieldReason(parsed.error.issues),
          error: "故事板参数不完整或格式不正确。",
        },
        { status: 400 },
      );
    }
    try {
      const { machineTaskId, ...storyboardInput } = parsed.data;
      if (machineTaskId) {
        const linkedRunId = await dependencies.findLinkedMachineVideoStoryboard(
          guard.session.user.id,
          machineTaskId,
        );
        if (linkedRunId) {
          const run = await dependencies.getStoryboardRunForUser(
            linkedRunId,
            guard.session.user.id,
          );
          return NextResponse.json({ ok: true, run });
        }
      }
      const run = await dependencies.createStoryboardRun({
        userId: guard.session.user.id,
        idempotencyKey,
        ...storyboardInput,
        // 主播参考图的放行由路由按开关 + 角色算好；service 在幂等回放之后才校验，
        // 同一键的旧请求刷新重提不会因为开关关掉而 400。
        personRefsAllowed: canSubmitStoryboardPersonRefs({
          mode: dependencies.personRefsMode(),
          isInternal: isInternalRole(guard.session.user.role),
        }),
        // 创作台直接发起：计入限流（机器开拍不走这个入口）。
        userInitiated: true,
        quotaExempt: isQuotaExemptSession(guard.session),
        interfaceLocale: await getServerLocale(),
      });
      /// 写到一半就取消的那一轮不挂到机器任务上：挂上去这个任务就跟着取消了，商家改完描述再点也写不出新的
      if (machineTaskId && run.status !== "CANCELLED") {
        await dependencies.attachMachineVideoTaskStoryboard({
          userId: guard.session.user.id,
          taskId: machineTaskId,
          storyboardRunId: run.id,
        });
      }
      return NextResponse.json({ ok: true, run }, { status: 201 });
    } catch (error) {
      if (error instanceof MachineVideoTaskError) {
        return NextResponse.json(error.body, { status: error.status });
      }
      return storyboardErrorResponse(error, "POST");
    }
  };
}

/// 建 run 会先写镜头脚本（最多三稿看图的模型调用，有 200 秒的总预算），再同步提交第一张开场画面；
/// 同一次提交重复交来的那一个在这里等着写完（最多 220 秒），给足预算。
export const maxDuration = 300;

export const POST = createStoryboardPostHandler();
