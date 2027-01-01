import { Prisma } from "@prisma/client";
import { customerApiError, type CustomerApiError } from "@/lib/contracts/customer-api";
import {
  hashMachineVideoRequest,
  type MachineVideoCreateRequest,
  type MachineVideoTaskView,
} from "@/lib/contracts/machine-video-api";
import { readSpokenLanguageNote, withSpokenLanguageNote } from "@/lib/create/spoken-language-note";
import { isDemoAccountEmail } from "@/lib/demo-account";
import { db } from "@/lib/db";
import {
  isoWeekWindowKey,
  machineAutoStartBucketKey,
  machineAutoStartWeeklyLimit,
} from "@/lib/machine-video-auto-start";
import {
  RateLimitExceededError,
  bumpRateLimit,
  releaseRateLimit,
} from "@/lib/services/rate-limit-service";
import {
  DIRECTOR_LINE_BLOCKER_MESSAGE,
  DIRECTOR_LINE_DURATIONS,
  directorLineBlocker,
} from "@/lib/video-generation/director-line-policy";
import {
  MediaAssetNotFoundError,
  MediaAssetTypeError,
  resolveOwnedImageAssets,
} from "@/lib/services/media-asset-service";
import { projectMachineVideoTask } from "@/lib/services/machine-video-task-status";
import { isCurrentSegmentJob } from "@/lib/video-generation/segment-redo";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

export class MachineVideoTaskError extends Error {
  readonly status: number;
  readonly body: CustomerApiError;

  constructor(status: number, body: CustomerApiError) {
    super(body.error);
    this.name = "MachineVideoTaskError";
    this.status = status;
    this.body = body;
  }
}

export interface MachineVideoTaskRecord {
  id: string;
  userId: string;
  idempotencyKey: string;
  requestHash: string;
  prompt: string;
  voiceoverScript: string | null;
  durationSec: number;
  aspectRatio: string;
  assetIds: string[];
  storyboardRunId: string | null;
}

/** 机器开拍任务跟着任务一起建的那一行自动化记录（同一个事务）。 */
export interface MachineVideoAutomationSeed {
  styleTemplateId: string | null;
  weeklyWindowKey: string;
}

export interface MachineVideoTaskStore {
  findUser(userId: string): Promise<{ id: string; email: string; disabledAt: Date | null } | null>;
  findByIdempotency(userId: string, idempotencyKey: string): Promise<MachineVideoTaskRecord | null>;
  /// 带 automation 时任务行与自动化行必须在同一个事务里建：机器开拍任务不能没有自动化记录
  insert(record: MachineVideoTaskRecord, automation?: MachineVideoAutomationSeed): Promise<MachineVideoTaskRecord>;
  findOwnedImageIds(userId: string, assetIds: readonly string[]): Promise<string[]>;
  /// 占一个每周名额；超了返回 false（并且不留下多占的计数）
  takeWeeklySlot(bucketKey: string, windowKey: string, limit: number): Promise<boolean>;
  releaseWeeklySlot(bucketKey: string, windowKey: string): Promise<void>;
}

export interface MachineVideoTaskCreateResult {
  view: MachineVideoTaskView;
  replayed: boolean;
  httpStatus: 200 | 201;
}

function taskError(
  status: number,
  code: CustomerApiError["code"],
  message: string,
  action: CustomerApiError["action"],
  retryable = false,
): MachineVideoTaskError {
  return new MachineVideoTaskError(
    status,
    customerApiError({ code, message, retryable, action }),
  );
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
    || (error instanceof Error && error.message === "MACHINE_VIDEO_TASK_CONFLICT");
}

function replayOrConflict(
  existing: MachineVideoTaskRecord,
  requestHash: string,
  autoStart = false,
): MachineVideoTaskCreateResult {
  if (existing.requestHash !== requestHash) {
    throw taskError(
      409,
      "IDEMPOTENCY_CONFLICT",
      "这个提交标识已经用于另一份文案或参数。",
      "fix_request",
    );
  }
  return {
    httpStatus: 200,
    replayed: true,
    view: projectMachineVideoTask({
      taskId: existing.id,
      viewerUserId: existing.userId,
      storyboard: existing.storyboardRunId
        ? { status: "GENERATING" }
        : null,
      brief: null,
      finalVideo: null,
      jobs: [],
      /// 哈希里带着 autoStart：同键同哈希的回放，原任务一定也是机器开拍
      ...(autoStart ? { automation: { state: existing.storyboardRunId ? "STORYBOARD" : "QUEUED" } } : {}),
    }),
  };
}

/** 机器开拍能不能做，建任务之前就说清楚（导演线路的同一条判断）。 */
function autoStartValidationError(request: MachineVideoCreateRequest, assetCount: number): MachineVideoTaskError | null {
  if (!DIRECTOR_LINE_DURATIONS.includes(request.durationSec)) {
    return taskError(400, "VALIDATION_FAILED", "机器开拍只做 15 秒和 30 秒的片，请把 durationSec 改成 15 或 30。", "fix_request");
  }
  const blocked = directorLineBlocker({
    durationSec: request.durationSec,
    productImageCount: assetCount,
    personImageCount: 0,
    styleTemplateId: request.styleTemplateId ?? null,
  });
  if (blocked === "no_product_photo") {
    return taskError(400, "VALIDATION_FAILED", "机器开拍至少要一张这个账号自己的商品实拍图（assetIds）。", "fix_request");
  }
  if (blocked === "template") {
    return taskError(400, "VALIDATION_FAILED", "styleTemplateId 不是现有的风格，请换一个，或不带它（自动匹配）。", "fix_request");
  }
  if (blocked) {
    return taskError(400, "VALIDATION_FAILED", DIRECTOR_LINE_BLOCKER_MESSAGE[blocked], "fix_request");
  }
  return null;
}

/**
 * 幂等创建只写任务行。回放同一键时如果故事板已经挂上，调用方应改读查询接口；
 * 这里在「刚插入 / 尚未挂故事板」时返回待确认。已挂故事板的回放由
 * `createMachineVideoTask` 再读一次真实状态，避免把进行中的任务说成尚未确认。
 */
export async function createMachineVideoTaskWithStore(
  store: MachineVideoTaskStore,
  input: {
    userId: string;
    idempotencyKey: string;
    request: MachineVideoCreateRequest;
    now?: Date;
  },
): Promise<MachineVideoTaskCreateResult> {
  const user = await store.findUser(input.userId);
  if (!user || user.disabledAt || isDemoAccountEmail(user.email)) {
    throw taskError(403, "FORBIDDEN", "当前凭证不能创建视频任务。", "contact_support");
  }
  const assetIds = [...new Set(input.request.assetIds)];
  if (assetIds.length > 0) {
    const owned = await store.findOwnedImageIds(input.userId, assetIds);
    if (owned.length !== assetIds.length) {
      throw taskError(404, "RESOURCE_NOT_FOUND", "素材不存在或无权使用。", "contact_support");
    }
  }
  const autoStart = input.request.autoStart === true;
  if (autoStart) {
    const invalid = autoStartValidationError(input.request, assetIds.length);
    if (invalid) throw invalid;
  }
  const requestHash = hashMachineVideoRequest({ ...input.request, assetIds });
  const existing = await store.findByIdempotency(input.userId, input.idempotencyKey);
  if (existing) return replayOrConflict(existing, requestHash, autoStart);

  /// 机器开拍：只给真正新建的任务占名额（同键回放在上面已经返回，不占）
  let slot: { bucketKey: string; windowKey: string } | null = null;
  if (autoStart) {
    const limit = machineAutoStartWeeklyLimit();
    if (limit == null) {
      throw taskError(403, "FORBIDDEN", "这个账号还没有开通机器开拍。可以不带 autoStart 创建任务，再到创作台确认开拍。", "contact_support");
    }
    const bucketKey = machineAutoStartBucketKey(input.userId);
    const windowKey = isoWeekWindowKey(input.now ?? new Date());
    if (!(await store.takeWeeklySlot(bucketKey, windowKey, limit))) {
      throw taskError(
        429,
        "RATE_LIMITED",
        `机器开拍每周最多 ${limit} 条，本周已经用完，下周一（UTC）自动恢复。这次没有创建任务。`,
        "retry",
        true,
      );
    }
    slot = { bucketKey, windowKey };
  }

  const record: MachineVideoTaskRecord = {
    id: "",
    userId: input.userId,
    idempotencyKey: input.idempotencyKey,
    requestHash,
    prompt: withSpokenLanguageNote(input.request.prompt.trim(), input.request.spokenLanguage),
    voiceoverScript: input.request.voiceoverScript?.trim() || null,
    durationSec: input.request.durationSec,
    aspectRatio: input.request.aspectRatio,
    assetIds,
    storyboardRunId: null,
  };
  try {
    const created = slot
      ? await store.insert(record, {
          styleTemplateId: input.request.styleTemplateId?.trim() || null,
          weeklyWindowKey: slot.windowKey,
        })
      : await store.insert(record);
    return {
      httpStatus: 201,
      replayed: false,
      view: projectMachineVideoTask({
        taskId: created.id,
        viewerUserId: created.userId,
        storyboard: null,
        brief: null,
        finalVideo: null,
        jobs: [],
        ...(slot ? { automation: { state: "QUEUED" } } : {}),
      }),
    };
  } catch (error) {
    /// 没建成（输给了并发的同键请求，或写库失败）：名额还回去
    if (slot) {
      await store.releaseWeeklySlot(slot.bucketKey, slot.windowKey).catch(() => {
        console.error("[machine-auto] weekly slot release failed after insert error");
      });
    }
    if (!isUniqueConflict(error)) throw error;
    const winner = await store.findByIdempotency(input.userId, input.idempotencyKey);
    if (!winner) {
      throw taskError(409, "IDEMPOTENCY_CONFLICT", "提交冲突，请换一个提交标识后重试。", "fix_request");
    }
    return replayOrConflict(winner, requestHash, autoStart);
  }
}

const prismaStore: MachineVideoTaskStore = {
  async findUser(userId) {
    return db.adminUser.findUnique({
      where: { id: userId },
      select: { id: true, email: true, disabledAt: true },
    });
  },
  async findByIdempotency(userId, idempotencyKey) {
    return db.machineVideoTask.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
  },
  async insert(record, automation) {
    const data = {
      userId: record.userId,
      idempotencyKey: record.idempotencyKey,
      requestHash: record.requestHash,
      prompt: record.prompt,
      voiceoverScript: record.voiceoverScript,
      durationSec: record.durationSec,
      aspectRatio: record.aspectRatio,
      assetIds: record.assetIds,
    };
    if (!automation) return db.machineVideoTask.create({ data });
    /// 任务行和自动化行一起建：驱动器只看自动化表，机器开拍任务不能缺这一行
    return db.$transaction(async (tx) => {
      const task = await tx.machineVideoTask.create({ data });
      await tx.machineVideoAutomation.create({
        data: {
          taskId: task.id,
          userId: task.userId,
          state: "QUEUED",
          styleTemplateId: automation.styleTemplateId,
          weeklyWindowKey: automation.weeklyWindowKey,
        },
      });
      return task;
    });
  },
  async findOwnedImageIds(userId, assetIds) {
    const assets = await resolveOwnedImageAssets({ userId, assetIds: [...assetIds] });
    return assets.map((asset) => asset.id);
  },
  async takeWeeklySlot(bucketKey, windowKey, limit) {
    try {
      await bumpRateLimit(bucketKey, windowKey, limit);
      return true;
    } catch (error) {
      if (!(error instanceof RateLimitExceededError)) throw error;
      /// bumpRateLimit 超了也会 +1：还回去，名额计数只记真正建成的任务
      await releaseRateLimit(bucketKey, windowKey);
      return false;
    }
  },
  async releaseWeeklySlot(bucketKey, windowKey) {
    await releaseRateLimit(bucketKey, windowKey);
  },
};

/** 表还没建（迁移没跑）时 Prisma 报 P2021：只让机器开拍不可用，普通任务照常。 */
export function isMissingTableError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export interface MachineVideoAutomationView {
  state: string;
  failureCode: string | null;
  failureMessage: string | null;
  failureRetryable: boolean | null;
  failureAction: string | null;
}

export async function readMachineVideoAutomationForTask(taskId: string): Promise<MachineVideoAutomationView | null> {
  try {
    return await db.machineVideoAutomation.findUnique({
      where: { taskId },
      select: {
        state: true,
        failureCode: true,
        failureMessage: true,
        failureRetryable: true,
        failureAction: true,
      },
    });
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
}

export async function createMachineVideoTask(input: {
  userId: string;
  idempotencyKey: string;
  request: MachineVideoCreateRequest;
}): Promise<MachineVideoTaskCreateResult> {
  const created = await createMachineVideoTaskWithStore(prismaStore, input);
  if (!created.replayed) return created;
  const existing = await prismaStore.findByIdempotency(input.userId, input.idempotencyKey);
  if (!existing) return created;
  const view = await readMachineVideoTask(input.userId, existing.id);
  return view ? { ...created, view } : created;
}

export async function readMachineVideoTask(
  userId: string,
  taskId: string,
): Promise<MachineVideoTaskView | null> {
  const task = await db.machineVideoTask.findFirst({
    where: { id: taskId, userId },
    select: {
      id: true,
      userId: true,
      storyboardRun: {
        select: {
          status: true,
          videoBrief: {
            select: {
              id: true,
              status: true,
              brandedVideoUrl: true,
              brandedAt: true,
              takedownAt: true,
              finalVideoUrl: true,
              finalVideo: { select: { status: true, stitchedVideoUrl: true } },
              videoJobs: {
                select: {
                  status: true,
                  submissionState: true,
                  submissionErrorClass: true,
                  errorMessage: true,
                  userSafeError: true,
                  outputVideoUrl: true,
                  replacesJobId: true,
                  supersededAt: true,
                  finalVideoId: true,
                },
              },
              contentAngle: {
                select: {
                  round: { select: { deliveryOrder: { select: { createdById: true } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!task) return null;
  const automation = await readMachineVideoAutomationForTask(task.id);
  const brief = task.storyboardRun?.videoBrief ?? null;
  const ownerUserId = brief?.contentAngle.round.deliveryOrder.createdById ?? task.userId;
  return projectMachineVideoTask({
    taskId: task.id,
    viewerUserId: userId,
    storyboard: task.storyboardRun ? { status: task.storyboardRun.status } : null,
    brief: brief
      ? {
          id: brief.id,
          ownerUserId,
          status: brief.status,
          brandedVideoUrl: brief.brandedVideoUrl,
          brandedAt: brief.brandedAt,
          takedownAt: brief.takedownAt,
          finalVideoUrl: brief.finalVideoUrl,
        }
      : null,
    finalVideo: brief?.finalVideo
      ? { status: brief.finalVideo.status, stitchedVideoUrl: brief.finalVideo.stitchedVideoUrl }
      : null,
    jobs: (brief?.videoJobs ?? []).filter((job) => isCurrentSegmentJob(job)),
    automation,
  });
}

export async function readMachineVideoTaskPrefill(userId: string, taskId: string): Promise<{
  prompt: string;
  /// 创建任务时指定的台词语言；没指定 → null，由创作页按自己的规则选
  spokenLanguage: SpokenLanguage | null;
  voiceoverScript: string | null;
  durationSec: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  assetIds: string[];
  storyboardRunId: string | null;
} | null> {
  const task = await db.machineVideoTask.findFirst({
    where: { id: taskId, userId },
    select: {
      prompt: true,
      voiceoverScript: true,
      durationSec: true,
      aspectRatio: true,
      assetIds: true,
      storyboardRunId: true,
    },
  });
  if (!task) return null;
  if (task.aspectRatio !== "9:16" && task.aspectRatio !== "16:9" && task.aspectRatio !== "1:1") {
    return null;
  }
  if (task.durationSec !== 15 && task.durationSec !== 30 && task.durationSec !== 60) return null;
  const { description, spokenLanguage } = readSpokenLanguageNote(task.prompt);
  return {
    prompt: description,
    spokenLanguage,
    voiceoverScript: task.voiceoverScript,
    durationSec: task.durationSec,
    aspectRatio: task.aspectRatio,
    assetIds: task.assetIds,
    storyboardRunId: task.storyboardRunId,
  };
}

export async function findLinkedMachineVideoStoryboard(
  userId: string,
  taskId: string,
): Promise<string | null> {
  const task = await db.machineVideoTask.findFirst({
    where: { id: taskId, userId },
    select: { storyboardRunId: true },
  });
  if (!task) {
    throw taskError(404, "RESOURCE_NOT_FOUND", "视频任务不存在。", "contact_support");
  }
  /// 机器开拍的任务由系统自己建故事板：创作台不再另建一轮，免得两边各出一套开场画面
  if (!task.storyboardRunId && (await readMachineVideoAutomationForTask(taskId))) {
    throw taskError(409, "INVALID_STATE", "这个视频任务会由系统自动开拍，不需要在这里生成故事板。", "refresh_status");
  }
  return task.storyboardRunId;
}

export async function attachMachineVideoTaskStoryboard(input: {
  userId: string;
  taskId: string;
  storyboardRunId: string;
}): Promise<void> {
  const attached = await db.machineVideoTask.updateMany({
    where: { id: input.taskId, userId: input.userId, storyboardRunId: null },
    data: { storyboardRunId: input.storyboardRunId },
  });
  if (attached.count === 1) return;
  const current = await db.machineVideoTask.findFirst({
    where: { id: input.taskId, userId: input.userId },
    select: { storyboardRunId: true },
  });
  if (current?.storyboardRunId === input.storyboardRunId) return;
  throw taskError(
    409,
    "INVALID_STATE",
    "这个视频任务已经进入确认流程。",
    "refresh_status",
  );
}

export function machineVideoAssetError(error: unknown): MachineVideoTaskError | null {
  if (error instanceof MediaAssetNotFoundError) {
    return taskError(404, "RESOURCE_NOT_FOUND", "素材不存在或无权使用。", "contact_support");
  }
  if (error instanceof MediaAssetTypeError) {
    return taskError(400, "VALIDATION_FAILED", "视频任务只接受图片素材。", "fix_request");
  }
  return null;
}

export function idempotencyKeyError(raw: string | null): MachineVideoTaskError | null {
  const key = raw?.trim() ?? "";
  if (!key || key.length > 200) {
    return taskError(400, "IDEMPOTENCY_KEY_REQUIRED", "缺少有效的提交标识。", "fix_request");
  }
  return null;
}
