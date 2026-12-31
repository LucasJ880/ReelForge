import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { HOOK_ANGLE_IDS } from "@/lib/create/hook-angles";
import {
  DIRECTOR_DESCRIPTION_MAX,
  DIRECTOR_DESCRIPTION_MIN,
  DIRECTOR_LINE_DURATIONS,
} from "@/lib/video-generation/director-line-policy";
import { SPOKEN_LANGUAGES } from "@/lib/video-generation/spoken-language";
import { requireAuth } from "@/lib/api-auth";
import { isInternalRole } from "@/lib/auth-role-policy";
import {
  createStoryboardRun,
  findResumableStoryboardRunForUser,
  getStoryboardRunForUser,
  StoryboardRequestError,
} from "@/lib/video-generation/storyboard-service";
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
 * needed to rehydrate the studio form.
 */
export async function GET() {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  try {
    const resume = await findResumableStoryboardRunForUser(guard.session.user.id);
    return NextResponse.json({ ok: true, resume });
  } catch (error) {
    if (error instanceof StoryboardRequestError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status },
      );
    }
    console.error("[storyboards:GET]", error);
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", error: "暂时无法读取故事板。" },
      { status: 500 },
    );
  }
}

const createSchema = z.object({
  prompt: z.string().trim().min(DIRECTOR_DESCRIPTION_MIN).max(DIRECTOR_DESCRIPTION_MAX),
  /// 导演线路只做 15 / 30 秒（都是整条一次生成）
  /// 导演线路做得了的时长，和创作页、服务层用同一张表
  durationSec: z.number().int().refine((value) => DIRECTOR_LINE_DURATIONS.includes(value)),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]),
  sourceAssetIds: z.array(z.string().min(1).max(200)).max(9).default([]),
  /// 主播参考图（P02-D(s)）：最多 4 张，开关 STORYBOARD_PERSON_REFS 决定谁能传（默认 off → 非空即 400）。
  personAssetIds: z.array(z.string().min(1).max(200)).max(STORYBOARD_PERSON_REFS_MAX).default([]),
  approvalPolicy: z.enum(["MANUAL", "AUTO"]).default("MANUAL"),
  purpose: z.string().trim().min(1).max(200).optional(),
  /// 已定的口播稿：只给镜头卡按台词顺序排镜头、标谁说话（上限与统一创作请求的口播稿一致）。
  voiceoverScript: z.string().trim().max(2_000).optional(),
  /// 创作页选的风格模板（不传 / null = 自动匹配）：决定走不走导演线路（见 director-line-policy）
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
    const idempotencyKey = req.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey || idempotencyKey.length > 200) {
      return NextResponse.json(
        { ok: false, code: "IDEMPOTENCY_KEY_REQUIRED", error: "缺少有效的提交标识。" },
        { status: 400 },
      );
    }
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, code: "VALIDATION_FAILED", error: "故事板参数不完整或格式不正确。" },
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
        // 创作台直接发起：计入每小时限流（批量内部准备不走这个入口）。
        userInitiated: true,
      });
      if (machineTaskId) {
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
      if (error instanceof StoryboardRequestError) {
        return NextResponse.json(
          { ok: false, code: error.code, error: error.message },
          { status: error.status },
        );
      }
      console.error("[storyboards:POST]", error);
      return NextResponse.json(
        { ok: false, code: "INTERNAL_ERROR", error: "暂时无法创建故事板。" },
        { status: 500 },
      );
    }
  };
}

/// 建 run 会先写镜头脚本（导演线路：最多三稿看图的模型调用，有 200 秒的总预算，写不成退回镜头卡）
/// 或设计镜头卡（LLM，≤40s 超时退回模板），再同步提交第 0 帧，给足预算。
export const maxDuration = 300;

export const POST = createStoryboardPostHandler();
