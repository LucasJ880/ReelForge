import { randomUUID } from "node:crypto";
import { resolveVideoRouteCostSnapshot } from "@/lib/video-generation/video-route-cost";
import {
  creativeRecipeSnapshot,
  DEFAULT_BRAND_PLACEMENT,
} from "@/lib/video-generation/creative-recipe";
import {
  DeliveryOrderStatus,
  FinalVideoStatus,
  Prisma,
  ProviderSubmissionState,
  VideoBriefStatus,
  VideoJobStatus,
  VideoProvider,
  type VideoJob,
} from "@prisma/client";
import { db } from "@/lib/db";
import {
  classifyCustomerGenerationError,
  FRAME_QA_ERROR_PREFIX,
  SubmissionReconciliationRequiredError,
  type CustomerGenerationError,
} from "@/lib/api/customer-generation-error";
import { isMockVideoRuntime } from "@/lib/config/env";
import {
  parseDirectorPlan,
  type DirectorPlan,
  type SegmentPlan,
} from "@/lib/schemas/director-plan";
import { postProductionPlanSchema } from "@/lib/schemas/unified-input";
import {
  createVideoProviderByRouteSnapshot,
} from "@/lib/video-generation/providers";
import type {
  CreateVideoJobOptions,
  VideoJobStatusResult,
} from "@/lib/video-generation/providers/types";
import {
  asProviderSubmissionError,
  type ProviderSubmissionError,
} from "@/lib/video-generation/providers/submission-error";
import {
  createVideoRouteSnapshot,
  isRetiredVideoProviderAdapter,
  isRetiredVideoRouteId,
  readVideoRouteSnapshot,
  type PersistedVideoRouteSnapshotInput,
  type VideoRouteSnapshot,
} from "@/lib/video-generation/video-route-registry";
import {
  WATCHDOG_STALLED_PREFIX,
  WATCHDOG_STALLED_USER_ERROR,
  WATCHDOG_TIMEOUT_PREFIX,
  WATCHDOG_TIMEOUT_USER_ERROR,
  detectProviderStall,
  logStatusTransition,
  shouldGiveUpOnStatus,
  videoJobDeadlineMin,
} from "./video-watchdog";
import { isHistoricalDispatchQuarantined } from "./historical-dispatch-quarantine";
import { needsArchive } from "./clip-archive-service";
import { CUSTOMER_CANCEL_MESSAGE, CUSTOMER_CANCELLED_CLASS } from "./single-video-cancel-service";
import { isDeliveredBriefStatus } from "@/lib/video-generation/brief-delivery-state";
import type { Session } from "next-auth";
import { isDemoAccountEmail } from "@/lib/demo-account";
import {
  composeSegmentRedoPrompt,
  isCurrentSegmentJob,
  isSegmentRedoCandidate,
  SegmentRedoRejectedError,
  segmentRedoLogicalJobKey,
} from "@/lib/video-generation/segment-redo";
import { takeNotComposed } from "@/lib/video-generation/stitch-failure";
import {
  currentUsagePeriodKey,
  isQuotaEnforced,
  isQuotaExemptSession,
  resolveQuotaPlan,
  runSerializableQuotaTransaction,
} from "./quota-service";
import {
  chargeReturnedCredit,
  chargeSegmentRedoInTransaction,
  QuotaRechargeUnavailableError,
  refundFailedSegmentRedo,
} from "./quota-refund-service";
import { directorVideoReferenceUrls, readStoredDirectorScript } from "@/lib/video-generation/director-line";
import { classifyResubmitFailure } from "@/lib/video-generation/ack-reconcile-policy";
import {
  AUTO_RETRY_SCHEDULED_CLASS,
  AUTO_RETRY_SUBMITTED_CLASS,
  FAILURE_CONFIRMATION_WAIT_MS,
  UNCONFIRMED_FAILURE_FINAL_CLASS,
  autoRetryRefundedFailureEnabled,
  isUnconfirmedFailureClass,
  isUnconfirmedSupplierFailure,
  looksLikeContentRefusal,
  refundAutoRetryBlocker,
  unconfirmedFailureClass,
  unconfirmedFailureSeenAt,
  type RefundAutoRetryInput,
} from "@/lib/video-generation/refund-auto-retry-policy";
import { PROGRESS_UNREACHABLE_MIN_ERRORS } from "@/lib/video-generation/film-follow-state";
import { samplePreSubmitBalance } from "./provider-balance-sample-service";
import { retryWrite } from "./retry-write";
import { recordEndedAttempt } from "./video-job-attempt-service";
import {
  requireApprovedStoryboardForBrief,
  requireApprovedStoryboardVideoInputsForBrief,
  SINGLE_VIDEO_REFERENCE_IMAGE_LIMIT,
  singleVideoReferenceImageLimitForAdapter,
} from "@/lib/video-generation/storyboard-service";
import {
  groundSegmentPromptForSeedanceOpeningFrame,
  groundSegmentPromptInStoryboard,
  readStoryboardReferenceLayout,
  shuyuOpeningFramePromptEnabled,
  type StoryboardReferenceLayout,
} from "@/lib/video-generation/storyboard-beats";

/// Provider 状态查询的可注入 seam；null 时按 VideoJob.provider 路由。
/// 故障注入测试（AC-1/AC-3/AC-6）通过 __setStatusFetcherForTests 替换。
type DirectProviderStatus = {
  jobId: string;
  status: "pending" | "processing" | "completed" | "failed";
  rawProviderStatus: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  lastFrameUrl?: string;
  errorMessage?: string;
  progress?: number;
  rawProviderResponse?: unknown;
};

type DirectSubmitterOverride = (
  options: CreateVideoJobOptions,
) => Promise<{
  jobId?: string;
  providerJobId?: string;
  providerPlanId?: string;
  providerUnitPoints?: number;
}>;

/**
 * 供应商受理结果：任务号 + 「本次实际使用的套餐」。
 * Shuyu 有提交级降级（默认套餐被拒 → 换下一档），实际套餐可能与创建行时按
 * 默认套餐估的 providerUnitPoints 不同；不透传这两个字段，成本快照就停留在估价。
 * mock 适配器不返回它们（undefined），回写时按「没值不覆盖」处理。
 */
type AcceptedSubmission = {
  jobId: string;
  providerPlanId?: string;
  providerUnitPoints?: number;
};
let statusFetcherOverride:
  | ((providerJobId: string) => Promise<DirectProviderStatus>)
  | null = null;
let submitterOverride: DirectSubmitterOverride | null = null;
/// 提交前余额采样的测试替身；null 时走真实采样（注入了 submitter 的测试里不采样，免得打真接口）
let balanceSamplerOverride: ((videoJobId: string) => Promise<unknown>) | null = null;

/**
 * 提交前记一次供应商余额（只对现役的 Shuyu 线路 buddy；mock 不采）。供提交确认未知时按余额差判断扣没扣点。
 * 永不抛、永不挡提交：采样服务自己吞掉一切错误（含表还没建），这里再兜一层。
 */
async function samplePreSubmitBalanceSafely(videoJobId: string, routeSnapshot: VideoRouteSnapshot): Promise<void> {
  if (routeSnapshot.videoRouteSnapshot !== "buddy") return;
  try {
    if (balanceSamplerOverride) {
      await balanceSamplerOverride(videoJobId);
      return;
    }
    if (submitterOverride) return;
    await samplePreSubmitBalance(videoJobId);
  } catch {
    /// 采样只是证据，丢了不影响出片
  }
}

/// reconcileVideoJob 记「供应商自己回报失败」的 errorMessage 前缀；dispatch-breaker 与 batch-service 按同一个字面量读
const PROVIDER_FAILED_ERROR_PREFIX = "[provider:failed]";

export class HistoricalVideoRouteUnknownError extends Error {
  constructor() {
    super(
      "历史视频任务缺少不可变线路快照；已禁止 provider 调用，请转人工对账",
    );
    this.name = "HistoricalVideoRouteUnknownError";
  }
}

/// 旧成片当初走的线路已下线（线路定义只为读旧记录留着）时，「重做一段」「重试失败的段」给商家的话
export const RETIRED_VIDEO_ROUTE_REGENERATION_MESSAGE =
  "这条视频当初用的出片线路已经下线，不能再重做或重试其中的片段。可以在成片详情里点「用同样的素材再做一条」，按现在的线路重新出一条。";

/// 单独一个类型：别的 INVALID_STATE 刷新一下就好，这一种永远重拍不了，接口要能分得开
export class RetiredRouteRedoError extends SegmentRedoRejectedError {
  constructor() {
    super("INVALID_STATE", RETIRED_VIDEO_ROUTE_REGENERATION_MESSAGE);
  }
}

/**
 * 旧记录的线路已下线就拒绝再生成（重做一段 / 重试失败的段）。用 render-retry 认得的类型抛，商家看到的是一句
 * 明确的话（409），不是 500；必须在补扣额度与任何供应商调用之前调。只重新合成不调供应商，不经过这里。
 */
export function assertVideoRouteNotRetiredForRegeneration(
  input: Pick<PersistedVideoRouteSnapshotInput, "videoRouteSnapshot" | "videoProviderAdapterSnapshot">,
): void {
  if (
    isRetiredVideoRouteId(input.videoRouteSnapshot) ||
    isRetiredVideoProviderAdapter(input.videoProviderAdapterSnapshot)
  ) {
    throw new RetiredRouteRedoError();
  }
}

/// 这条任务的线路本来就不该再问 / 再交（下线、停用、快照对不上）：是我们自己拒绝的，不是供应商没回音
class VideoRouteRefusedError extends Error {}

function requiredVideoRouteSnapshot(
  input: PersistedVideoRouteSnapshotInput,
): VideoRouteSnapshot {
  const read = readVideoRouteSnapshot(input);
  if (read.state === "historical_unknown") {
    throw new HistoricalVideoRouteUnknownError();
  }
  if (!read.route.enabled) {
    throw new VideoRouteRefusedError(
      isRetiredVideoRouteId(read.videoRouteSnapshot)
        ? "持久化视频线路已下线，拒绝 provider 调用"
        : "持久化视频线路尚未启用，拒绝 provider 调用",
    );
  }
  /// 适配器名以线路登记为准（mock → mock、buddy → shuyu）
  const expectedAdapter = read.route.providerAdapter;
  if (read.videoProviderAdapterSnapshot !== expectedAdapter) {
    throw new VideoRouteRefusedError("持久化视频线路与 adapter 快照不一致，拒绝 provider 调用");
  }
  return {
    videoRouteSnapshot: read.videoRouteSnapshot,
    videoModelSnapshot: read.videoModelSnapshot,
    videoProviderAdapterSnapshot: read.videoProviderAdapterSnapshot,
  };
}

function requiredJobVideoRouteSnapshot(
  job: PersistedVideoRouteSnapshotInput & { provider: VideoProvider },
): VideoRouteSnapshot {
  const read = readVideoRouteSnapshot(job);
  if (read.state === "historical_unknown" && job.provider === VideoProvider.MOCK) {
    return createVideoRouteSnapshot("mock");
  }
  return requiredVideoRouteSnapshot(job);
}

async function submitVideoJob(
  options: CreateVideoJobOptions,
  persistedRoute: PersistedVideoRouteSnapshotInput,
): Promise<AcceptedSubmission> {
  if (submitterOverride) {
    const overridden = await submitterOverride(options);
    const jobId = overridden.jobId ?? overridden.providerJobId;
    if (!jobId) throw new Error("test submitter returned no provider job id");
    return {
      jobId,
      providerPlanId: overridden.providerPlanId,
      providerUnitPoints: overridden.providerUnitPoints,
    };
  }
  const snapshot = requiredVideoRouteSnapshot(persistedRoute);
  if (snapshot.videoRouteSnapshot === "mock") {
    if (!isMockVideoRuntime()) {
      throw new Error("持久化 mock 线路不能在真实 provider 模式下提交");
    }
  }
  const result = await createVideoProviderByRouteSnapshot(
    snapshot,
  ).createVideoJob(options);
  return {
    jobId: result.providerJobId,
    providerPlanId: result.providerPlanId,
    providerUnitPoints: result.providerUnitPoints,
  };
}

function toDirectProviderStatus(
  result: VideoJobStatusResult,
): DirectProviderStatus {
  return {
    jobId: result.providerJobId,
    status:
      result.normalizedStatus === "succeeded"
        ? "completed"
        : result.normalizedStatus === "failed" ||
            result.normalizedStatus === "cancelled"
          ? "failed"
          : result.normalizedStatus === "queued"
            ? "pending"
            : "processing",
    rawProviderStatus: result.rawProviderStatus,
    videoUrl: result.videoUrl,
    thumbnailUrl: result.thumbnailUrl,
    lastFrameUrl: result.lastFrameUrl,
    errorMessage: result.errorMessage,
    progress: result.progress,
    rawProviderResponse: result.rawProviderResponse,
  };
}

async function fetchVideoJobStatus(
  job: {
    provider: VideoProvider;
    externalJobId: string;
    videoRouteSnapshot?: string | null;
    videoModelSnapshot?: string | null;
    videoProviderAdapterSnapshot?: string | null;
  },
): Promise<DirectProviderStatus> {
  if (statusFetcherOverride) {
    return statusFetcherOverride(job.externalJobId);
  }
  const snapshot = requiredJobVideoRouteSnapshot(job);
  if (
    (job.provider === VideoProvider.MOCK) !==
    (snapshot.videoRouteSnapshot === "mock")
  ) {
    throw new VideoRouteRefusedError("VideoJob provider 与持久化路线快照不一致");
  }
  return toDirectProviderStatus(
    await createVideoProviderByRouteSnapshot(snapshot).getVideoJobStatus(
      job.externalJobId,
    ),
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function classifyDirectSubmissionError(args: {
  error: unknown;
  providerAcknowledged: boolean;
  providerId?: string;
}): ProviderSubmissionError {
  return asProviderSubmissionError({
    error: args.error,
    providerId: args.providerId ?? "historical_unknown",
    evidence: args.providerAcknowledged
      ? { stage: "persistence" }
      : isMockVideoRuntime()
        ? { stage: "preflight", retryable: true }
        : undefined,
  });
}

/// 供应商可能收到了、我们却不确定：再点一次重试就可能付两遍，只能请人核对
export const SUBMISSION_ACK_UNKNOWN_USER_ERROR =
  "生成服务可能已接收任务，系统已暂停重试以避免重复计费。请联系管理员核对。";

/// 受理了、但没能正常写进库：任务号补写在失败的行上，轮询按它把片子找回来（rescueAbandonedJobs）。
/// 和以前的 acknowledgement_unknown:persistence 不是一回事：那些老行上的任务号可能是更早一次的，不能当真。
const ACCEPTED_UNSAVED_CLASS = "acknowledgement_unknown:accepted_unsaved";

/**
 * 商家看到的是「请联系管理员核对」，所以必须真的有人被通知到。按任务一天一条；发不出去只记日志。
 */
export async function alertSubmissionAckUnknown(args: {
  jobId: string;
  providerRequestKey: string | null;
  routeId?: string | null;
  externalJobId?: string;
  reason: string;
}): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "submit_ack_unknown",
      dedupeKey: `submit-ack-unknown:${args.jobId}`,
      window: "day",
      title: "出片提交确认未知，已停止自动重试",
      lines: [
        `任务 ${args.jobId}（线路 ${args.routeId ?? "未知"}），提交时的幂等键 ${args.providerRequestKey ?? "没有"}`,
        args.reason,
        args.externalJobId
          ? `供应商任务号 ${args.externalJobId}：轮询会自动按它找回这条片，一天后还没找回来再人工处理`
          : "需要人工到供应商后台核对是否已建单：已建单等它出片，没建单让商家重提",
      ],
    });
  } catch (err) {
    console.warn("[video] 提交确认未知告警未发出（已忽略）:", (err as Error).message);
  }
}

/// 供应商报告的实际套餐与点数（P03-B）：有值才写，没值保留创建时的估价
function reportedPlan(plan: { providerPlanId?: string; providerUnitPoints?: number }) {
  return {
    ...(plan.providerPlanId === undefined ? {} : { providerPlanId: plan.providerPlanId }),
    ...(plan.providerUnitPoints === undefined ? {} : { providerUnitPoints: plan.providerUnitPoints }),
  };
}

/**
 * 把一次提交的结果写到行上，返回写完之后的行。还在跑（RUNNING）的写全部结果；途中被商家取消的保持取消，
 * 只补记这次提交的下落（任务号、点数），钱花在哪儿才对得上账。
 * 写和读回来一起重试：断线之后常常是写进去了、读的时候又撞上下一条坏连接。调用方按行上的样子认结果，
 * 不按改了几行——上一次可能已经写进去了，只是没等到回音。
 */
function landSubmission(args: {
  label: string;
  jobId: string;
  providerRequestKey: string;
  outcome: Prisma.VideoJobUpdateManyMutationInput;
  whereabouts: Prisma.VideoJobUpdateManyMutationInput;
  requireRunning?: boolean;
}): Promise<VideoJob | null> {
  const attempt = {
    id: args.jobId,
    submissionState: ProviderSubmissionState.SUBMITTING,
    providerRequestKey: args.providerRequestKey,
  };
  return retryWrite(args.label, async () => {
    const landed = await db.videoJob.updateMany({
      where: { ...attempt, status: VideoJobStatus.RUNNING },
      data: args.outcome,
    });
    if (landed.count === 0 && !args.requireRunning) {
      await db.videoJob.updateMany({
        where: { ...attempt, status: VideoJobStatus.CANCELLED },
        data: args.whereabouts,
      });
    }
    return db.videoJob.findUnique({ where: { id: args.jobId } });
  });
}

/** 一次提交没成：把行落成失败（途中被取消的见 landSubmission）。返回落库后的行。 */
async function failDirectSubmission(args: {
  jobId: string;
  providerRequestKey: string;
  error: unknown;
  /// 供应商其实已经受理，只是没写进库
  accepted?: AcceptedSubmission | null;
  providerId?: string;
  /// 同键对账专用：这次的失败说明不了原来那次提交建没建单，一律按确认未知落（见 classifyResubmitFailure）
  forceAcknowledgementUnknown?: boolean;
  /// 同键对账专用：途中被取消的行一个字段都不动
  requireRunning?: boolean;
}) {
  const failure = classifyDirectSubmissionError({
    error: args.error,
    providerAcknowledged: Boolean(args.accepted),
    providerId: args.providerId,
  });
  const acknowledgementUnknown =
    args.forceAcknowledgementUnknown === true ||
    failure.disposition === "acknowledgement_unknown";
  const whereabouts = {
    submissionState: acknowledgementUnknown
      ? ProviderSubmissionState.ACK_UNKNOWN
      : ProviderSubmissionState.REJECTED,
    ...(args.accepted ? { externalJobId: args.accepted.jobId, ...reportedPlan(args.accepted) } : {}),
    /// 确认未知时记下这次实际发出去的套餐与点数（适配器填）：同键对账按它重建同一份请求体、按它算预期扣点
    ...(acknowledgementUnknown && !args.accepted
      ? reportedPlan({ providerPlanId: failure.attemptedPlanId, providerUnitPoints: failure.attemptedUnitPoints })
      : {}),
  };
  const job = await landSubmission({
    ...args,
    label: "submission failure",
    whereabouts,
    outcome: {
      ...whereabouts,
      status: VideoJobStatus.FAILED,
      submissionErrorClass: args.accepted
        ? ACCEPTED_UNSAVED_CLASS
        : `${acknowledgementUnknown ? "acknowledgement_unknown" : failure.disposition}:${failure.stage}`,
      errorMessage: acknowledgementUnknown
        ? `[provider:ack_unknown] ${failure.message}`
        : `[provider:rejected] ${failure.message}`,
      userSafeError: acknowledgementUnknown
        ? SUBMISSION_ACK_UNKNOWN_USER_ERROR
        : friendlySubmitError(failure.message),
      finishedAt: new Date(),
    },
  });
  if (!job) throw new Error("VideoJob disappeared after submission failure");
  if (
    job.status === VideoJobStatus.FAILED &&
    job.submissionState === ProviderSubmissionState.ACK_UNKNOWN &&
    job.providerRequestKey === args.providerRequestKey
  ) {
    await alertSubmissionAckUnknown({
      jobId: args.jobId,
      providerRequestKey: args.providerRequestKey,
      routeId: args.providerId,
      externalJobId: args.accepted?.jobId,
      reason: `阶段 ${failure.stage}，报错：${failure.message}`,
    });
  }
  return job;
}

/**
 * 供应商受理了：把任务号写回。只推进还在跑（RUNNING）的行；提交途中商家点了取消的，取消算数——
 * 行保持 CANCELLED、不再出片，但任务号和点数照记，这笔钱对账时才找得到。
 * 写不进去抛错（任务号没落到行上）。
 */
async function persistAcceptedSubmission(args: {
  jobId: string;
  providerRequestKey: string;
  externalJobId: string;
  submittedAt: Date;
  retryCount?: number;
  providerPlanId?: string;
  providerUnitPoints?: number;
  /// 受理后留在行上的标记（系统自动重投用）；缺省清空
  submissionErrorClass?: string;
  /// 同键对账专用：途中被取消的行一个字段都不动
  requireRunning?: boolean;
}) {
  const whereabouts = {
    externalJobId: args.externalJobId,
    submissionState: ProviderSubmissionState.ACCEPTED,
    ...reportedPlan(args),
  };
  const job = await landSubmission({
    ...args,
    label: "provider acceptance",
    whereabouts,
    outcome: {
      ...whereabouts,
      submissionErrorClass: args.submissionErrorClass ?? null,
      submittedAt: args.submittedAt,
      startedAt: args.submittedAt,
      finishedAt: null,
      timeoutAt: new Date(args.submittedAt.getTime() + deadlineMs()),
      errorMessage: null,
      userSafeError: null,
      lastProviderStatus: "queued",
      pollErrors: 0,
      ...(args.retryCount === undefined ? {} : { retryCount: args.retryCount }),
    },
  });
  if (job?.externalJobId !== args.externalJobId) {
    throw new Error("provider acknowledgement could not be persisted");
  }
  return job;
}

/**
 * 一次已经认领的提交（行上是 SUBMITTING + 这次的幂等键）：交给供应商，写回任务号；没成就落成失败。
 * 首派、重试、重做一段、系统自动重投都走这里，出错和途中取消怎么收场只写这一遍。
 * 返回落库后的行：RUNNING = 受理了，FAILED = 没成，CANCELLED = 途中被商家取消。
 */
export async function submitClaimedJob(args: {
  jobId: string;
  providerRequestKey: string;
  submittedAt: Date;
  routeSnapshot: VideoRouteSnapshot;
  /// 在这里面现拼：拼的时候出错也要把行落成失败，不能卡在 SUBMITTING
  options: () => CreateVideoJobOptions;
  /// 日志里这次提交叫什么
  label: string;
  retryCount?: number;
  submissionErrorClass?: string;
}) {
  let accepted: AcceptedSubmission | null = null;
  try {
    accepted = await submitVideoJob(args.options(), args.routeSnapshot);
    logStatusTransition({
      taskId: args.jobId,
      from: VideoJobStatus.RUNNING,
      to: VideoJobStatus.RUNNING,
      reason: `${args.label}_accepted (external=${accepted.jobId})`,
    });
    return await persistAcceptedSubmission({
      jobId: args.jobId,
      providerRequestKey: args.providerRequestKey,
      externalJobId: accepted.jobId,
      submittedAt: args.submittedAt,
      retryCount: args.retryCount,
      providerPlanId: accepted.providerPlanId,
      providerUnitPoints: accepted.providerUnitPoints,
      submissionErrorClass: args.submissionErrorClass,
    });
  } catch (error) {
    const job = await failDirectSubmission({
      jobId: args.jobId,
      providerRequestKey: args.providerRequestKey,
      error,
      accepted,
      providerId: args.routeSnapshot.videoRouteSnapshot,
    });
    logStatusTransition({
      taskId: args.jobId,
      from: VideoJobStatus.RUNNING,
      to: job.status,
      reason: accepted ? `${args.label}_ack_persistence_unknown` : `${args.label}_failed`,
    });
    return job;
  }
}

/**
 * 认领一条失败的任务，准备再提交一次：换新的幂等键、清掉上一次的任务号和进度。同一条只有一个请求认领得到。
 * endedRawStatus = 上一次在供应商那边最后是什么状态，和任务号一起留底。
 */
async function claimFailedJobForRetry(job: VideoJob, endedRawStatus: string | null) {
  const submittedAt = new Date();
  const providerRequestKey = `${job.id}:attempt:${job.submitAttempts + 1}`;
  if (job.externalJobId) {
    /// 留底只为对账和熔断：表没建、写不进去都不挡重试，任务号至少进日志
    const kept = await recordEndedAttempt(job, {
      rawStatus: endedRawStatus,
      endedAt: job.finishedAt ?? submittedAt,
    }).catch(() => false);
    if (!kept) {
      console.warn(`[video] ${job.id}: attempt ${job.submitAttempts} (external=${job.externalJobId}) replaced without a record`);
    }
  }
  const claimed = await db.videoJob.updateMany({
    where: {
      id: job.id,
      status: VideoJobStatus.FAILED,
      submissionState: job.submissionState,
      submitAttempts: job.submitAttempts,
    },
    data: {
      status: VideoJobStatus.RUNNING,
      submissionState: ProviderSubmissionState.SUBMITTING,
      submissionErrorClass: null,
      providerRequestKey,
      /// 旧任务号不能留在行上：每分钟的轮询会拿它去查，把上一次的失败写到正在路上的这一次头上
      externalJobId: null,
      submittedAt,
      /// 单条重试复用同一行，createdAt 永远是首轮：把这一轮的起点写进 availableAt，
      /// 清扫器的绝对寿命上限（COALESCE(availableAt, createdAt)）才会从重试这一刻
      /// 重新计时。否则首轮 12 小时之后点重试，供应商还在渲染就被盲判「超过绝对上限」，
      /// 跳过「先问供应商」那一步。单条任务不进批次队列查询（都要求 batchJobId 非空）。
      availableAt: submittedAt,
      timeoutAt: new Date(submittedAt.getTime() + deadlineMs()),
      finishedAt: null,
      submitAttempts: { increment: 1 },
      pollErrors: 0,
      lastProviderStatus: null,
      lastProgress: null,
      errorMessage: null,
      userSafeError: null,
    },
  });
  if (claimed.count !== 1) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这条片刚刚已经重新开始了，请刷新看最新进度。");
  }
  return { providerRequestKey, submittedAt };
}

/// 全局 deadline（INV-1）：提交时写入 timeoutAt = now + deadline。过了它不判死，
/// 「比平时久」的提示、失联多久才放弃都从它起算（见 video-watchdog）。
const deadlineMs = () => videoJobDeadlineMin() * 60_000;

/**
 * 总入口：根据 brief 配置自动选择单段 / 多段流水线。
 *
 * - 有 directorPlan + targetDurationSec > 15 → 走 dispatchMultiSegmentGeneration（PART 4）
 * - 否则（旧流程，含 Sunny Shutter）→ 走 dispatchVideoGeneration（基于 ScenePlan / VideoPrompt）
 *
 * 调用方应优先用 dispatchVideoForBrief，让 video-service 自己决定路径，
 * 避免在路由里重复判断逻辑。
 *
 * 按 brief 上持久化的线路派发，故事板改写与参考图上限都按这条线路来。没有备用线路（2026-11-16）：
 * 线路当场拒单就原样返回被拒的任务，调用方按「明确未创建」返还额度并报错。
 */
export async function dispatchVideoForBrief(
  briefId: string,
  options: { referenceImageLimit?: number } = {},
) {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: {
      id: true,
      targetDurationSec: true,
      directorPlan: true,
      /// P02-F2：参考图上限按持久化线路的适配器取
      videoRouteSnapshot: true,
      videoModelSnapshot: true,
      videoProviderAdapterSnapshot: true,
    },
  });
  if (!brief) throw new Error("Brief 不存在");

  /// Unified-input / DirectorPlan 管线：有 directorPlan 就用 segmentPlan 直发 Seedance
  ///（含 15s 单段；旧 Sunny Shutter / ScenePlan brief 无 directorPlan，仍走下方 legacy 路径）
  if (brief.directorPlan != null) {
    /// 导演线路（11-17）：这条片带着一份镜头脚本，段提示词已经是脚本拼出来的整条片，不按故事板改写。
    /// 参考图照脚本里的 image N 排：实拍图在前、确认过的开场帧最后；张数写进 referenceLayout，重试读同一份。
    const directorLine = readStoredDirectorScript(
      (brief.directorPlan as { directorLine?: unknown } | null)?.directorLine,
    );
    if (directorLine) {
      const [openingFrameUrl] = await requireApprovedStoryboardForBrief(briefId);
      const references = openingFrameUrl
        ? directorVideoReferenceUrls(directorLine.job, openingFrameUrl)
        : null;
      if (!references) {
        throw new Error("导演线路的镜头脚本缺少参考图地址，无法出片");
      }
      const referenceLayout: StoryboardReferenceLayout = {
        productPhotoCount: references.length - 1,
        anchorCount: 0,
        personCount: 0,
        frameCount: 1,
        limit: references.length,
      };
      await db.videoBrief.update({
        where: { id: briefId },
        data: {
          referenceImageUrls: references,
          directorPlan: {
            ...(brief.directorPlan as Record<string, unknown>),
            referenceLayout,
          } as unknown as Prisma.InputJsonValue,
        },
      });
      return dispatchMultiSegmentGeneration(briefId, { referenceImageLimit: references.length });
    }
    /// 参考图 = 商家实拍在前 + 已确认的故事板帧在后（此前只剩故事板帧，模型看不到实拍）。
    /// 写回 brief：分段重试读同一份，首发与重试同参。
    /// 提示词按已确认的故事板改写（商家原话 + 帧序），写回 directorPlan——重试读同一份。
    /// P02-F(v)：参考图按 实拍 → 切片 → 主播 → 帧 分组，帧序号跳过切片与主播；
    /// 各组张数与上限写进 directorPlan.referenceLayout，重试 / 重做按它对齐。
    /// P02-F2：显式覆盖 > 线路适配器上限（Shuyu 9）> 历史 / 未知线路缺省 8；写进 referenceLayout 后重试沿用。
    const routeRead = readVideoRouteSnapshot(brief);
    const referenceImageLimit = segmentReferenceImageLimit(
      null,
      options.referenceImageLimit ??
        (routeRead.state === "historical_unknown"
          ? undefined
          : singleVideoReferenceImageLimitForAdapter(routeRead.videoProviderAdapterSnapshot)),
    );
    /// 计划解析失败就不改写（分段派发会给出带原因的错误），只写回参考图。
    let plan: DirectorPlan | null = null;
    try {
      plan = parseDirectorPlan(brief.directorPlan);
    } catch {
      plan = null;
    }
    /// Shuyu 单段按首帧版改写（10-29，Kelin 团队做法）：参考图只带开场帧，剧情交给英文时间线。多段照旧逐帧。
    /// `SHUYU_OPENING_FRAME_PROMPT=off` 一键退回逐帧版（没经评测集验证就上线，留个不用回滚代码的退路）。
    const seedanceOpeningFrame =
      routeRead.state === "persisted"
      && routeRead.videoProviderAdapterSnapshot === "shuyu"
      && plan?.segmentPlan.length === 1
      && shuyuOpeningFramePromptEnabled();
    const storyboard = await requireApprovedStoryboardVideoInputsForBrief(briefId, {
      includeAnchorAndPersonReferences: true,
      limit: referenceImageLimit,
      openingFrameOnly: seedanceOpeningFrame,
    });
    const groundSegment = seedanceOpeningFrame
      ? groundSegmentPromptForSeedanceOpeningFrame
      : groundSegmentPromptInStoryboard;
    const groundedPlan: DirectorPlan | null = plan && {
      ...plan,
      segmentPlan: plan.segmentPlan.map((segment) => ({
        ...segment,
        seedancePrompt: groundSegment(segment.seedancePrompt, {
          aspectRatio: storyboard.aspectRatio,
          story: storyboard.story,
          beats: storyboard.beats,
          productPhotoCount: storyboard.productPhotoCount,
          anchorCount: storyboard.anchorCount,
          personCount: storyboard.personCount,
          totalDurationSec: storyboard.totalDurationSec,
          fromSec: segment.fromSec,
          toSec: segment.toSec,
          negativePrompt: segment.negativePrompt,
          shotCards: storyboard.shotCards,
        }),
      })),
    };
    const referenceLayout: StoryboardReferenceLayout = {
      productPhotoCount: storyboard.productPhotoCount,
      anchorCount: storyboard.anchorCount,
      personCount: storyboard.personCount,
      frameCount: storyboard.frameCount,
      limit: referenceImageLimit,
    };
    await db.videoBrief.update({
      where: { id: briefId },
      data: {
        referenceImageUrls: storyboard.references,
        ...(groundedPlan
          ? {
              directorPlan: { ...groundedPlan, referenceLayout } as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });
    return dispatchMultiSegmentGeneration(briefId, { referenceImageLimit });
  }
  return dispatchVideoGeneration(briefId);
}

/**
 * PART 4：多段视频生成 —— 基于 DirectorPlan.segmentPlan。
 *
 * 流程：
 * 1. 创建 FinalVideo 行（status=PENDING）
 * 2. 为每段创建 1 条 VideoJob（segmentIndex / segmentDurationSec / finalVideoId）
 * 3. 把每段 segmentPlan.seedancePrompt 直接发给 Seedance（不依赖 ScenePlan / VideoPrompt）
 * 4. 后续 reconcileVideoJob 在最后一段成功时触发 stitch（见 stitch-service）
 *
 * 幂等保护：
 * - 已经有 RUNNING 的多段任务时（finalVideoId 关联），不重新提交，直接 reconcile。
 */
export async function dispatchMultiSegmentGeneration(
  briefId: string,
  options: { referenceImageLimit?: number } = {},
) {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
  });
  if (!brief) throw new Error("Brief 不存在");
  if (!brief.directorPlan) {
    throw new Error("Brief 尚未生成 DirectorPlan，无法分段生成");
  }
  const routeSnapshot = requiredVideoRouteSnapshot(brief);
  const rawPostProduction =
    brief.videoGenerationPlan &&
    typeof brief.videoGenerationPlan === "object" &&
    !Array.isArray(brief.videoGenerationPlan)
      ? (brief.videoGenerationPlan as Record<string, unknown>).postProduction
      : null;
  const parsedPostProduction =
    postProductionPlanSchema.safeParse(rawPostProduction);
  const postProductionSnapshot = parsedPostProduction.success
    ? parsedPostProduction.data
    : null;
  let plan: DirectorPlan;
  try {
    plan = parseDirectorPlan(brief.directorPlan);
  } catch (err) {
    throw new Error(`DirectorPlan 解析失败: ${(err as Error).message}`);
  }
  const generateAudio = firstDispatchGenerateAudio(brief.videoGenerationPlan, plan);

  /// 幂等：已有同 brief 的多段 inflight job → reconcile 后返回
  const inflightExisting = await db.videoJob.findMany({
    where: {
      videoBriefId: briefId,
      finalVideoId: { not: null },
      OR: [
        { status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] } },
        {
          submissionState: {
            in: [
              ProviderSubmissionState.SUBMITTING,
              ProviderSubmissionState.ACK_UNKNOWN,
            ],
          },
        },
      ],
    },
  });
  if (inflightExisting.length > 0) {
    await reconcileBriefRenderStatus(briefId);
    return inflightExisting;
  }

  /// 创建（或重置）FinalVideo
  let finalVideoId = brief.finalVideoId;
  if (finalVideoId) {
    /// 旧 FinalVideo 重置为 PENDING（重新生成场景）
    await db.finalVideo.update({
      where: { id: finalVideoId },
      data: {
        status: FinalVideoStatus.PENDING,
        stitchedVideoUrl: null,
        thumbnailUrl: null,
        postProduction: postProductionSnapshot
          ? (postProductionSnapshot as Prisma.InputJsonValue)
          : Prisma.DbNull,
        subtitleFileUrl: null,
        ffmpegError: null,
        stitchAttemptToken: null,
        /// 重新生成 = 一次全新成片，不再是只重拼：清掉回滚依据（P05-B）
        previousStitchedVideoUrl: null,
        previousPostProduction: Prisma.DbNull,
        startedAt: null,
        finishedAt: null,
        segmentCount: plan.segmentPlan.length,
        targetDurationSec: brief.targetDurationSec,
      },
    });
  } else {
    const finalVideo = await db.finalVideo.create({
      data: {
        targetDurationSec: brief.targetDurationSec,
        segmentCount: plan.segmentPlan.length,
        status: FinalVideoStatus.PENDING,
        postProduction: postProductionSnapshot
          ? (postProductionSnapshot as Prisma.InputJsonValue)
          : Prisma.DbNull,
      },
    });
    finalVideoId = finalVideo.id;
    await db.videoBrief.update({
      where: { id: briefId },
      data: { finalVideoId },
    });
  }

  await db.videoBrief.update({
    where: { id: briefId },
    data: {
      status: VideoBriefStatus.RENDER_QUEUED,
      errorMessage: null,
    },
  });

  /// 把上次该 brief 残留的孤立 QUEUED/RUNNING（externalJobId 为空）→ CANCELLED
  await db.videoJob.updateMany({
    where: {
      videoBriefId: briefId,
      status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] },
      externalJobId: null,
      submissionState: ProviderSubmissionState.NOT_STARTED,
    },
    data: { status: VideoJobStatus.CANCELLED },
  });

  /// 产品/参考图以 Seedance 2.0 Omni-Reference 模式随每段下发（跨镜头产品一致性锚）。
  /// 同行靠「产品板」图片锚定产品外观；我们等价传用户上传的产品/实景图。
  /// Seedance 2 Omni-Reference 上限 9 张，留 1 张余量传 8 张——客户给的真实素材越多越贴。
  /// 上限与重试 / 重做同一个解析（segmentReferenceImageLimit），截断位置一致，帧序号不错位。
  const referenceImageUrls = (brief.referenceImageUrls ?? []).slice(
    0,
    segmentReferenceImageLimit(brief.directorPlan, options.referenceImageLimit),
  );

  const created: Awaited<ReturnType<typeof submitSegmentJob>>[] = [];
  for (const segment of plan.segmentPlan) {
    const result = await submitSegmentJob({
      briefId,
      finalVideoId,
      aspectRatio: brief.aspectRatio,
      segment,
      segmentCount: plan.segmentPlan.length,
      referenceImageUrls,
      generateAudio,
      routeSnapshot,
    });
    created.push(result);
    /// 提交途中商家点了取消：后面的段不再交出去
    if (result.status === VideoJobStatus.CANCELLED) break;
  }

  await syncBriefStatus(briefId);
  return created;
}

/**
 * brief 线路的创意配方快照（PRD §9.4）。
 *
 * ⚠️ 这条线路目前只落得下画幅与植入档位：
 * - `hookType` 没有数据源 —— unified-input 的 `plan.hook` 是自由文本，不是
 *   POV/Curiosity/Stat/Reveal/Pain/Demo 枚举，硬套会得到一堆脏值。
 * - 因而 `recipeId` 也为 null：批量线路的配方身份来自模板版本，brief 线路没有模板。
 *
 * 结果是 brief 线路的成片进不了赛马的配方维度统计。补法只能是让配方在**生成时**
 * 就是一个显式选择（O1 选钩子类型 / M3 引入配方模板），不能事后从文本反推。
 * 在那之前这里保持 null —— null 表示未知，比一个编出来的分组键诚实。
 */
function briefCreativeRecipe(aspectRatio: string) {
  return creativeRecipeSnapshot({
    aspectRatio,
    brandPlacement: DEFAULT_BRAND_PLACEMENT,
  });
}

async function submitSegmentJob(params: {
  briefId: string;
  finalVideoId: string;
  aspectRatio: string;
  segment: SegmentPlan;
  segmentCount: number;
  /// 产品参考图（Omni-Reference 模式传给 Seedance 2.0，产品外观跨镜头一致）
  referenceImageUrls?: string[];
  generateAudio?: boolean;
  routeSnapshot: VideoRouteSnapshot;
}) {
  const {
    briefId,
    finalVideoId,
    aspectRatio,
    segment,
    segmentCount,
    referenceImageUrls,
    generateAudio,
    routeSnapshot,
  } = params;
  const logicalJobKey = `${briefId}:segment:${segment.segmentIndex}`;
  const id = randomUUID();
  const providerRequestKey = `${id}:attempt:1`;
  const submittedAt = new Date();
  let job;
  try {
    job = await db.videoJob.create({
      data: {
        id,
        logicalJobKey,
        providerRequestKey,
        submissionState: ProviderSubmissionState.SUBMITTING,
        submitAttempts: 1,
        submittedAt,
        timeoutAt: new Date(submittedAt.getTime() + deadlineMs()),
        videoBriefId: briefId,
        /// provider 必须与不可变路线快照一致（poll 侧有一致性硬校验）；
        /// mock 演练线路的段任务持久化为 MOCK，与 batch-service 同规则。
        provider:
          routeSnapshot.videoRouteSnapshot === "mock"
            ? VideoProvider.MOCK
            : VideoProvider.SEEDANCE_T2V,
        status: VideoJobStatus.RUNNING,
        segmentIndex: segment.segmentIndex,
        segmentDurationSec: segment.durationSec,
        finalVideoId,
        ...routeSnapshot,
        ...(await resolveVideoRouteCostSnapshot(
          routeSnapshot.videoRouteSnapshot,
          segment.durationSec,
        )),
        ...briefCreativeRecipe(aspectRatio),
      },
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const existing = await db.videoJob.findUnique({ where: { logicalJobKey } });
    if (!existing) throw error;
    return existing;
  }

  await samplePreSubmitBalanceSafely(job.id, routeSnapshot);

  return submitClaimedJob({
    jobId: job.id,
    providerRequestKey,
    submittedAt,
    routeSnapshot,
    options: () =>
      firstDispatchSegmentOptions({
        briefId,
        aspectRatio,
        segment,
        segmentCount,
        referenceImageUrls,
        generateAudio: generateAudio ?? false,
        providerRequestKey,
        model: routeSnapshot.videoModelSnapshot,
      }),
    label: "submit",
  });
}

/**
 * 首派一段的供应商参数。submitSegmentJob 与「提交确认未知的同键对账」共用这一份：
 * 对账必须重建出与首派逐字节相同的请求体（同一个 Idempotency-Key 配不同的请求体，供应商可能回 409）。
 */
export function firstDispatchSegmentOptions(args: {
  briefId: string;
  aspectRatio: string;
  segment: SegmentPlan;
  segmentCount: number;
  /// 产品参考图（Omni-Reference 模式传给 Seedance，产品外观跨镜头一致），已按上限截好
  referenceImageUrls?: string[];
  generateAudio: boolean;
  providerRequestKey: string;
  model: string;
}): CreateVideoJobOptions {
  const { segment } = args;
  const hasRefs = (args.referenceImageUrls?.length ?? 0) > 0;
  return {
    providerRequestKey: args.providerRequestKey,
    prompt: segment.seedancePrompt,
    durationSec: segment.durationSec,
    aspectRatio: args.aspectRatio,
    model: args.model,
    generateAudio: args.generateAudio,
    negativePrompt: segment.negativePrompt || undefined,
    /// 有产品图 → Omni-Reference 模式（产品外观锚定）；无图 → 纯 T2V
    referenceImages: hasRefs
      ? args.referenceImageUrls?.map((url) => ({ url, role: "content" as const }))
      : undefined,
    referenceMode: hasRefs ? "reference" : undefined,
    /// 质量对齐：显式要求 1080p（Seedance 2.0 默认更低档位）
    resolution: "1080p",
    mockHints: {
      briefId: args.briefId,
      segmentIndex: segment.segmentIndex,
      segmentCount: args.segmentCount,
      durationSec: segment.durationSec,
      aspectRatio: args.aspectRatio,
      purpose: segment.role,
    },
  };
}

/** 首派要不要声音：后期计划开了口播，或导演线路（口播、配乐、音效都由出片模型原生给，脚本里写了） */
export function firstDispatchGenerateAudio(videoGenerationPlan: unknown, plan: DirectorPlan): boolean {
  const rawPostProduction =
    videoGenerationPlan && typeof videoGenerationPlan === "object" && !Array.isArray(videoGenerationPlan)
      ? (videoGenerationPlan as Record<string, unknown>).postProduction
      : null;
  const parsed = postProductionPlanSchema.safeParse(rawPostProduction);
  return (parsed.success && parsed.data.audio.voiceover.enabled === true) || plan.directorLine != null;
}

/**
 * 按库里的 brief 重建某一段首派时的供应商参数（同键对账用）。与 dispatchMultiSegmentGeneration + submitSegmentJob
 * 同一套推导：段计划按 segmentIndex 取、参考图按首派写回 directorPlan.referenceLayout 的上限截、声音开关同上；
 * 另外钉住失败行记下的套餐（providerPlanId），供应商那边不会因为套餐冷却 / 换档拼出另一份请求体。
 */
export function rebuildFirstDispatchSegmentOptions(args: {
  briefId: string;
  brief: SegmentSubmitBrief;
  segmentIndex: number;
  providerRequestKey: string;
  model: string;
  providerPlanId: string;
}): CreateVideoJobOptions {
  if (!args.brief.directorPlan) throw new Error("Brief 缺少 DirectorPlan，无法重建首派参数");
  const plan = parseDirectorPlan(args.brief.directorPlan);
  const segment = plan.segmentPlan.find((s) => s.segmentIndex === args.segmentIndex);
  if (!segment) throw new Error(`找不到 segmentIndex=${args.segmentIndex} 的段计划`);
  const referenceImageUrls = (args.brief.referenceImageUrls ?? []).slice(
    0,
    segmentReferenceImageLimit(args.brief.directorPlan),
  );
  return {
    ...firstDispatchSegmentOptions({
      briefId: args.briefId,
      aspectRatio: args.brief.aspectRatio,
      segment,
      segmentCount: plan.segmentPlan.length,
      referenceImageUrls,
      generateAudio: firstDispatchGenerateAudio(args.brief.videoGenerationPlan, plan),
      providerRequestKey: args.providerRequestKey,
      model: args.model,
    }),
    providerPlanId: args.providerPlanId,
  };
}

type SegmentSubmitBrief = {
  aspectRatio: string;
  directorPlan: Prisma.JsonValue | null;
  referenceImageUrls: string[] | null;
  videoGenerationPlan: Prisma.JsonValue | null;
};

const SEGMENT_SUBMIT_BRIEF_SELECT = {
  aspectRatio: true,
  directorPlan: true,
  referenceImageUrls: true,
  videoGenerationPlan: true,
} as const;

/**
 * 单条视频每段随行的参考图张数上限：显式传入 > 首派写回 directorPlan.referenceLayout 的上限 > 默认 8。
 * 首派、失败段重试、成功段重做都走这里——grounding 写进提示词的帧序号是按首派的截断算的，
 * 重提用别的上限会让序号错位。P02-F2 再在派发入口按线路传值。
 */
export function segmentReferenceImageLimit(directorPlan: unknown, override?: number): number {
  const limit =
    override ?? readStoryboardReferenceLayout(directorPlan)?.limit ?? SINGLE_VIDEO_REFERENCE_IMAGE_LIMIT;
  return Math.max(1, Math.floor(limit));
}

/**
 * 分段重提的供应商参数（失败段重试、成功段重做、重做候选行重试共用一份）：
 * 段计划按 segmentIndex 从 directorPlan 取——计划是唯一来源，重提永远不在上一次的提示词上累加；
 * 与首次 dispatch 同参：参考图 Omni-Reference + 1080p + 口播开关。
 * redoNote 只有重做候选行才有（候选行自己的说明，见 composeSegmentRedoPrompt）。
 */
export function buildSegmentSubmitInput(args: {
  briefId: string;
  brief: SegmentSubmitBrief;
  segmentIndex: number;
  providerRequestKey: string;
  model: string;
  redoNote?: string | null;
  /// 参考图张数上限；缺省按首派写回的上限（见 segmentReferenceImageLimit）
  referenceImageLimit?: number;
}): { options: CreateVideoJobOptions; segment: SegmentPlan; segmentCount: number } {
  if (!args.brief.directorPlan) {
    throw new Error("Brief 缺少 DirectorPlan，无法重提该段");
  }
  let plan: DirectorPlan;
  try {
    plan = parseDirectorPlan(args.brief.directorPlan);
  } catch (err) {
    throw new Error(`DirectorPlan 解析失败: ${(err as Error).message}`);
  }
  const segment = plan.segmentPlan.find((s) => s.segmentIndex === args.segmentIndex);
  if (!segment) {
    throw new Error(`找不到 segmentIndex=${args.segmentIndex} 的段计划`);
  }
  /// 此前重试丢失参考图与 1080p → 重试段产品外观漂移、分辨率降档，成片段间质量不一致。
  const refs = (args.brief.referenceImageUrls ?? []).slice(
    0,
    segmentReferenceImageLimit(args.brief.directorPlan, args.referenceImageLimit),
  );
  const hasRefs = refs.length > 0;
  const prompt =
    args.redoNote === undefined
      ? segment.seedancePrompt
      : composeSegmentRedoPrompt({
          planPrompt: segment.seedancePrompt,
          note: args.redoNote,
          negativePrompt: segment.negativePrompt,
        });
  return {
    segment,
    segmentCount: plan.segmentPlan.length,
    options: {
      providerRequestKey: args.providerRequestKey,
      prompt,
      durationSec: segment.durationSec,
      aspectRatio: args.brief.aspectRatio,
      model: args.model,
      generateAudio: firstDispatchGenerateAudio(args.brief.videoGenerationPlan, plan),
      negativePrompt: segment.negativePrompt || undefined,
      referenceImages: hasRefs ? refs.map((url) => ({ url, role: "content" as const })) : undefined,
      referenceMode: hasRefs ? "reference" : undefined,
      resolution: "1080p",
      mockHints: {
        briefId: args.briefId,
        segmentIndex: segment.segmentIndex,
        segmentCount: plan.segmentPlan.length,
        durationSec: segment.durationSec,
        aspectRatio: args.brief.aspectRatio,
        purpose: segment.role,
      },
    },
  };
}

/**
 * 触发一个 VideoBrief 的视频生成：把每个 scene 的 prompt 提交成一个 VideoJob。
 * 第一个 scene 若包含 I2V 参考图，会先经过抠图预处理。
 *
 * 幂等保护：
 * - 如果该 brief 已经存在 RUNNING 且 externalJobId 非空的 VideoJob，
 *   不再向 Provider 提交新任务，避免重复扣费；调用方应优先调 reconcileBriefRenderStatus。
 */
export async function dispatchVideoGeneration(briefId: string) {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    include: {
      scripts: { where: { isCurrent: true }, take: 1 },
    },
  });
  if (!brief) throw new Error("Brief 不存在");
  const script = brief.scripts[0];
  if (!script) throw new Error("Brief 尚未有脚本");
  const briefRouteSnapshot = requiredVideoRouteSnapshot(brief);

  const scenes = await db.scenePlan.findMany({
    where: { scriptId: script.id },
    orderBy: { sceneIndex: "asc" },
    include: { videoPrompts: true },
  });
  if (scenes.length === 0) throw new Error("请先生成分镜/Prompt");

  const inflightExisting = await db.videoJob.findMany({
    where: {
      videoBriefId: briefId,
      OR: [
        { status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] } },
        {
          submissionState: {
            in: [
              ProviderSubmissionState.SUBMITTING,
              ProviderSubmissionState.ACK_UNKNOWN,
            ],
          },
        },
      ],
    },
  });
  if (inflightExisting.length > 0) {
    /// 已经有付费在跑的 Provider 任务 → 不重新提交，直接调和现有状态后返回
    await reconcileBriefRenderStatus(briefId);
    return inflightExisting;
  }

  await db.videoBrief.update({
    where: { id: briefId },
    data: { status: VideoBriefStatus.RENDER_QUEUED, errorMessage: null },
  });

  /// 参考图原样使用（这里原来过一遍 remove-bg 的「抠图预处理」，那是个永远原样返回的空壳，2026-11-16 删）
  const processed = brief.referenceImageUrls?.length ? [...brief.referenceImageUrls] : [];

  /// 没有 externalJobId 的孤立 QUEUED/RUNNING（可能上次提交失败但残留）→ 标 CANCELLED
  await db.videoJob.updateMany({
    where: {
      videoBriefId: briefId,
      status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] },
      externalJobId: null,
      submissionState: ProviderSubmissionState.NOT_STARTED,
    },
    data: { status: VideoJobStatus.CANCELLED },
  });

  const created = await Promise.all(
    scenes.map(async (scene) => {
      const prompt = scene.videoPrompts[0];
      if (!prompt) throw new Error(`Scene #${scene.sceneIndex} 没有 prompt`);
      const logicalJobKey = `${briefId}:scene:${scene.id}`;
      const id = randomUUID();
      const providerRequestKey = `${id}:attempt:1`;
      const submittedAt = new Date();
      const routeSnapshot: VideoRouteSnapshot = briefRouteSnapshot;
      let job;
      try {
        job = await db.videoJob.create({
          data: {
            id,
            logicalJobKey,
            providerRequestKey,
            submissionState: ProviderSubmissionState.SUBMITTING,
            submitAttempts: 1,
            submittedAt,
            timeoutAt: new Date(submittedAt.getTime() + deadlineMs()),
            videoBriefId: briefId,
            provider:
              routeSnapshot.videoRouteSnapshot === "mock"
                ? VideoProvider.MOCK
                : prompt.provider,
            status: VideoJobStatus.RUNNING,
            ...routeSnapshot,
            ...(await resolveVideoRouteCostSnapshot(
              routeSnapshot.videoRouteSnapshot,
              brief.durationSec ?? 15,
            )),
            ...briefCreativeRecipe(
              (prompt.params as { ratio?: string } | null)?.ratio ??
                brief.aspectRatio,
            ),
          },
        });
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error;
        const existing = await db.videoJob.findUnique({
          where: { logicalJobKey },
        });
        if (!existing) throw error;
        return existing;
      }

      const ratio =
        (prompt.params as { ratio?: string } | null)?.ratio ?? brief.aspectRatio;
      return submitClaimedJob({
        jobId: job.id,
        providerRequestKey,
        submittedAt,
        routeSnapshot,
        options: () => ({
          providerRequestKey,
          prompt: prompt.promptText,
          referenceImages:
            prompt.provider === VideoProvider.SEEDANCE_I2V
              ? prompt.referenceImageUrl
                ? [prompt.referenceImageUrl, ...processed.slice(1)].map(
                    (url) => ({ url, role: "content" as const }),
                  )
                : processed.map((url) => ({ url, role: "content" as const }))
              : undefined,
          durationSec: scene.durationSec,
          aspectRatio: ratio,
          model: routeSnapshot.videoModelSnapshot,
          mockHints: {
            briefId,
            segmentIndex: scene.sceneIndex,
            segmentCount: scenes.length,
            durationSec: scene.durationSec,
            aspectRatio: ratio,
            purpose: "scene",
          },
        }),
        label: "submit",
      });
    }),
  );

  await syncBriefStatus(briefId);
  return created;
}

/**
 * reconcile 读到的「这一次尝试」：供应商任务号 + 提交幂等键。终态 CAS 钉住它。
 *
 * 只比状态不够：一次 reconcile 进行期间，用户可能已经点了
 * 重试——单条重试先把行翻回 RUNNING 并换 providerRequestKey、再写新任务号；批量重试
 * 清空 externalJobId 再重新提交。旧尝试的结论若只按「仍在 RUNNING/QUEUED」写回，
 * 会把新一轮直接判成 FAILED / SUCCEEDED（还带着旧产物）。两项任一变了就落空。
 */
function attemptPin(job: {
  externalJobId: string | null;
  providerRequestKey: string | null;
}): { externalJobId: string | null; providerRequestKey: string | null } {
  return {
    externalJobId: job.externalJobId,
    providerRequestKey: job.providerRequestKey,
  };
}

/// 仍在跑、而且还是刚才读到的那一次尝试：轮询的每一次写入都带着它（INV-6）
function runningAttemptWhere(job: {
  id: string;
  externalJobId: string | null;
  providerRequestKey: string | null;
}) {
  return {
    id: job.id,
    status: { in: [VideoJobStatus.RUNNING, VideoJobStatus.QUEUED] },
    ...attemptPin(job),
  };
}

/**
 * 调和单个 VideoJob 的 Provider 状态；批量与聚合到 brief 由调用方负责。
 *
 * 页面刷新、定时任务、清扫器都会走到这里，所以这里只读供应商、只改自己的行，绝不提交付费任务
 * （判失败且已退点的只是排上期，见 scheduleRefundRetry）。
 */
export async function reconcileVideoJob(jobId: string) {
  const job = await db.videoJob.findUnique({ where: { id: jobId } });
  if (!job) return null;
  if (!job.externalJobId) return job;
  if (
    job.status !== VideoJobStatus.RUNNING &&
    job.status !== VideoJobStatus.QUEUED
  ) {
    return job;
  }
  /// 新的一次提交正在路上：行上就算还有任务号，也是上一次的
  if (job.submissionState === ProviderSubmissionState.SUBMITTING) return job;

  /// GATE0-6：历史隔离任务既不能轮询 Provider，也不能被 watchdog
  /// 先改成 FAILED 后从 retry 路径绕过。必须先由人工 RELEASED/EXPIRED。
  if (isHistoricalDispatchQuarantined(job)) return job;

  let result: DirectProviderStatus;
  try {
    result = await fetchVideoJobStatus({ ...job, externalJobId: job.externalJobId });
  } catch (error) {
    return recordStatusLookupFailure(job, error as Error);
  }
  const now = new Date();

  if (result.status === "completed") {
    /// CAS 成功迁移（INV-6：并发的另一次 reconcile 已写终态、或这一行已被重试换成
    /// 新的一次尝试时这里 count=0，不覆盖）
    const succeeded = await db.videoJob.updateMany({
      where: runningAttemptWhere(job),
      data: {
        status: VideoJobStatus.SUCCEEDED,
        submissionErrorClass: null,
        outputVideoUrl: result.videoUrl ?? null,
        outputThumbUrl: result.thumbnailUrl ?? null,
        errorMessage: null,
        userSafeError: null,
        finishedAt: now,
        lastCheckedAt: now,
        lastProviderStatus: result.rawProviderStatus,
        pollErrors: 0,
      },
    });
    const updated = await db.videoJob.findUnique({ where: { id: jobId } });
    if (succeeded.count === 0) return updated;
    logStatusTransition({
      taskId: job.id,
      from: job.status,
      to: VideoJobStatus.SUCCEEDED,
      reason: `provider_completed (${result.rawProviderStatus})`,
    });
    /// P05-C 重做候选行成功：事务内摘旧行、挂新行，FinalVideo 走只重拼路径（失败回滚到旧片）
    if (updated && isSegmentRedoCandidate(updated)) {
      await adoptRedoCandidate(updated.id);
      return db.videoJob.findUnique({ where: { id: jobId } });
    }
    /// 多段流的 fast-path：本段成功且是该 brief 最后一段时立即触发 stitch（无需等下一轮 cron）
    if (updated?.finalVideoId) {
      await maybeTriggerStitch(updated.finalVideoId);
    }
    return updated;
  }

  if (result.status === "failed") {
    if (await scheduleRefundRetry(job, result, now)) {
      return db.videoJob.findUnique({ where: { id: jobId } });
    }
    return failRunningAttempt(
      job,
      `provider_failed (${result.rawProviderStatus}): ${result.errorMessage ?? ""}`,
      {
        errorMessage: `${PROVIDER_FAILED_ERROR_PREFIX} ${result.errorMessage ?? "视频生成 Provider 返回失败"}`,
        userSafeError: friendlyProviderError(result.rawProviderStatus, result.errorMessage),
        lastProviderStatus: result.rawProviderStatus,
        pollErrors: 0,
      },
    );
  }

  /// 供应商已经报了失败、退点还没确认：这时不能重投（可能付两遍），但也不能让商家对着一条不会来的片干等。
  const unconfirmedFailure = isUnconfirmedSupplierFailure(result.rawProviderStatus);
  const failureSeenAt = unconfirmedFailureSeenAt(job.submissionErrorClass);
  if (
    unconfirmedFailure &&
    failureSeenAt &&
    now.getTime() - failureSeenAt.getTime() >= FAILURE_CONFIRMATION_WAIT_MS
  ) {
    await alertRefundStuck(job, result.rawProviderStatus);
    return failRunningAttempt(job, `provider_failure_unconfirmed (${result.rawProviderStatus})`, {
      submissionErrorClass: UNCONFIRMED_FAILURE_FINAL_CLASS,
      errorMessage: `${PROVIDER_FAILED_ERROR_PREFIX} 供应商状态停在 ${result.rawProviderStatus}，一直没有确认退点。${result.errorMessage ?? ""}`,
      userSafeError: friendlyProviderError(result.rawProviderStatus, result.errorMessage),
      lastProviderStatus: result.rawProviderStatus,
      pollErrors: 0,
    });
  }

  /// ---- 信号 B：provider 僵死（status 仍 running/pending 但 updated_at 从未推进） ----
  const stall = detectProviderStall(result, now);
  if (stall.stalled) {
    return failRunningAttempt(
      job,
      "provider_stalled",
      {
        errorMessage: `${WATCHDOG_STALLED_PREFIX} ${stall.detail}`,
        userSafeError: WATCHDOG_STALLED_USER_ERROR,
        lastProviderStatus: result.rawProviderStatus,
      },
      result.rawProviderResponse,
    );
  }

  /// 仍在 pending / processing —— 只更新观察字段（含 provider 真实进度，INV-5）
  await db.videoJob.updateMany({
    where: runningAttemptWhere(job),
    data: {
      lastCheckedAt: now,
      lastProviderStatus: result.rawProviderStatus,
      pollErrors: 0,
      /// 第一次看到「失败待确认」就记下时刻（页面据此照实说）；又恢复正常就抹掉
      ...(unconfirmedFailure && !failureSeenAt
        ? { submissionErrorClass: unconfirmedFailureClass(now) }
        : !unconfirmedFailure && failureSeenAt
          ? { submissionErrorClass: null }
          : {}),
      ...(typeof result.progress === "number"
        ? { lastProgress: Math.max(0, Math.min(100, Math.round(result.progress))) }
        : {}),
    },
  });
  /// 供应商自己说退点出错了：不用等，马上叫人去要
  if (result.rawProviderStatus === "refund_error" && job.lastProviderStatus !== "refund_error") {
    await alertRefundStuck(job, result.rawProviderStatus);
  }
  return db.videoJob.findUnique({ where: { id: jobId } });
}

/// 我们自己拒绝去问的（线路已下线）：问多少次都一样，几次之后照旧收口
const ROUTE_REFUSED_GIVE_UP_ERRORS = 3;

/**
 * 这一次没问到进度。「没问到」不等于「没成」：片子照样在供应商那边跑、点数照样扣了。
 * 所以只记一次、下一分钟再问；失联太久（见 shouldGiveUpOnStatus）才放弃并返还额度，
 * 放弃之后轮询还会再去找几天（rescueAbandonedJobs）。
 */
async function recordStatusLookupFailure(job: VideoJob, error: Error) {
  const now = new Date();
  const pollErrors = job.pollErrors + 1;
  if (error instanceof HistoricalVideoRouteUnknownError) {
    return failRunningAttempt(job, "historical_route_snapshot_missing_no_provider_call", {
      submissionErrorClass: "historical_route_snapshot_missing",
      errorMessage: `[provider:route_unknown] ${error.message}`,
      userSafeError:
        "该历史任务缺少生成线路记录，系统已停止自动查询以避免跨线路误操作。请联系管理员对账。",
    });
  }
  if (error instanceof VideoRouteRefusedError && pollErrors >= ROUTE_REFUSED_GIVE_UP_ERRORS) {
    return failRunningAttempt(job, `route_refused (#${pollErrors}): ${error.message}`, {
      pollErrors,
      errorMessage: `轮询异常 (#${pollErrors}): ${error.message}`,
      userSafeError: "我们暂时无法获取生成进度，请稍后点击「刷新状态」或「重试」。",
    });
  }
  if (shouldGiveUpOnStatus({ timeoutAt: job.timeoutAt, pollErrors }, now)) {
    await alertStatusUnreachable({
      dedupeKey: `provider-status-gave-up:${job.id}`,
      window: "day",
      title: "一条片失联太久，已按失败处理并返还额度",
      lines: [
        `任务 ${job.id}，供应商任务号 ${job.externalJobId}，连着 ${pollErrors} 次问不到`,
        "点数已经花了。系统接下来三天还会去找；供应商后台要是已经做完，片子会自动交给商家",
      ],
    });
    return failRunningAttempt(job, "timeout", {
      pollErrors,
      errorMessage: `${WATCHDOG_TIMEOUT_PREFIX} 连续 ${pollErrors} 次查不到供应商状态（timeoutAt=${job.timeoutAt?.toISOString()}）：${error.message}`,
      userSafeError: WATCHDOG_TIMEOUT_USER_ERROR,
    });
  }
  console.warn(`[video] ${job.id}: status lookup failed (#${pollErrors}): ${error.message}`);
  await db.videoJob.updateMany({
    where: runningAttemptWhere(job),
    data: { pollErrors, lastCheckedAt: now },
  });
  return db.videoJob.findUnique({ where: { id: job.id } });
}

/**
 * 把在跑的这一次落成失败的统一出口：CAS 写 FAILED（INV-6），写成了才记结构化状态迁移日志
 * （AC-5，provider 僵死时附原始响应快照）。返回这一行此刻的样子——CAS 落空就是别人写的结果。
 */
async function failRunningAttempt(
  job: VideoJob,
  reason: string,
  data: Prisma.VideoJobUpdateManyMutationInput,
  snapshot?: unknown,
) {
  const now = new Date();
  const failed = await db.videoJob.updateMany({
    where: runningAttemptWhere(job),
    data: { ...data, status: VideoJobStatus.FAILED, finishedAt: now, lastCheckedAt: now },
  });
  if (failed.count > 0) {
    logStatusTransition({ taskId: job.id, from: job.status, to: VideoJobStatus.FAILED, reason, snapshot });
  }
  return db.videoJob.findUnique({ where: { id: job.id } });
}

/** 供应商判了失败却没把点数退回来：要有人去要。按任务一天一条；发不出去只记日志。 */
async function alertRefundStuck(job: VideoJob, rawStatus: string): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "provider_refund_stuck",
      dedupeKey: `provider-refund-stuck:${job.id}`,
      window: "day",
      title: "供应商判了失败，点数还没退回来",
      lines: [
        `任务 ${job.id}，供应商任务号 ${job.externalJobId}，状态 ${rawStatus}`,
        `这条扣了 ${job.providerUnitPoints ?? "未知"} 点，需要人工找供应商要回`,
        `商家的额度会照常返还；等不到确认时系统不会自动重投，免得付两遍`,
      ],
    });
  } catch (err) {
    console.warn("[video] 退点告警未发出（已忽略）:", (err as Error).message);
  }
}

/**
 * 调和单个 brief 的全部在飞 job，并把状态聚合回 VideoBrief。
 * UI 的「刷新状态」按钮调用这个。
 */
export async function reconcileBriefRenderStatus(briefId: string) {
  const inflight = await db.videoJob.findMany({
    where: {
      videoBriefId: briefId,
      status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] },
      externalJobId: { not: null },
    },
  });
  for (const job of inflight) {
    await reconcileVideoJob(job.id);
  }
  await adoptPendingRedoCandidates({ briefId });
  await syncBriefStatus(briefId);

  /// 兜底：HMR 后 maybeTriggerStitch 可能已在单段 reconcile 时错过，此处再试一次 stitch
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { finalVideoId: true },
  });
  if (brief?.finalVideoId) {
    await maybeTriggerStitch(brief.finalVideoId);
    await syncBriefStatus(briefId);
  }

  return summarizeBriefRender(briefId);
}

/// 问不到供应商上一次到底怎样了：什么都没动、什么都没扣，过几分钟再点就行（下次照样先问同一条）
export class ProviderStatusUnavailableError extends Error {
  constructor(cause: unknown) {
    super("provider status unavailable", { cause });
    this.name = "ProviderStatusUnavailableError";
  }
}

/**
 * 重新提交单个失败的 VideoJob（保留同一 scene/prompt，避免影响其它 scene）。
 *
 * 提交之前先问供应商上一次到底怎样了，绝不凭我们自己的记录再付一次：
 *   - 做完了 / 还在做 → 把这一行接回来，不重新提交；
 *   - 确认失败 → 换新的幂等键重新提交；
 *   - 问不到 → 抛 ProviderStatusUnavailableError，行保持原样。
 *
 * charge = 补扣已经退回的额度（没退过的不扣）。第一笔改动之前跑一次，扣不到就不开始；被拒绝、问不到都不会走到，不会白扣。
 * 认领之后再跑一次，见 chargeReturnedCredit。
 */
export async function retryFailedVideoJob(
  jobId: string,
  options: { charge?: () => Promise<unknown> } = {},
): Promise<VideoJob> {
  const job = await db.videoJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("VideoJob 不存在");
  if (!job.videoBriefId) {
    throw new Error("批量 VideoJob 请使用 batch retry 接口");
  }
  if (job.status !== VideoJobStatus.FAILED) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这条片不是失败状态，请刷新看最新进度。");
  }
  /// 这一段当初走的线路已下线：明确拒绝，不去查状态、不重提
  assertVideoRouteNotRetiredForRegeneration(job);
  if (isHistoricalDispatchQuarantined(job)) {
    throw new Error("历史任务仍处于派发隔离栏，请先由管理员显式放行");
  }
  if (
    job.submissionState === ProviderSubmissionState.SUBMITTING ||
    job.submissionState === ProviderSubmissionState.ACK_UNKNOWN
  ) {
    throw new SubmissionReconciliationRequiredError();
  }
  const routeSnapshot = requiredJobVideoRouteSnapshot(job);
  /// 重拍的那一段还用不用得上，先看一眼再去问供应商、扣额度：成片已经换了更新的版本，或者另有一段正在重拍，
  /// 这一段再做出来也放不进去，等于白收一次
  const videoBriefId = job.videoBriefId;
  const isRedo = job.replacesJobId != null && job.segmentIndex != null;
  if (isRedo) await assertRedoCandidateRetryable(job, videoBriefId);

  let endedRawStatus = job.lastProviderStatus;
  /// 供应商那边是做完了，可产物不能用：重拍回来的画面有损坏、合成不了；或者（读旧记录）当年被画面质检拦下的段。
  /// 不能去查状态（会把同一份坏画面接回来），必须重新生成
  const productUnusable =
    job.errorMessage?.startsWith(FRAME_QA_ERROR_PREFIX) || takeNotComposed(job.errorMessage) === "unusable_footage";
  if (!productUnusable) {
    if (job.externalJobId) {
      let result: DirectProviderStatus;
      try {
        result = storedTake(job) ?? (await fetchVideoJobStatus({ ...job, externalJobId: job.externalJobId }));
      } catch (error) {
        throw new ProviderStatusUnavailableError(error);
      }
      /// 已经等过退点确认、如实判了失败的：供应商还报「失败 / 待退点」就是失败，商家要再来一次不拦
      const confirmedFailed =
        result.status === "failed" ||
        (isUnconfirmedFailureClass(job.submissionErrorClass) &&
          isUnconfirmedSupplierFailure(result.rawProviderStatus));
      if (!confirmedFailed) {
        await options.charge?.();
        const adopted = await adoptProviderOutcome(job, result);
        await chargeReturnedCredit(options.charge, job.id);
        return adopted;
      }
      endedRawStatus = result.rawProviderStatus;
    } else if (
      job.submissionState !== ProviderSubmissionState.REJECTED &&
      !(job.submissionState === ProviderSubmissionState.NOT_STARTED && job.submitAttempts === 0)
    ) {
      /// 没有任务号，又不能证明上一次没建单
      throw new SubmissionReconciliationRequiredError();
    }
  }

  const resubmission = await prepareResubmission(job, videoBriefId, routeSnapshot);
  /// 计划 / 提示词不合法要在认领之前抛：认领后再抛会把行卡在 SUBMITTING
  resubmission.build("preflight");
  await options.charge?.();
  if (job.finalVideoId) {
    /// 成片回到等合成（段重跑后不是只重拼，清掉回滚依据，P05-B）。放在认领之前、只动没做成的：
    /// 提交途中商家点取消会把成片判失败，受理之后再重置就把取消盖掉了。
    await db.finalVideo.updateMany({
      where: { id: job.finalVideoId, status: { in: [FinalVideoStatus.FAILED, FinalVideoStatus.PENDING] } },
      data: {
        status: FinalVideoStatus.PENDING,
        ffmpegError: null,
        stitchAttemptToken: null,
        subtitleFileUrl: null,
        previousStitchedVideoUrl: null,
        previousPostProduction: Prisma.DbNull,
      },
    });
  }
  const { submittedAt, providerRequestKey } = await claimFailedJobForRetry(job, endedRawStatus);
  await chargeReturnedCredit(options.charge, job.id, isRedo ? undefined : { id: videoBriefId });
  return submitClaimedJob({
    jobId: job.id,
    providerRequestKey,
    submittedAt,
    routeSnapshot,
    options: () => resubmission.build(providerRequestKey),
    label: resubmission.label,
    retryCount: job.retryCount + 1,
  });
}

/** 重拍好了、只是没合成进去的一段，画面又已经存在自己这里：直接用它，不看供应商那边还在不在。 */
function storedTake(job: VideoJob): DirectProviderStatus | null {
  if (!takeNotComposed(job.errorMessage) || !job.outputVideoUrl || needsArchive(job.outputVideoUrl)) return null;
  return {
    jobId: job.id,
    status: "completed",
    rawProviderStatus: job.lastProviderStatus ?? "completed",
    videoUrl: job.outputVideoUrl,
    thumbnailUrl: job.outputThumbUrl ?? undefined,
  };
}

/**
 * 我们判了失败、供应商那边却做完了或还在做：按供应商的来，不再付一次。
 * 条件更新（仍是失败、仍是同一次尝试）；被别人抢先改了就照别人的，返回这一行此刻的样子。
 */
async function adoptProviderOutcome(job: VideoJob, result: DirectProviderStatus): Promise<VideoJob> {
  const now = new Date();
  const completed = result.status === "completed";
  const adopted = await db.videoJob.updateMany({
    where: { id: job.id, status: VideoJobStatus.FAILED, ...attemptPin(job) },
    data: {
      ...(completed
        ? {
            status: VideoJobStatus.SUCCEEDED,
            submissionErrorClass: null,
            outputVideoUrl: result.videoUrl ?? null,
            outputThumbUrl: result.thumbnailUrl ?? null,
            finishedAt: now,
          }
        : {
            status: VideoJobStatus.RUNNING,
            submissionErrorClass: isUnconfirmedSupplierFailure(result.rawProviderStatus)
              ? unconfirmedFailureClass(now)
              : null,
            finishedAt: null,
            /// 从现在重新计时：沿用旧的，清扫器和失联判定下一次就会把它再判死
            availableAt: now,
            timeoutAt: new Date(now.getTime() + deadlineMs()),
          }),
      submissionState: ProviderSubmissionState.ACCEPTED,
      errorMessage: null,
      userSafeError: null,
      pollErrors: 0,
      lastCheckedAt: now,
      lastProviderStatus: result.rawProviderStatus,
    },
  });
  if (adopted.count > 0) {
    logStatusTransition({
      taskId: job.id,
      from: job.status,
      to: completed ? VideoJobStatus.SUCCEEDED : VideoJobStatus.RUNNING,
      reason: `adopted_provider_outcome (${result.rawProviderStatus}，不重复扣费)`,
    });
    /// 重做候选行不代表这条视频的状态，成片一直可看
    if (job.videoBriefId && isCurrentSegmentJob(job)) {
      await restoreBriefAfterAdoption(job.videoBriefId, job.finalVideoId);
    }
  }
  return db.videoJob.findUniqueOrThrow({ where: { id: job.id } });
}

interface Resubmission {
  /// 日志里这次提交叫什么
  label: string;
  /// 按这次的幂等键拼出供应商参数；同步、可重复调用
  build: (providerRequestKey: string) => CreateVideoJobOptions;
}

/** 重新提交要交什么：只读库、只做检查，不改任何行。 */
async function prepareResubmission(
  job: VideoJob,
  videoBriefId: string,
  routeSnapshot: VideoRouteSnapshot,
): Promise<Resubmission> {
  const redoCandidate = job.replacesJobId != null && job.segmentIndex != null;
  if (redoCandidate) await assertRedoCandidateRetryable(job, videoBriefId);

  /// 分段流（含重做候选行，P05-C）：只重提这一段，提示词按计划重新组装
  if (job.segmentIndex != null && (redoCandidate || job.finalVideoId)) {
    const brief = await db.videoBrief.findUnique({
      where: { id: videoBriefId },
      select: SEGMENT_SUBMIT_BRIEF_SELECT,
    });
    if (!brief) throw new Error("Brief 不存在");
    const segmentIndex = job.segmentIndex;
    return {
      label: redoCandidate ? "segment_redo_retry" : "retry",
      build: (providerRequestKey) =>
        buildSegmentSubmitInput({
          briefId: videoBriefId,
          brief,
          segmentIndex,
          providerRequestKey,
          model: routeSnapshot.videoModelSnapshot,
          ...(redoCandidate ? { redoNote: job.promptText ?? null } : {}),
        }).options,
    };
  }

  /// 单段流（旧路径，含 Sunny Shutter）：从 ScenePlan / VideoPrompt 重新读取
  const scene = await db.scenePlan.findFirst({
    where: { script: { videoBriefId } },
    include: { videoPrompts: true },
    orderBy: { sceneIndex: "asc" },
  });
  if (!scene) throw new Error("找不到对应的 scene plan，无法重试");
  const prompt = scene.videoPrompts[0];
  if (!prompt) throw new Error("找不到对应的 prompt，无法重试");
  const brief = await db.videoBrief.findUnique({
    where: { id: videoBriefId },
    select: { referenceImageUrls: true },
  });
  const ratio = (prompt.params as { ratio?: string } | null)?.ratio;
  const references = brief?.referenceImageUrls ?? [];
  return {
    label: "retry",
    build: (providerRequestKey) => ({
      providerRequestKey,
      prompt: prompt.promptText,
      referenceImages:
        prompt.provider === VideoProvider.SEEDANCE_I2V
          ? (prompt.referenceImageUrl ? [prompt.referenceImageUrl, ...references.slice(1)] : references).map(
              (url) => ({ url, role: "content" as const }),
            )
          : undefined,
      durationSec: scene.durationSec,
      aspectRatio: ratio,
      model: routeSnapshot.videoModelSnapshot,
      mockHints: {
        briefId: videoBriefId,
        segmentIndex: scene.sceneIndex,
        segmentCount: 1,
        durationSec: scene.durationSec,
        aspectRatio: ratio ?? "9:16",
        purpose: "scene-retry",
      },
    }),
  };
}

/** 重做候选行（P05-C）还能不能再试：没换挂过、要替换的那一段还在成片上、没有别的重做在途。 */
async function assertRedoCandidateRetryable(job: VideoJob, videoBriefId: string): Promise<void> {
  if (job.finalVideoId || job.supersededAt) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这次重做已经换上成片，无需重试。");
  }
  const replaced = await db.videoJob.findUnique({
    where: { id: job.replacesJobId as string },
    select: { finalVideoId: true, supersededAt: true },
  });
  if (!replaced?.finalVideoId || replaced.supersededAt) {
    throw new SegmentRedoRejectedError(
      "INVALID_STATE",
      "这一段已经换成了别的版本，这次重做不能再重试；需要的话请重新点「重做这一段」。",
    );
  }
  const otherActive = await db.videoJob.count({
    where: { ...segmentRedoInFlightWhere(videoBriefId), id: { not: job.id } },
  });
  if (otherActive > 0) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这条视频已有一段正在重做，等它结束再试。");
  }
}

/**
 * Fast-path：当一段刚成功时，检查是否所有段都成功 → 立即触发 stitch。
 * 不直接 import stitch-service 避免循环；用动态 import。
 */
async function maybeTriggerStitch(finalVideoId: string): Promise<void> {
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    include: {
      segments: { select: { status: true } },
    },
  });
  if (!fv) return;
  if (fv.status !== FinalVideoStatus.PENDING) return;
  const allDone =
    fv.segments.length === fv.segmentCount &&
    fv.segments.every((s) => s.status === VideoJobStatus.SUCCEEDED);
  if (!allDone) return;
  try {
    const { stitchFinalVideo } = await import("./stitch-service");
    await stitchFinalVideo(finalVideoId);
  } catch (err) {
    console.warn(
      "[video-service] inline stitch trigger failed, will rely on cron",
      (err as Error).message,
    );
  }
}

/**
 * 段感知重试：只重提同 finalVideo 的 FAILED 段，不动其它段。
 * UI 的「重试失败片段」按钮调这个。
 */
export async function retryFailedSegmentsForBrief(briefId: string) {
  /// 被重做替换掉的旧行不重试；重做候选行要按候选行补扣（render-retry 有会话），这里不碰。
  const failed = (
    await db.videoJob.findMany({
      where: {
        videoBriefId: briefId,
        status: VideoJobStatus.FAILED,
        supersededAt: null,
      },
      orderBy: { segmentIndex: "asc" },
    })
  ).filter(isCurrentSegmentJob);
  if (failed.length === 0) return [];

  const results = [];
  for (const job of failed) {
    try {
      const updated = await retryFailedVideoJob(job.id);
      results.push({ jobId: job.id, ok: true, status: updated?.status });
    } catch (err) {
      results.push({
        jobId: job.id,
        ok: false,
        error: (err as Error).message,
      });
    }
  }
  await syncBriefStatus(briefId);
  return results;
}

// ---------------------------------------------------------------------------
// P05-C 成功段重做
// ---------------------------------------------------------------------------

/**
 * 这条 brief 上「还没了结」的重做候选行：在跑的，或已成功但还没换挂上成片的。
 * 同一条成片同一时刻只允许一个——换挂要把 FinalVideo 从 READY 推进重拼，两个候选会互相踩。
 */
export function segmentRedoInFlightWhere(briefId: string): Prisma.VideoJobWhereInput {
  return {
    videoBriefId: briefId,
    replacesJobId: { not: null },
    finalVideoId: null,
    supersededAt: null,
    status: {
      in: [
        VideoJobStatus.QUEUED,
        VideoJobStatus.RUNNING,
        VideoJobStatus.PAUSED,
        VideoJobStatus.SUCCEEDED,
      ],
    },
  };
}

export interface PreparedSegmentRedo {
  briefId: string;
  finalVideoId: string;
  segmentIndex: number;
  replacesJobId: string;
  segmentDurationSec: number | null;
  note: string | null;
  routeSnapshot: VideoRouteSnapshot;
  brief: SegmentSubmitBrief;
}

/**
 * 只读预检（路由把限流放在它和 commitSegmentRedo 之间：明显不能重做的请求不消耗限频名额）。
 * 成片侧的判据（READY、没有重拼在途、段都齐、不是临时签名地址、不是单段直接复用、不是 b-roll）
 * 由 stitch-service.prepareSegmentRedoStitch 判，与只重拼同一套。
 */
export async function prepareSegmentRedo(
  briefId: string,
  segmentIndex: number,
  options: { promptOverride?: string } = {},
): Promise<PreparedSegmentRedo> {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: {
      ...SEGMENT_SUBMIT_BRIEF_SELECT,
      id: true,
      finalVideoId: true,
      videoRouteSnapshot: true,
      videoModelSnapshot: true,
      videoProviderAdapterSnapshot: true,
    },
  });
  if (!brief) throw new SegmentRedoRejectedError("RESOURCE_NOT_FOUND", "生成记录不存在。");
  /// 这条成片当初走的线路已下线：新段没处生成，在限频与扣费之前就拒绝
  assertVideoRouteNotRetiredForRegeneration(brief);
  if (!brief.finalVideoId || !brief.directorPlan) {
    throw new SegmentRedoRejectedError(
      "INVALID_STATE",
      "这条视频不是分段生成的成片，不能单独重做某一段；可以整条重新生成。",
    );
  }
  const { prepareSegmentRedoStitch } = await import("./stitch-service");
  const stitch = await prepareSegmentRedoStitch(brief.finalVideoId, segmentIndex);
  const active = await db.videoJob.count({ where: segmentRedoInFlightWhere(briefId) });
  if (active > 0) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这条视频已有一段正在重做，等它结束再试。");
  }
  const note = options.promptOverride?.trim() || null;
  /// 提示词从计划重新组装；说明太长在这里就拒绝，不扣费、不建行
  buildSegmentSubmitInput({
    briefId,
    brief,
    segmentIndex,
    providerRequestKey: "preflight",
    model: "preflight",
    redoNote: note,
  });
  return {
    briefId,
    finalVideoId: brief.finalVideoId,
    segmentIndex,
    replacesJobId: stitch.replacedJob.id,
    segmentDurationSec: stitch.replacedJob.segmentDurationSec,
    note,
    routeSnapshot: requiredVideoRouteSnapshot(brief),
    brief,
  };
}

export interface CommitSegmentRedoOptions {
  /// 扣费归属：豁免会话（运营 / 超管）与未开启计量时不扣
  session?: Session | null;
  now?: Date;
}

/**
 * 建候选行 + 扣 1 段（同一 Serializable 事务）→ 提交供应商；提交失败立即退回这 1 段。
 *
 *   - 事务内再查一次「没有未了结的候选」与「旧行仍挂在成片上」（预检之后可能被并发请求改了）；
 *   - logicalJobKey = `${briefId}:segment:${i}:redo:${n}`，n = 这一段历史候选数 + 1：
 *     双击的两个请求算出同一个 n，唯一约束让后到的那个冲突，重放事务时被上一条拦下 → 只扣一次。
 */
export async function commitSegmentRedo(
  prepared: PreparedSegmentRedo,
  options: CommitSegmentRedoOptions = {},
) {
  const now = options.now ?? new Date();
  const session = options.session ?? null;
  const enforce = isQuotaEnforced() && !!session && !isQuotaExemptSession(session);
  const plan = enforce && session ? await resolveQuotaPlan(session.user.id) : null;
  const periodKey = currentUsagePeriodKey(now);
  const durationSec = prepared.segmentDurationSec ?? undefined;
  const costSnapshot = durationSec
    ? await resolveVideoRouteCostSnapshot(prepared.routeSnapshot.videoRouteSnapshot, durationSec)
    : {};
  const id = randomUUID();
  const providerRequestKey = `${id}:attempt:1`;

  let job;
  try {
    job = await runSerializableQuotaTransaction(async (tx) => {
      const active = await tx.videoJob.count({ where: segmentRedoInFlightWhere(prepared.briefId) });
      if (active > 0) {
        throw new SegmentRedoRejectedError("INVALID_STATE", "这条视频已有一段正在重做，等它结束再试。");
      }
      const replaced = await tx.videoJob.findFirst({
        where: {
          id: prepared.replacesJobId,
          finalVideoId: prepared.finalVideoId,
          supersededAt: null,
          status: VideoJobStatus.SUCCEEDED,
        },
        select: { id: true },
      });
      if (!replaced) {
        throw new SegmentRedoRejectedError("INVALID_STATE", "这一段刚刚变了，请刷新后再试。");
      }
      const ownerId = enforce
        ? (
            await tx.videoBrief.findUnique({
              where: { id: prepared.briefId },
              select: {
                contentAngle: {
                  select: { round: { select: { deliveryOrder: { select: { createdById: true } } } } },
                },
              },
            })
          )?.contentAngle.round.deliveryOrder.createdById ?? null
        : null;
      /// 只给 brief 的主人扣；非豁免会话替别人重做属于越权，失败关闭（与补扣同一规则）
      if (enforce && session && ownerId !== session.user.id) {
        throw new QuotaRechargeUnavailableError("只有这条视频的主人可以重做片段。");
      }
      const previousRedos = await tx.videoJob.count({
        where: {
          videoBriefId: prepared.briefId,
          segmentIndex: prepared.segmentIndex,
          replacesJobId: { not: null },
        },
      });
      const created = await tx.videoJob.create({
        data: {
          id,
          logicalJobKey: segmentRedoLogicalJobKey(
            prepared.briefId,
            prepared.segmentIndex,
            previousRedos + 1,
          ),
          providerRequestKey,
          submissionState: ProviderSubmissionState.SUBMITTING,
          submitAttempts: 1,
          submittedAt: now,
          timeoutAt: new Date(now.getTime() + deadlineMs()),
          videoBriefId: prepared.briefId,
          provider:
            prepared.routeSnapshot.videoRouteSnapshot === "mock"
              ? VideoProvider.MOCK
              : VideoProvider.SEEDANCE_T2V,
          status: VideoJobStatus.RUNNING,
          segmentIndex: prepared.segmentIndex,
          segmentDurationSec: prepared.segmentDurationSec,
          finalVideoId: null,
          replacesJobId: prepared.replacesJobId,
          /// 候选行自己的说明（null = 按计划原样重做）；重试同一候选行时与计划重新组装
          promptText: prepared.note,
          ...prepared.routeSnapshot,
          ...costSnapshot,
          ...briefCreativeRecipe(prepared.brief.aspectRatio),
        },
      });
      if (enforce && session && plan) {
        await chargeSegmentRedoInTransaction(tx, {
          userId: session.user.id,
          plan,
          periodKey,
          candidateJobId: id,
          replacesJobId: prepared.replacesJobId,
          briefId: prepared.briefId,
          segmentIndex: prepared.segmentIndex,
        });
      }
      return created;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new SegmentRedoRejectedError("INVALID_STATE", "这一段已经在重做了，请勿重复提交。");
    }
    throw error;
  }

  const submitted = await submitClaimedJob({
    jobId: job.id,
    providerRequestKey,
    submittedAt: now,
    routeSnapshot: prepared.routeSnapshot,
    options: () =>
      buildSegmentSubmitInput({
        briefId: prepared.briefId,
        brief: prepared.brief,
        segmentIndex: prepared.segmentIndex,
        providerRequestKey,
        model: prepared.routeSnapshot.videoModelSnapshot,
        redoNote: prepared.note,
      }).options,
    label: "segment_redo",
  });
  if (submitted.status === VideoJobStatus.FAILED) {
    /// 提交没成 = 没交付：立刻退回这 1 段（D1）；退额本身失败就交给清扫器对账
    try {
      await refundFailedSegmentRedo(job.id, { now: new Date(), reason: "submit_failed" });
    } catch (refundError) {
      console.warn(
        `[segment-redo] refund for ${job.id} deferred to sweep:`,
        (refundError as Error).message,
      );
    }
  }
  return submitted;
}

/** 预检 + 提交（脚本与测试用；路由在两者之间插入限流）。 */
export async function redoSucceededSegment(
  briefId: string,
  segmentIndex: number,
  options: CommitSegmentRedoOptions & { promptOverride?: string } = {},
) {
  if (options.session && isDemoAccountEmail(options.session.user.email)) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "演示账号不能发起付费生成。");
  }
  const prepared = await prepareSegmentRedo(briefId, segmentIndex, {
    promptOverride: options.promptOverride,
  });
  return commitSegmentRedo(prepared, options);
}

/**
 * 成功但还没换挂的候选行：换挂并触发重拼（stitch-service.commitSegmentRedoRestitch）。
 * 成片当时不空闲（正在重拼 / 合成）就留着，下一轮再试；失败只记日志。
 */
async function adoptRedoCandidate(candidateJobId: string): Promise<void> {
  try {
    const { commitSegmentRedoRestitch } = await import("./stitch-service");
    await commitSegmentRedoRestitch(candidateJobId);
  } catch (err) {
    console.warn(
      `[segment-redo] adopt ${candidateJobId} failed, will retry:`,
      (err as Error).message,
    );
  }
}

/** 兜底：把成功了却没换挂上的候选行再推一次（cron 与「刷新状态」都会调）。 */
export async function adoptPendingRedoCandidates(
  where: { briefId?: string; limit?: number } = {},
): Promise<number> {
  const pending = await db.videoJob.findMany({
    where: {
      ...(where.briefId ? { videoBriefId: where.briefId } : {}),
      replacesJobId: { not: null },
      finalVideoId: null,
      supersededAt: null,
      status: VideoJobStatus.SUCCEEDED,
    },
    select: { id: true },
    orderBy: { finishedAt: "asc" },
    take: where.limit ?? 5,
  });
  for (const candidate of pending) await adoptRedoCandidate(candidate.id);
  return pending.length;
}

/// 同时问几条片的进度：供应商的状态接口卡住时一条要等 8 秒，30 条挨个问会把整轮定时任务拖到超时
const POLL_CONCURRENCY = 5;

/**
 * 轮询并更新所有 RUNNING 状态的 VideoJob。由 Vercel Cron 调用。
 *
 * 只管单条（brief）任务：批量任务由批次 tick（process-batches）按租约与槽位推进，
 * 这里再轮询一遍只会抢掉单条的名额。按「最久没查过」排序（从未查过的排最前）：
 * 此前按 startedAt 升序且空值排最后，刚提交的单条任务可能永远轮不到。
 *
 * 几条片并排问，同一条片的各段仍挨个问；一条出错不连累别的，片子一有变化就马上汇总它自己的状态
 * （以前一条抛错，整轮停下，前面已经判失败的片也等不到退额度）。
 */
export async function pollRunningJobs(limit = 30) {
  const running = await db.videoJob.findMany({
    where: pollRunningJobsWhere(),
    orderBy: pollRunningJobsOrderBy(),
    take: limit,
  });

  const films = new Map<string, VideoJob[]>();
  for (const job of running) {
    const film = job.videoBriefId ?? job.id;
    films.set(film, [...(films.get(film) ?? []), job]);
  }
  let updated = 0;
  let unreachable = 0;
  let longestUnreachable = 0;
  const pollFilm = async (jobs: VideoJob[]) => {
    let changed = false;
    for (const job of jobs) {
      try {
        const after = await reconcileVideoJob(job.id);
        if (after && after.status !== job.status) {
          updated += 1;
          changed = true;
        } else if (after && after.pollErrors >= PROGRESS_UNREACHABLE_MIN_ERRORS) {
          unreachable += 1;
          longestUnreachable = Math.max(longestUnreachable, after.pollErrors);
        }
      } catch (error) {
        /// 抛错之前这一行可能已经改了，照样汇总一次
        changed = true;
        console.error(`[video] poll ${job.id} failed:`, (error as Error).message);
      }
    }
    if (changed && jobs[0].videoBriefId) {
      await syncBriefStatus(jobs[0].videoBriefId).catch((error) =>
        console.error(`[video] brief ${jobs[0].videoBriefId} not synced, sweep will retry:`, (error as Error).message),
      );
    }
  };
  const queue = [...films.values()];
  await Promise.all(
    Array.from({ length: POLL_CONCURRENCY }, async () => {
      for (let jobs = queue.shift(); jobs; jobs = queue.shift()) await pollFilm(jobs);
    }),
  );

  if (unreachable >= UNREACHABLE_FILMS_ALERT || longestUnreachable >= UNREACHABLE_LOOKUPS_ALERT) {
    await alertStatusUnreachable({
      dedupeKey: "provider-status-unreachable",
      title: `查不到出片进度：${unreachable} 条在跑的片连续问不到`,
      lines: [
        `最久的一条已经连着 ${longestUnreachable} 分钟没问到`,
        "片子照常在供应商那边跑，系统每分钟会再问，不会因此判失败。先看供应商的状态接口和密钥是不是出了问题",
      ],
    });
  }
  await rescueAbandonedJobs().catch((err) =>
    console.warn("[video] rescue of abandoned films failed:", (err as Error).message),
  );
  /// 成功时成片正忙（只重拼在途）没能换挂的重做候选行：成片空出来后由这里接上
  await adoptPendingRedoCandidates({ limit: 5 }).catch((err) =>
    console.warn("[segment-redo] adopt sweep failed:", (err as Error).message),
  );
  return { polled: running.length, updated };
}

export function pollRunningJobsWhere(): Prisma.VideoJobWhereInput {
  return {
    status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] },
    /// 新的一次提交还在路上的不问：行上要是有任务号，也是上一次的
    submissionState: { not: ProviderSubmissionState.SUBMITTING },
    externalJobId: { not: null },
    batchJobId: null,
  };
}

/// 同一时刻这么多条片问不到、或者有一条连着这么多分钟问不到，就叫人来看
const UNREACHABLE_FILMS_ALERT = 3;
const UNREACHABLE_LOOKUPS_ALERT = 15;

/** 查不到供应商进度的告警；发不出去只记日志。 */
async function alertStatusUnreachable(alert: {
  dedupeKey: string;
  title: string;
  lines: string[];
  window?: "hour" | "day";
}): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({ kind: "provider_status_unreachable", ...alert });
  } catch (err) {
    console.warn("[video] 进度告警未发出（已忽略）:", (err as Error).message);
  }
}

/// 放弃之后还去找这么久；每条隔 5 分钟问一次，每轮最多 5 条
const RESCUE_WINDOW_MS = 72 * 60 * 60_000;
const RESCUE_INTERVAL_MS = 5 * 60_000;
const RESCUE_PER_TICK = 5;

/**
 * 我们放弃了、供应商却可能做完了的片子：知道任务号就接着去问，做完了照样交给商家。
 * 只管三种行——失联太久判了失败的、受理了没写进库的、以前重试时查不到状态被锁住的。
 * 商家取消过的、整单取消或下架的不找。找回来的片如果额度已经退过，就不再补扣。
 */
export function abandonedJobsWhere(now: Date): Prisma.VideoJobWhereInput {
  return {
    status: VideoJobStatus.FAILED,
    externalJobId: { not: null },
    batchJobId: null,
    replacesJobId: null,
    supersededAt: null,
    finishedAt: { gte: new Date(now.getTime() - RESCUE_WINDOW_MS) },
    OR: [
      {
        submissionState: ProviderSubmissionState.ACCEPTED,
        errorMessage: { startsWith: WATCHDOG_TIMEOUT_PREFIX },
      },
      {
        submissionState: ProviderSubmissionState.ACK_UNKNOWN,
        submissionErrorClass: { in: [ACCEPTED_UNSAVED_CLASS, "status_lookup_ack_unknown"] },
      },
    ],
    AND: [{ OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now.getTime() - RESCUE_INTERVAL_MS) } }] }],
    videoBrief: {
      takedownAt: null,
      videoJobs: { none: { submissionErrorClass: CUSTOMER_CANCELLED_CLASS } },
      contentAngle: { round: { deliveryOrder: { status: { not: DeliveryOrderStatus.CANCELLED } } } },
    },
  };
}

async function rescueAbandonedJobs(): Promise<void> {
  const abandoned = await db.videoJob.findMany({
    where: abandonedJobsWhere(new Date()),
    orderBy: pollRunningJobsOrderBy(),
    take: RESCUE_PER_TICK,
  });
  for (const job of abandoned) {
    try {
      const result = await fetchVideoJobStatus({ ...job, externalJobId: job.externalJobId as string });
      if (result.status === "failed" || isUnconfirmedSupplierFailure(result.rawProviderStatus)) {
        await settleAbandonedJobAsFailed(job, result);
      } else {
        await adoptProviderOutcome(job, result);
      }
    } catch (error) {
      console.warn(`[video] rescue ${job.id}: ${(error as Error).message}`);
      await db.videoJob.updateMany({
        where: { id: job.id, status: VideoJobStatus.FAILED, ...attemptPin(job) },
        data: { lastCheckedAt: new Date() },
      });
    }
  }
}

/** 放弃过的片，供应商说确实没成：换成确定的失败，商家可以照常重试，以后也不再去问。 */
async function settleAbandonedJobAsFailed(job: VideoJob, result: DirectProviderStatus): Promise<void> {
  const refunded = result.status === "failed";
  const settled = await db.videoJob.updateMany({
    where: { id: job.id, status: VideoJobStatus.FAILED, ...attemptPin(job) },
    data: {
      submissionState: ProviderSubmissionState.ACCEPTED,
      submissionErrorClass: refunded ? null : UNCONFIRMED_FAILURE_FINAL_CLASS,
      errorMessage: `${PROVIDER_FAILED_ERROR_PREFIX} ${result.errorMessage ?? "视频生成 Provider 返回失败"}`,
      userSafeError: friendlyProviderError(result.rawProviderStatus, result.errorMessage),
      lastCheckedAt: new Date(),
      lastProviderStatus: result.rawProviderStatus,
    },
  });
  if (settled.count === 0) return;
  if (!refunded) await alertRefundStuck(job, result.rawProviderStatus);
  if (job.videoBriefId) await syncBriefStatus(job.videoBriefId);
}

export function pollRunningJobsOrderBy(): Prisma.VideoJobOrderByWithRelationInput[] {
  return [
    { lastCheckedAt: { sort: "asc", nulls: "first" } },
    { createdAt: "asc" },
  ];
}

/**
 * 根据所有 scene 的 VideoJob 状态聚合成 Brief 级状态。
 *
 * 双流兼容：
 * - 多段流（brief.finalVideoId != null）：等所有段 SUCCEEDED → 触发 stitch；
 *   FinalVideo 状态机驱动 brief 状态。
 * - 旧单段流（brief.finalVideoId == null，含 Sunny Shutter）：
 *   首段 SUCCEEDED 即把 outputVideoUrl 写到 brief.finalVideoUrl，与改造前完全一致。
 *
 * 失败 / busy 行为对两条流都一样。
 */
export async function syncBriefStatus(briefId: string) {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { id: true, finalVideoId: true, status: true, errorMessage: true },
  });
  if (!brief) return;

  /// P05-C：重做候选行（还没换挂）与被替换掉的旧行都不代表这条视频的状态——
  /// 成片一直是 READY；候选行的成败只在重做面板里显示，不把 brief 打成 RENDERING / RENDER_FAILED。
  const jobs = (
    await db.videoJob.findMany({
      where: { videoBriefId: briefId },
    })
  ).filter(isCurrentSegmentJob);
  if (jobs.length === 0) return;

  /// 只在状态还是刚才读到的那个时才写：读完任务到写回之间商家可能点了取消，
  /// 无条件写会把「已取消」翻回「出片中」，从此没人再收它。
  const moveBrief = (data: Prisma.VideoBriefUpdateManyMutationInput) =>
    db.videoBrief.updateMany({ where: { id: briefId, status: brief.status }, data });

  /// 客户取消过的这一轮：不再按剩下的已成功段去拼接半成品，也不把状态翻回去。
  /// 取消时已经把 brief 收成失败；被撞回「出片中」的在这里补上，不然额度退不了。
  if (
    jobs.some(
      (j) =>
        j.status === VideoJobStatus.CANCELLED &&
        j.submissionErrorClass === CUSTOMER_CANCELLED_CLASS,
    )
  ) {
    if (brief.status === VideoBriefStatus.RENDERING || brief.status === VideoBriefStatus.RENDER_QUEUED) {
      await moveBrief({ status: VideoBriefStatus.RENDER_FAILED, errorMessage: CUSTOMER_CANCEL_MESSAGE });
    }
    return;
  }

  const succeeded = jobs.filter((j) => j.status === VideoJobStatus.SUCCEEDED);
  const failed = jobs.filter((j) => j.status === VideoJobStatus.FAILED);
  const busy = jobs.filter(
    (j) => j.status === VideoJobStatus.QUEUED || j.status === VideoJobStatus.RUNNING,
  );

  if (busy.length > 0) {
    await moveBrief({ status: VideoBriefStatus.RENDERING });
    return;
  }

  if (failed.length > 0) {
    const errorMessage =
      failed[0]?.userSafeError ?? failed[0]?.errorMessage ?? "部分片段生成失败";
    /// 已经是同一个失败就不再写：「刷新状态」会反复走到这里，空写也会刷新 updatedAt，
    /// 让用户「看过了」的失败重新冒回徽标与「需要处理」。
    if (
      brief.status === VideoBriefStatus.RENDER_FAILED &&
      brief.errorMessage === errorMessage
    ) {
      return;
    }
    await moveBrief({ status: VideoBriefStatus.RENDER_FAILED, errorMessage });
    return;
  }

  if (succeeded.length === 0) return;

  /// 多段流：通知 stitch
  if (brief.finalVideoId) {
    await onAllSegmentsSucceeded(brief.finalVideoId, briefId);
    return;
  }

  /// 单段流（旧路径，Sunny Shutter 兼容）
  const first = succeeded[0];
  await moveBrief({
    status: VideoBriefStatus.QA_PENDING,
    finalVideoUrl: first.outputVideoUrl,
    finalThumbnailUrl: first.outputThumbUrl,
  });
  await ensureQAPendingStub(briefId);
}

/**
 * 多段流成片：所有段 SUCCEEDED 后调用。
 * - 把 FinalVideo 标记为 PENDING（待拼接 / cron 拾取）
 * - VideoBrief.status → RENDERING（语义：所有片段就绪，正在合成完整视频）
 * - 真正的 ffmpeg 拼接由 stitch-service 异步执行（cron 或显式触发）
 *
 * 这里之所以不直接同步拼接：ffmpeg 在 Vercel serverless 中可能跑较久，
 * 应放到独立 cron / 后台任务避免阻塞 reconcileVideoJob。
 */
async function onAllSegmentsSucceeded(finalVideoId: string, briefId: string) {
  /// 仅在 PENDING 状态下推进；STITCHING / READY / FAILED 不动
  await db.finalVideo.updateMany({
    where: { id: finalVideoId, status: FinalVideoStatus.PENDING },
    data: {
      /// 保持 PENDING 等 cron 拾取；UI 文案显示「正在合成完整视频」
      status: FinalVideoStatus.PENDING,
    },
  });
  /// P05-B：已交付（QA 通过 / 待发布 / 已发布）的 brief 不因只重拼被打回 RENDERING；
  /// 只重拼在途（previousStitchedVideoUrl 非空）时 brief 也不动——成片一直都在，
  /// 重拼失败会回滚到旧片，brief 从头到尾都该是「有成片」的状态。
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { status: true, finalVideo: { select: { status: true, previousStitchedVideoUrl: true } } },
  });
  if (!brief) return;
  /// 成片已经做好、或者合成已经判了失败，就不是「正在合成」：商家点一下「刷新状态」
  /// 不能把做好的片、失败的片翻回「出片中」（失败的翻回去额度就退不了）。
  const stitchSettled =
    brief.finalVideo?.status === FinalVideoStatus.READY || brief.finalVideo?.status === FinalVideoStatus.FAILED;
  if (stitchSettled || isDeliveredBriefStatus(brief.status) || brief.finalVideo?.previousStitchedVideoUrl) {
    return;
  }
  /// brief 仍标 RENDERING（用户视角：「正在合成完整视频」）
  await db.videoBrief.updateMany({
    where: { id: briefId, status: brief.status },
    data: { status: VideoBriefStatus.RENDERING },
  });
}

/**
 * 把 brief 的渲染任务聚合成一份「用户/UI 友好」的进度对象。
 * 不包含 provider 名 / external id 这些内部细节（它们在 jobs[].debug 里）。
 */
export type BriefRenderSummary = {
  briefId: string;
  briefStatus: VideoBriefStatus;
  totalJobs: number;
  succeeded: number;
  running: number;
  queued: number;
  failed: number;
  cancelled: number;
  finalVideoUrl: string | null;
  finalThumbnailUrl: string | null;
  /// 任意一个仍在运行的 job 是否已经超过 timeoutAt
  hasStuckJob: boolean;
  /// 最近一次有效检查的时间
  lastCheckedAt: Date | null;
  /// 多段拼接信息（单段流为 null，与 Sunny Shutter 兼容）
  finalVideo: {
    id: string;
    status: FinalVideoStatus;
    targetDurationSec: number;
    segmentCount: number;
    segmentsCompleted: number;
    stitchedVideoUrl: string | null;
    thumbnailUrl: string | null;
    ffmpegError: string | null;
  } | null;
  jobs: Array<{
    id: string;
    sceneIndex?: number | null;
    segmentIndex: number | null;
    segmentDurationSec: number | null;
    status: VideoJobStatus;
    /// 用户安全的状态文本（不含 provider 名）
    userStatusKey: BriefRenderUserStatus;
    outputVideoUrl: string | null;
    outputThumbnailUrl: string | null;
    submittedAt: Date | null;
    lastCheckedAt: Date | null;
    finishedAt: Date | null;
    /// 友好错误（FAILED 时填）
    userSafeError: string | null;
    error: CustomerGenerationError | null;
    /// 是否已超时
    isStuck: boolean;
    /// debug 抽屉用 — 不要默认展示
    debug: {
      provider: VideoProvider;
      externalJobId: string | null;
      lastProviderStatus: string | null;
      adminError: string | null;
    };
  }>;
  /// P05-C 重做候选行（还没换挂上成片的）：不计入上面的计数与 jobs，成片照旧可看
  redoCandidates?: Array<{
    id: string;
    segmentIndex: number | null;
    replacesJobId: string;
    status: VideoJobStatus;
    userStatusKey: BriefRenderUserStatus;
    userSafeError: string | null;
  }>;
};

export type BriefRenderUserStatus =
  | "waiting"
  | "submitted"
  | "generating"
  | "ready"
  | "failed"
  | "stuck"
  | "cancelled";

export async function summarizeBriefRender(
  briefId: string,
): Promise<BriefRenderSummary> {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: {
      id: true,
      status: true,
      finalVideoUrl: true,
      finalThumbnailUrl: true,
      finalVideoId: true,
      finalVideo: true,
    },
  });
  if (!brief) throw new Error("Brief 不存在");
  const allJobs = await db.videoJob.findMany({
    where: { videoBriefId: briefId },
    orderBy: [{ segmentIndex: "asc" }, { createdAt: "asc" }],
  });
  /// 被重做替换掉的旧行不再展示；候选行单独列出（redoCandidates）
  const jobs = allJobs.filter(isCurrentSegmentJob);
  const now = Date.now();
  const redoCandidates = allJobs.filter(isSegmentRedoCandidate).map((j) => {
    const isStuck =
      (j.status === VideoJobStatus.RUNNING || j.status === VideoJobStatus.QUEUED) &&
      j.timeoutAt != null &&
      j.timeoutAt.getTime() < now;
    return {
      id: j.id,
      segmentIndex: j.segmentIndex,
      replacesJobId: j.replacesJobId as string,
      status: j.status,
      userStatusKey: classifyUserStatus(j, isStuck),
      userSafeError: j.userSafeError ?? toUserSafeIfMissing(j.errorMessage),
    };
  });

  const counts = {
    succeeded: 0,
    running: 0,
    queued: 0,
    failed: 0,
    cancelled: 0,
  };
  let lastCheckedAt: Date | null = null;
  let hasStuckJob = false;

  const mapped = jobs.map((j) => {
    if (j.status === VideoJobStatus.SUCCEEDED) counts.succeeded++;
    else if (j.status === VideoJobStatus.RUNNING) counts.running++;
    else if (j.status === VideoJobStatus.QUEUED) counts.queued++;
    else if (j.status === VideoJobStatus.FAILED) counts.failed++;
    else if (j.status === VideoJobStatus.CANCELLED) counts.cancelled++;

    const isStuck =
      (j.status === VideoJobStatus.RUNNING ||
        j.status === VideoJobStatus.QUEUED) &&
      j.timeoutAt != null &&
      j.timeoutAt.getTime() < now;
    if (isStuck) hasStuckJob = true;

    if (j.lastCheckedAt && (!lastCheckedAt || j.lastCheckedAt > lastCheckedAt)) {
      lastCheckedAt = j.lastCheckedAt;
    }

    return {
      id: j.id,
      sceneIndex: null as number | null,
      segmentIndex: j.segmentIndex,
      segmentDurationSec: j.segmentDurationSec,
      status: j.status,
      userStatusKey: classifyUserStatus(j, isStuck),
      outputVideoUrl: j.outputVideoUrl,
      outputThumbnailUrl: j.outputThumbUrl,
      submittedAt: j.submittedAt ?? j.startedAt ?? j.createdAt,
      lastCheckedAt: j.lastCheckedAt,
      finishedAt: j.finishedAt,
      userSafeError: j.userSafeError ?? toUserSafeIfMissing(j.errorMessage),
      error: classifyCustomerGenerationError({
        status: j.status,
        submissionState: j.submissionState,
        submissionErrorClass: j.submissionErrorClass,
        errorMessage: j.errorMessage,
        userSafeError: j.userSafeError ?? toUserSafeIfMissing(j.errorMessage),
        isStuck,
      }),
      isStuck,
      debug: {
        provider: j.provider,
        externalJobId: j.externalJobId,
        lastProviderStatus: j.lastProviderStatus,
        adminError: j.errorMessage,
      },
    };
  });

  /// 多段拼接信息：仅当存在 FinalVideo（新流程）时填，旧 brief 留 null
  const finalVideo = brief.finalVideo
    ? {
        id: brief.finalVideo.id,
        status: brief.finalVideo.status,
        targetDurationSec: brief.finalVideo.targetDurationSec,
        segmentCount: brief.finalVideo.segmentCount,
        segmentsCompleted: jobs.filter(
          (j) =>
            j.finalVideoId === brief.finalVideoId &&
            j.status === VideoJobStatus.SUCCEEDED,
        ).length,
        stitchedVideoUrl: brief.finalVideo.stitchedVideoUrl,
        thumbnailUrl: brief.finalVideo.thumbnailUrl,
        ffmpegError: brief.finalVideo.ffmpegError,
      }
    : null;

  /// 用户视角的 final URL：优先 stitched（新流程），否则 brief.finalVideoUrl（旧流程，含 Sunny Shutter）
  const exposedFinalUrl =
    finalVideo?.stitchedVideoUrl ?? brief.finalVideoUrl ?? null;
  const exposedFinalThumb =
    finalVideo?.thumbnailUrl ?? brief.finalThumbnailUrl ?? null;

  return {
    briefId: brief.id,
    briefStatus: brief.status,
    totalJobs: jobs.length,
    succeeded: counts.succeeded,
    running: counts.running,
    queued: counts.queued,
    failed: counts.failed,
    cancelled: counts.cancelled,
    finalVideoUrl: exposedFinalUrl,
    finalThumbnailUrl: exposedFinalThumb,
    hasStuckJob,
    lastCheckedAt,
    finalVideo,
    jobs: mapped,
    redoCandidates,
  };
}

export type CustomerBriefRenderSummary = Omit<
  BriefRenderSummary,
  "finalVideo" | "jobs"
> & {
  finalVideo: Omit<NonNullable<BriefRenderSummary["finalVideo"]>, "ffmpegError"> | null;
  jobs: Array<Omit<BriefRenderSummary["jobs"][number], "debug">>;
};

export function toCustomerBriefRenderSummary(
  summary: BriefRenderSummary,
): CustomerBriefRenderSummary {
  let finalVideo: CustomerBriefRenderSummary["finalVideo"] = null;
  if (summary.finalVideo) {
    const { ffmpegError, ...safe } = summary.finalVideo;
    void ffmpegError;
    finalVideo = safe;
  }
  return {
    ...summary,
    finalVideo,
    jobs: summary.jobs.map((job) => {
      const { debug, ...safe } = job;
      void debug;
      return safe;
    }),
  };
}

function classifyUserStatus(
  job: {
    status: VideoJobStatus;
    submittedAt: Date | null;
    startedAt: Date | null;
    externalJobId: string | null;
  },
  isStuck: boolean,
): BriefRenderUserStatus {
  if (job.status === VideoJobStatus.SUCCEEDED) return "ready";
  if (job.status === VideoJobStatus.FAILED) return "failed";
  if (job.status === VideoJobStatus.CANCELLED) return "cancelled";
  if (isStuck) return "stuck";
  if (job.status === VideoJobStatus.RUNNING) {
    return job.externalJobId ? "generating" : "submitted";
  }
  if (job.status === VideoJobStatus.QUEUED) return "waiting";
  return "waiting";
}

/// 内部 admin 错误转用户安全提示（兜底，遇到没显式 userSafeError 的旧 job）
function toUserSafeIfMissing(adminError: string | null): string | null {
  if (!adminError) return null;
  return friendlyProviderError("unknown", adminError);
}

/// 按整词认：generate / moderate 里也有 rate
const RATE_LIMITED_TEXT = /\brate[ _-]?limit|\b429\b|too many requests/i;

function friendlySubmitError(adminMessage: string): string {
  if (adminMessage.includes("OPENAI_API_KEY")) {
    return "视频生成服务暂未配置完成，请联系管理员检查 API 密钥。";
  }
  if (RATE_LIMITED_TEXT.test(adminMessage)) {
    return "视频生成服务繁忙，请稍后再试。";
  }
  if (adminMessage.toLowerCase().includes("timeout")) {
    return "提交视频生成请求时超时，请点击「重试」。";
  }
  return "视频生成请求提交失败，请点击「重试」。如果反复失败请联系支持。";
}

function friendlyProviderError(
  rawStatus: string,
  message?: string | null,
): string {
  const lc = (message ?? "").toLowerCase();
  if (rawStatus === "expired" || lc.includes("expired")) {
    return "视频生成结果已过期，请点击「重试」重新生成。";
  }
  if (rawStatus === "cancelled" || rawStatus === "canceled") {
    return "视频生成已被取消，请点击「重试」重新生成。";
  }
  if (looksLikeContentRefusal(message)) {
    return "提示词或参考图未通过内容安全审核，请调整脚本/参考图后重试。";
  }
  if (RATE_LIMITED_TEXT.test(lc)) {
    return "视频生成服务繁忙，请稍后点击「重试」。";
  }
  return "视频生成失败，请点击「重试」。如反复失败请联系支持。";
}

async function ensureQAPendingStub(briefId: string) {
  const existing = await db.qAReview.findFirst({
    where: { videoBriefId: briefId, status: "PENDING" },
  });
  if (existing) return;
  await db.qAReview.create({
    data: { videoBriefId: briefId, status: "PENDING" },
  });
}

// ---------------------------------------------------------------------------
// 提交确认未知的对账（2026-11-30）：认领、同键重投、按余额判定改判。编排与开关在 ack-reconcile-service.ts。
// ---------------------------------------------------------------------------

/** 对账候选需要的行字段（选取、判定、重投都用这一份） */
export const ACK_RECONCILE_JOB_SELECT = {
  id: true,
  status: true,
  submissionState: true,
  submissionErrorClass: true,
  submitAttempts: true,
  externalJobId: true,
  providerRequestKey: true,
  providerPlanId: true,
  providerUnitPoints: true,
  segmentDurationSec: true,
  videoRouteSnapshot: true,
  videoModelSnapshot: true,
  videoProviderAdapterSnapshot: true,
  videoBriefId: true,
  batchJobId: true,
  finalVideoId: true,
  segmentIndex: true,
  replacesJobId: true,
  supersededAt: true,
  finishedAt: true,
} as const satisfies Prisma.VideoJobSelect;

export type AckReconcileJobRow = Prisma.VideoJobGetPayload<{ select: typeof ACK_RECONCILE_JOB_SELECT }>;

/** 同键重投的条件认领：FAILED + ACK_UNKNOWN + 第 1 次提交 → SUBMITTING、第 2 次。count=1 才算认领到——一辈子只有一次。 */
export async function claimAckUnknownForSameKeyResubmit(
  job: Pick<AckReconcileJobRow, "id" | "providerRequestKey">,
  now: Date,
): Promise<boolean> {
  if (!job.providerRequestKey) return false;
  const claimed = await db.videoJob.updateMany({
    where: {
      id: job.id,
      status: VideoJobStatus.FAILED,
      submissionState: ProviderSubmissionState.ACK_UNKNOWN,
      submitAttempts: 1,
      externalJobId: null,
      providerRequestKey: job.providerRequestKey,
    },
    data: {
      status: VideoJobStatus.RUNNING,
      submissionState: ProviderSubmissionState.SUBMITTING,
      submitAttempts: 2,
      submissionErrorClass: null,
      finishedAt: null,
      /// 这一轮从现在起算：清扫器的超时 / 绝对寿命不按首轮的钟把在途的重投判死
      availableAt: now,
      timeoutAt: new Date(now.getTime() + deadlineMs()),
      errorMessage: null,
      userSafeError: null,
    },
  });
  return claimed.count === 1;
}

export type SameKeyResubmitResult =
  | { outcome: "adopted" }
  | { outcome: "rejected" | "still_unknown"; stage: string };

/**
 * 已认领（SUBMITTING、第 2 次）的行：按库里的 brief 重建首派的请求、用**同一个** providerRequestKey 再提交一次。
 * - 受理 → 与正常提交一样落 RUNNING + 任务号，brief 回到在途（之后照常轮询、合成）；
 * - 供应商对这份请求体明确拒绝（见 classifyResubmitFailure）→ FAILED + REJECTED，商家照常重试；
 * - 其余（超时、409、5xx、预检没发出去、落库失败……）→ FAILED + ACK_UNKNOWN（第 2 次，永远不再对账）。
 * 永不抛：认领之后的任何异常都落到 FAILED + ACK_UNKNOWN，不让行卡在 SUBMITTING。
 */
export async function resubmitClaimedAckUnknownJob(
  job: AckReconcileJobRow,
  now: Date,
): Promise<SameKeyResubmitResult> {
  const providerRequestKey = job.providerRequestKey ?? "";
  const land = async (
    outcome: "rejected" | "still_unknown",
    error: unknown,
    accepted: AcceptedSubmission | null = null,
  ): Promise<SameKeyResubmitResult> => {
    const failure = classifyDirectSubmissionError({
      error,
      providerAcknowledged: accepted !== null,
      providerId: job.videoRouteSnapshot ?? undefined,
    });
    try {
      await failDirectSubmission({
        jobId: job.id,
        providerRequestKey,
        error,
        accepted,
        providerId: job.videoRouteSnapshot ?? undefined,
        forceAcknowledgementUnknown: outcome === "still_unknown",
        requireRunning: true,
      });
    } catch (landError) {
      console.error(`[ack-reconcile] job ${job.id}: landing after resubmit failed (${landError instanceof Error ? landError.name : "error"})`);
    }
    if (job.videoBriefId) {
      await syncBriefStatus(job.videoBriefId).catch(() => undefined);
    }
    return { outcome, stage: failure.stage };
  };

  let options: CreateVideoJobOptions;
  let route: VideoRouteSnapshot;
  try {
    if (!job.videoBriefId || job.segmentIndex == null || !job.providerPlanId || !providerRequestKey) {
      throw new Error("对账行缺少重建请求所需的字段");
    }
    route = requiredVideoRouteSnapshot(job);
    const brief = await db.videoBrief.findUnique({
      where: { id: job.videoBriefId },
      select: SEGMENT_SUBMIT_BRIEF_SELECT,
    });
    if (!brief) throw new Error("Brief 不存在");
    options = rebuildFirstDispatchSegmentOptions({
      briefId: job.videoBriefId,
      brief,
      segmentIndex: job.segmentIndex,
      providerRequestKey,
      model: route.videoModelSnapshot,
      providerPlanId: job.providerPlanId,
    });
  } catch (error) {
    /// 还没发出去：说明不了原来那次提交建没建单
    return land("still_unknown", error);
  }

  let accepted: AcceptedSubmission;
  try {
    accepted = await submitVideoJob(options, route);
  } catch (error) {
    return land(classifyResubmitFailure(error), error);
  }
  logStatusTransition({
    taskId: job.id,
    from: VideoJobStatus.RUNNING,
    to: VideoJobStatus.RUNNING,
    reason: `ack_reconcile_same_key_submitted (external=${accepted.jobId})`,
  });
  try {
    await persistAcceptedSubmission({
      jobId: job.id,
      providerRequestKey,
      externalJobId: accepted.jobId,
      submittedAt: now,
      providerPlanId: accepted.providerPlanId,
      providerUnitPoints: accepted.providerUnitPoints,
      requireRunning: true,
    });
  } catch (error) {
    return land("still_unknown", error, accepted);
  }
  if (job.videoBriefId) {
    try {
      await restoreBriefAfterAdoption(job.videoBriefId, job.finalVideoId);
    } catch (error) {
      /// 任务已经在跑：brief 状态下一轮轮询 / 刷新会再聚合一次
      console.warn(`[ack-reconcile] job ${job.id}: brief status not restored yet (${error instanceof Error ? error.name : "error"})`);
    }
  }
  return { outcome: "adopted" };
}

/** 与正常首派成功后一样：brief 回到在途、清掉失败说明；成片记录若被判过失败，回到等合成 */
async function restoreBriefAfterAdoption(briefId: string, finalVideoId: string | null): Promise<void> {
  if (finalVideoId) {
    await db.finalVideo.updateMany({
      where: { id: finalVideoId, status: FinalVideoStatus.FAILED },
      data: { status: FinalVideoStatus.PENDING, ffmpegError: null, stitchAttemptToken: null, finishedAt: null },
    });
  }
  await db.videoBrief.updateMany({
    where: { id: briefId, status: VideoBriefStatus.RENDER_FAILED, takedownAt: null },
    data: { status: VideoBriefStatus.RENDER_QUEUED, errorMessage: null },
  });
  await syncBriefStatus(briefId);
}

/// 余额判定为「没扣点」时写在行上的说明（运营看 errorMessage，商家看 userSafeError）
export const BALANCE_VERDICT_REJECTED_ERROR =
  "[provider:rejected] 余额核对：这次超时的提交没有扣点，供应商没有建单";
export const BALANCE_VERDICT_REJECTED_CLASS = "definitely_not_created:balance_verdict";

/**
 * 余额证明那次超时的提交没扣点：确认未建单，改成 FAILED + REJECTED（商家可以照常「重试」/「用同样的素材再做一条」）。
 * 不向供应商提交任何东西。条件更新：仍是 FAILED + ACK_UNKNOWN + 第 1 次提交才改。
 */
export async function rejectAckUnknownByBalanceVerdict(
  job: Pick<AckReconcileJobRow, "id" | "providerRequestKey" | "videoBriefId">,
  now: Date,
): Promise<boolean> {
  if (!job.providerRequestKey) return false;
  const updated = await db.videoJob.updateMany({
    where: {
      id: job.id,
      status: VideoJobStatus.FAILED,
      submissionState: ProviderSubmissionState.ACK_UNKNOWN,
      submitAttempts: 1,
      externalJobId: null,
      providerRequestKey: job.providerRequestKey,
    },
    data: {
      submissionState: ProviderSubmissionState.REJECTED,
      submissionErrorClass: BALANCE_VERDICT_REJECTED_CLASS,
      errorMessage: BALANCE_VERDICT_REJECTED_ERROR,
      userSafeError: friendlySubmitError("timeout"),
      finishedAt: now,
    },
  });
  if (updated.count !== 1) return false;
  if (job.videoBriefId) await syncBriefStatus(job.videoBriefId).catch(() => undefined);
  return true;
}

// ---------------------------------------------------------------------------
// 判失败且已退点的片自动再来一次（2026-12-31）：排期、提交、放弃。
// 规则与开关在 refund-auto-retry-policy.ts，编排在 refund-auto-retry-service.ts。
// ---------------------------------------------------------------------------

/** 这条片所在的那一单现在还该不该继续做：排期时看一次，真正提交前再看一次。 */
export async function readAutoRetryOrder(videoBriefId: string | null): Promise<RefundAutoRetryInput["order"]> {
  if (!videoBriefId) return null;
  const brief = await db.videoBrief.findUnique({
    where: { id: videoBriefId },
    select: {
      takedownAt: true,
      contentAngle: {
        select: {
          round: {
            select: {
              deliveryOrder: {
                select: { status: true, createdBy: { select: { email: true, disabledAt: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!brief) return null;
  const { status, createdBy } = brief.contentAngle.round.deliveryOrder;
  return {
    takenDown: brief.takedownAt !== null,
    cancelled: status === DeliveryOrderStatus.CANCELLED,
    ownerUsable: createdBy !== null && createdBy.disabledAt === null && !isDemoAccountEmail(createdBy.email),
  };
}

/**
 * 供应商判了失败、点数已退回：给这条片排上一次自动重投（一条片一辈子一次）。
 * 这里只改库，不提交——页面刷新也会走到这里；真正交出去在定时任务里。
 *
 * 行保持 RUNNING：商家看到的仍是「出片中」，取消照常可用；没有任务号，轮询不会去问它。
 * 返回 true = 处理好了（排上了，或者别的进程 / 商家的取消抢先改了这一行），不要再判失败；
 * 返回 false = 不重投，按普通失败走。
 */
async function scheduleRefundRetry(job: VideoJob, result: DirectProviderStatus, now: Date): Promise<boolean> {
  if (!autoRetryRefundedFailureEnabled()) return false;
  try {
    const blocker = refundAutoRetryBlocker(
      {
        rawStatus: result.rawProviderStatus,
        failureReason: result.errorMessage,
        job,
        order: await readAutoRetryOrder(job.videoBriefId),
      },
      now,
    );
    if (blocker) {
      console.log(`[auto-retry] ${job.id}: not scheduled (${blocker})`);
      return false;
    }
    /// 先留底再换：记不下这一次（表还没建），熔断器就看不见供应商在成批失败，宁可不自动重投
    if (!(await recordEndedAttempt(job, { rawStatus: result.rawProviderStatus, endedAt: now }))) return false;
    const scheduled = await db.videoJob.updateMany({
      where: { ...runningAttemptWhere(job), submitAttempts: 1 },
      data: {
        submissionState: ProviderSubmissionState.NOT_STARTED,
        submissionErrorClass: AUTO_RETRY_SCHEDULED_CLASS,
        externalJobId: null,
        /// 从现在重新起算：进度条重来，清扫器也不按第一次的钟收它
        submittedAt: now,
        availableAt: now,
        startedAt: null,
        timeoutAt: new Date(now.getTime() + deadlineMs()),
        pollErrors: 0,
        lastCheckedAt: now,
        lastProviderStatus: null,
        lastProgress: null,
      },
    });
    if (scheduled.count > 0) {
      logStatusTransition({
        taskId: job.id,
        from: job.status,
        to: VideoJobStatus.RUNNING,
        reason: `auto_retry_scheduled (external=${job.externalJobId}, ${result.errorMessage ?? ""})`,
      });
    }
    return true;
  } catch (error) {
    console.warn(`[auto-retry] ${job.id}: not scheduled, failing as usual:`, (error as Error).message);
    return false;
  }
}

/// 排上了、还没交出去的行。取消、放弃、交出去都会让它不再匹配，所以同时也是认领的条件
export function scheduledRefundRetryWhere() {
  return {
    status: VideoJobStatus.RUNNING,
    submissionState: ProviderSubmissionState.NOT_STARTED,
    submissionErrorClass: AUTO_RETRY_SCHEDULED_CLASS,
    externalJobId: null,
  };
}

/**
 * 把排上的那一条交出去。用新的幂等键（旧键在供应商那边对应的是已经退点的那个任务）；
 * 条件认领，只有一个进程交得出去；商家在这之前取消了就认领不到，什么都不发。
 * 没交成也好、之后再失败也好，都走普通失败：额度返还一次，没有第三次。
 * 返回落库后的行；null = 没认领到。
 */
export async function submitScheduledRefundRetry(job: VideoJob): Promise<VideoJob | null> {
  if (!job.videoBriefId) throw new Error("排期行缺少 brief");
  const routeSnapshot = requiredVideoRouteSnapshot(job);
  const resubmission = await prepareResubmission(job, job.videoBriefId, routeSnapshot);
  resubmission.build("preflight");
  const submittedAt = new Date();
  const providerRequestKey = `${job.id}:attempt:2`;
  const claimed = await db.videoJob.updateMany({
    where: { id: job.id, ...scheduledRefundRetryWhere(), submitAttempts: 1 },
    data: {
      submissionState: ProviderSubmissionState.SUBMITTING,
      submitAttempts: 2,
      providerRequestKey,
      submittedAt,
      availableAt: submittedAt,
      timeoutAt: new Date(submittedAt.getTime() + deadlineMs()),
    },
  });
  if (claimed.count !== 1) return null;
  const submitted = await submitClaimedJob({
    jobId: job.id,
    providerRequestKey,
    submittedAt,
    routeSnapshot,
    options: () => resubmission.build(providerRequestKey),
    label: "auto_retry",
    retryCount: 1,
    submissionErrorClass: AUTO_RETRY_SUBMITTED_CLASS,
  });
  await syncBriefStatus(job.videoBriefId);
  return submitted;
}

/** 排上了却不该 / 没法再交：照普通失败收口，额度由清扫返还。第一次已退点、第二次没发出去，商家随时可以自己重试。 */
export async function giveUpScheduledRefundRetry(
  job: Pick<VideoJob, "id" | "videoBriefId">,
  reason: string,
): Promise<boolean> {
  const failed = await db.videoJob.updateMany({
    where: { id: job.id, ...scheduledRefundRetryWhere() },
    data: {
      status: VideoJobStatus.FAILED,
      submissionState: ProviderSubmissionState.REJECTED,
      submissionErrorClass: null,
      errorMessage: `${PROVIDER_FAILED_ERROR_PREFIX} 供应商判失败并已退点，没有自动重投：${reason}`,
      userSafeError: friendlyProviderError("refunded"),
      finishedAt: new Date(),
    },
  });
  if (failed.count === 0) return false;
  logStatusTransition({
    taskId: job.id,
    from: VideoJobStatus.RUNNING,
    to: VideoJobStatus.FAILED,
    reason: `auto_retry_given_up (${reason})`,
  });
  if (job.videoBriefId) await syncBriefStatus(job.videoBriefId);
  return true;
}

/// 仅供测试导入
export const __test__ = {
  classifyUserStatus,
  friendlySubmitError,
  friendlyProviderError,
  classifyDirectSubmissionError,
  failDirectSubmission,
  persistAcceptedSubmission,
  claimFailedJobForRetry,
  submitSegmentJob,
  __setStatusFetcherForTests(
    fn: ((providerJobId: string) => Promise<DirectProviderStatus>) | null,
  ): void {
    statusFetcherOverride = fn;
  },
  __setSubmitterForTests(fn: DirectSubmitterOverride | null): void {
    submitterOverride = fn;
  },
  __setBalanceSamplerForTests(fn: ((videoJobId: string) => Promise<unknown>) | null): void {
    balanceSamplerOverride = fn;
  },
};

/// 让 TypeScript 知道 Prisma 重导出（避免 unused import 报错）
type _Reexport = Prisma.VideoJobCreateInput;
void (null as unknown as _Reexport);
