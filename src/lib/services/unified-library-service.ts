import type {
  FinalVideoStatus,
  Prisma,
  StoryboardRunStatus,
  VideoBriefStatus,
  VideoJobStatus,
} from "@prisma/client";
import { isPathId } from "@/lib/api/path-id";
import { db } from "@/lib/db";
import type { Locale } from "@/i18n/config";
import { getServerLocale } from "@/i18n/server";
import { SHOWCASE_TITLES } from "@/i18n/showcase-titles";
import {
  customerSafeFinalVideoUrl,
  derivePersonalStatus,
  type PersonalVideoStatus,
} from "@/lib/video-generation/personal-status";
import { batchRunningProgress, runningElapsedMinutes, runningLongMinutes, summarizeRunningJobs } from "@/lib/video-generation/business-status";
import {
  unifiedLibraryRowSchema,
  type UnifiedLibraryRow,
  type UnifiedLibrarySegment,
  type UnifiedLibraryStatus,
} from "@/lib/contracts/unified-library";
import { CANCELLABLE_JOB_STATUSES, canCancelFilm } from "@/lib/video-generation/film-cancel";
import { isCurrentSegmentJob, isSegmentRedoCandidate } from "@/lib/video-generation/segment-redo";
import { readBatchPostProductionFromSnapshot } from "@/lib/library/batch-post-production";
import { firstSpokenLine, spokenScript } from "@/lib/library/group-rows";
import { splitSentences } from "@/lib/library/display-title";
import { FILM_FAILURE_JOB_SELECT, describeFilmFailure, describeTakeFailure, filmFailedAt, type FilmFailureJob } from "@/lib/library/film-failure";
import { isMissingTableError } from "@/lib/prisma-errors";
import { isStoredDirectorScript, readStoredDirectorScript } from "@/lib/video-generation/director-line";
import { directorSpokenLines } from "@/lib/video-generation/director-plan";
import { filmFollowState } from "@/lib/video-generation/film-follow-state";
import { guessSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { SHOWCASE_SAMPLES, type ShowcaseSample } from "@/lib/config/showcase-allowlist";
import { RESTITCH_CANCEL_MESSAGE } from "@/lib/services/single-video-cancel-service";
import { resolveShowcaseFor, type ShowcaseAllowlist } from "@/lib/services/showcase-library";
import { needsAttentionSince } from "@/lib/services/exchange-readings";
import { getUsageSummary } from "@/lib/services/quota-service";
import { listPendingStoryboardsForUser, type PendingStoryboardSummary } from "@/lib/video-generation/storyboard-service";
import { bgmAttributionFor } from "@/lib/video-generation/bgm-attribution";
import { readTemplateSnapshot } from "@/lib/video-generation/creative-recipe";
import { postProductionPlanSchema } from "@/lib/schemas/unified-input";
import { isEphemeralSignedUrl } from "@/lib/media/ephemeral-url";
import { canRestitchBriefStatus } from "@/lib/video-generation/brief-delivery-state";
import { isRetiredVideoProviderAdapter, isRetiredVideoRouteId } from "@/lib/video-generation/video-route-registry";

export type { UnifiedLibraryRow } from "@/lib/contracts/unified-library";

export type MakingProcessStepKey =
  | "brief"
  | "storyboard"
  | "generation"
  | "post-production";

export type MakingProcessStepStatus =
  | "completed"
  | "current"
  | "pending"
  | "failed"
  | "cancelled";

export type MakingProcessStep = {
  key: MakingProcessStepKey;
  status: MakingProcessStepStatus;
  timestamp: Date | null;
  summary: string;
  completed?: number;
  total?: number;
};

export type MakingProcessEvidence = {
  orderCreatedAt: Date;
  briefCreatedAt?: Date | null;
  briefStatus?: VideoBriefStatus | null;
  storyboardStatus?: StoryboardRunStatus | null;
  storyboardCreatedAt?: Date | null;
  storyboardApprovedAt?: Date | null;
  storyboardUpdatedAt?: Date | null;
  videoJobs: Array<{
    status: VideoJobStatus;
    submittedAt?: Date | null;
    finishedAt?: Date | null;
    createdAt?: Date | null;
  }>;
  finalVideoStatus?: FinalVideoStatus | null;
  finalVideoStartedAt?: Date | null;
  finalVideoFinishedAt?: Date | null;
  hasPlayableVideo: boolean;
};

/// 旧的实拍图库（b-roll）成片在 VideoBrief.videoRouteSnapshot 上写的值（线路代码 2026-11-16 删除，记录留着）
const BROLL_ROUTE_SNAPSHOT = "broll";

const unifiedLibraryOrderSelect = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
  rounds: {
    orderBy: { roundIndex: "desc" },
    take: 1,
    select: {
      angles: {
        orderBy: { sortOrder: "asc" },
        take: 1,
        select: {
          videoBrief: {
            select: {
              id: true,
              status: true,
              /// 只用来认出旧的实拍图库成片（"broll"）：线路删了，这种成片不能再重新合成
              videoRouteSnapshot: true,
              durationSec: true,
              aspectRatio: true,
              finalVideoUrl: true,
              finalThumbnailUrl: true,
              brandedVideoUrl: true,
              takedownAt: true,
              createdAt: true,
              /// 没成的片：额度退回了没有
              quotaRefundedAt: true,
              storyboardRun: {
                select: {
                  /// 第一张商品图：拍的是哪件存好的商品靠它认；还没有开场画面时也拿它当这条片的样子
                  inputAssetIds: true,
                  inputImageUrls: true,
                  /// 只为判断这条片是不是导演线路出的（音轨是不是模型原生的）
                  visualReference: true,
                  status: true,
                  createdAt: true,
                  approvedAt: true,
                  updatedAt: true,
                  /// 选定的那张开场画面：片子还没出来时，它就是这条片的样子
                  frames: {
                    where: { isCurrent: true, status: "SUCCEEDED", outputUrl: { not: null } },
                    orderBy: { ordinal: "asc" },
                    take: 1,
                    select: { outputUrl: true },
                  },
                },
              },
              finalVideo: {
                select: {
                  status: true,
                  ffmpegError: true,
                  stitchedVideoUrl: true,
                  thumbnailUrl: true,
                  subtitleFileUrl: true,
                  segmentCount: true,
                  startedAt: true,
                  finishedAt: true,
                  /// 只重拼在途的判据：有回滚依据（上一版成片地址）且成片还没回到 READY
                  previousStitchedVideoUrl: true,
                  /// 后期快照：读配乐署名（CC BY 要求随交付署名）。
                  postProduction: true,
                },
              },
              videoJobs: {
                select: {
                  ...FILM_FAILURE_JOB_SELECT,
                  pollErrors: true,
                  lastProgress: true,
                  submittedAt: true,
                  finishedAt: true,
                  createdAt: true,
                  /// 只重拼判据：成片 URL 等于某段原片 URL = 直接复用单段、没过合成器
                  outputVideoUrl: true,
                  /// P05-C 段重做：区分在成片里的段 / 重做候选行 / 被替换掉的旧行
                  id: true,
                  segmentIndex: true,
                  segmentDurationSec: true,
                  finalVideoId: true,
                  replacesJobId: true,
                  supersededAt: true,
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.DeliveryOrderSelect;

type UnifiedLibraryOrder = Prisma.DeliveryOrderGetPayload<{
  select: typeof unifiedLibraryOrderSelect;
}>;

/// 成片页另外要的两样：商家写的整段描述、这条片是不是给抖音做的。列表一次几百行，不带
const unifiedLibraryDetailSelect = {
  ...unifiedLibraryOrderSelect,
  productInput: true,
  targetPlatform: true,
} satisfies Prisma.DeliveryOrderSelect;

type UnifiedLibraryDetailOrder = Prisma.DeliveryOrderGetPayload<{
  select: typeof unifiedLibraryDetailSelect;
}>;

type LibraryProduct = { id: string; name: string };

/**
 * 商品图 → 存好的商品。订单上没有商品编号，和「接着拍这些商品」同一个认法：看这一单的第一张商品图。
 * 归档过的也认（在用的优先），归过栏的片不会因为归档散开；表还没建当作没存过商品。
 */
async function loadProductsByPhoto(userId: string): Promise<Map<string, LibraryProduct>> {
  const products = await db.productProfile
    .findMany({
      where: { userId },
      orderBy: [{ archivedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "asc" }],
      select: { id: true, name: true, imageAssetIds: true },
    })
    .catch((error: unknown) => {
      if (!isMissingTableError(error)) throw error;
      console.warn("[unified-library] product profiles are not set up yet");
      return [];
    });
  return new Map(products.flatMap(({ id, name, imageAssetIds }) => imageAssetIds.map((photo) => [photo, { id, name }] as const)));
}

function latestDate(
  values: Array<Date | null | undefined>,
): Date | null {
  return values.reduce<Date | null>((latest, value) => {
    if (!value) return latest;
    return !latest || value > latest ? value : latest;
  }, null);
}

/**
 * 客户取消过的单条（1025 · 单条可取消）：有被取消的段、且没有在跑 / 排队 / 暂停 / 失败的段。
 * 取消不是失败——成品库写「已取消」，不叫客户「重试失败片段」。
 */
export function isCancelledOrderJobs(jobStatuses: readonly string[]): boolean {
  return (
    jobStatuses.includes("CANCELLED") &&
    !jobStatuses.some((status) => ["QUEUED", "RUNNING", "PAUSED", "FAILED"].includes(status))
  );
}

function earliestDate(candidate: Date | null | undefined, fallback: Date): Date {
  return candidate && candidate.getTime() < fallback.getTime() ? candidate : fallback;
}

export function deriveMakingProcess(
  evidence: MakingProcessEvidence,
): MakingProcessStep[] {
  const cancelled =
    !evidence.hasPlayableVideo && isCancelledOrderJobs(evidence.videoJobs.map((job) => job.status));
  const briefFailed =
    !cancelled &&
    /// 出片失败（RENDER_FAILED）记在第 3 步「视频生成」上：创作方向和素材早就确认了，不能说「需求处理未通过」
    (evidence.briefStatus === "QA_REJECTED" || evidence.briefStatus === "DROPPED");
  const brief: MakingProcessStep = {
    key: "brief",
    status: briefFailed ? "failed" : "completed",
    /// 订单与 brief 是点「生成视频」时才建的，比故事板晚；商家定下创作方向与素材其实是在建故事板那一刻。
    /// 之前第 1 步的时间比第 2 步还晚（01 需求确认 21:11 → 02 分镜设计 21:10）。
    timestamp: earliestDate(evidence.storyboardCreatedAt, evidence.briefCreatedAt ?? evidence.orderCreatedAt),
    summary: briefFailed ? "brief_failed" : "brief_locked",
  };

  let storyboard: MakingProcessStep;
  if (evidence.storyboardStatus === "APPROVED") {
    storyboard = {
      key: "storyboard",
      status: "completed",
      timestamp:
        evidence.storyboardApprovedAt ?? evidence.storyboardCreatedAt ?? null,
      summary: "storyboard_approved",
    };
  } else if (evidence.storyboardStatus === "FAILED") {
    storyboard = {
      key: "storyboard",
      status: "failed",
      timestamp:
        evidence.storyboardUpdatedAt ?? evidence.storyboardCreatedAt ?? null,
      summary: "storyboard_failed",
    };
  } else if (
    evidence.storyboardStatus === "GENERATING" ||
    evidence.storyboardStatus === "AWAITING_APPROVAL"
  ) {
    storyboard = {
      key: "storyboard",
      status: "current",
      timestamp: evidence.storyboardCreatedAt ?? null,
      summary:
        evidence.storyboardStatus === "GENERATING"
          ? "storyboard_generating"
          : "storyboard_waiting",
    };
  } else {
    storyboard = {
      key: "storyboard",
      status: "pending",
      timestamp: null,
      summary: "storyboard_not_recorded",
    };
  }

  const total = evidence.videoJobs.length;
  const completed = evidence.videoJobs.filter(
    (job) => job.status === "SUCCEEDED",
  ).length;
  const hasActiveGeneration = evidence.videoJobs.some((job) =>
    ["QUEUED", "PAUSED", "RUNNING"].includes(job.status),
  );
  const hasFailedGeneration = evidence.videoJobs.some((job) =>
    ["FAILED", "CANCELLED"].includes(job.status),
  );
  let generationStatus: MakingProcessStepStatus = "pending";
  let generationSummary = "generation_pending";
  if (total > 0 && completed === total) {
    generationStatus = "completed";
    generationSummary = "generation_completed";
  } else if (hasActiveGeneration) {
    generationStatus = "current";
    generationSummary = "generation_running";
  } else if (cancelled) {
    generationStatus = "cancelled";
    generationSummary = "generation_cancelled";
  } else if (hasFailedGeneration) {
    generationStatus = "failed";
    generationSummary = "generation_failed";
  }
  const generation: MakingProcessStep = {
    key: "generation",
    status: generationStatus,
    timestamp:
      generationStatus === "current" || generationStatus === "pending"
        ? latestDate(
            evidence.videoJobs.map(
              (job) => job.submittedAt ?? job.createdAt,
            ),
          )
        : latestDate(evidence.videoJobs.map((job) => job.finishedAt)),
    summary: generationSummary,
    completed,
    total,
  };

  let postStatus: MakingProcessStepStatus = "pending";
  let postSummary = "post_pending";
  if (
    evidence.hasPlayableVideo ||
    evidence.finalVideoStatus === "READY"
  ) {
    postStatus = "completed";
    postSummary = "post_ready";
  } else if (cancelled) {
    postStatus = "pending";
    postSummary = "post_cancelled";
  } else if (evidence.finalVideoStatus === "FAILED") {
    postStatus = "failed";
    postSummary = "post_failed";
  } else if (
    /// 成片记录在派发时就建好了（PENDING），那时镜头还在生成：只有真的在拼、或镜头都出完了，才说「正在拼接」
    evidence.finalVideoStatus === "STITCHING" ||
    generationStatus === "completed"
  ) {
    postStatus = "current";
    postSummary = "post_processing";
  }
  const postProduction: MakingProcessStep = {
    key: "post-production",
    status: postStatus,
    timestamp:
      postStatus === "completed" || postStatus === "failed"
        ? evidence.finalVideoFinishedAt ?? null
        : evidence.finalVideoStartedAt ?? null,
    summary: postSummary,
  };

  return [brief, storyboard, generation, postProduction];
}

/**
 * 成品库行状态的最后一道收口（1025 · B1.4）：派生状态说「生成中 / 准备中」时，按分段的真实状态改判。
 * 只有供应商侧真有分段在跑才叫「生成中」；排队的是「排队中」，暂停的是「已暂停」，
 * 没有分段还在路上却有失败的是「失败」（等你重试失败片段），全被取消的是「已取消」。
 * 与 exchange-readings 的 orderGeneratingWhere / orderQueuedWhere / orderFailureWhere 同口径。
 */
export function refineOrderLibraryStatus(
  derived: PersonalVideoStatus,
  jobStatuses: VideoJobStatus[],
): UnifiedLibraryStatus {
  if (derived !== "generating" && derived !== "planning") return derived;
  if (jobStatuses.length === 0) return "planning";
  if (jobStatuses.includes("RUNNING")) return "generating";
  if (jobStatuses.includes("QUEUED")) return "planning";
  if (jobStatuses.includes("PAUSED")) return "paused";
  if (jobStatuses.includes("FAILED")) return "failed";
  if (jobStatuses.includes("CANCELLED")) return "cancelled";
  /// 分段都好了、还没合成：合成中。
  return "assembling";
}

/** 坏行不拖垮整页（bughunt #24）：丢掉这一行并上报，别的行照常显示。 */
function parseLibraryRow(candidate: Record<string, unknown>): UnifiedLibraryRow | null {
  const parsed = unifiedLibraryRowSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  console.error("[unified-library] dropped invalid row", {
    id: candidate.id,
    source: candidate.source,
    issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
  });
  return null;
}

export function toUnifiedLibraryRow(
  order: UnifiedLibraryOrder,
  isShowcase = false,
  productsByPhoto: ReadonlyMap<string, LibraryProduct> = new Map(),
): UnifiedLibraryRow | null {
  const brief = order.rounds[0]?.angles[0]?.videoBrief ?? null;
  if (brief?.takedownAt) return null;
  const finalVideo = brief?.finalVideo ?? null;
  /// P05-C：重做候选行与被替换的旧行不参与成品状态（旧片照常 READY，新段还没换上去）
  const allJobs = brief?.videoJobs ?? [];
  const currentJobs = allJobs.filter(isCurrentSegmentJob);
  const redoCandidates = allJobs.filter(isSegmentRedoCandidate);
  const jobStatuses = currentJobs.map((job) => job.status) as VideoJobStatus[];
  const segmentCount = finalVideo?.segmentCount ?? jobStatuses.length;
  const segmentsSucceeded = jobStatuses.filter((status) => status === "SUCCEEDED").length;
  const failedSceneCount = jobStatuses.filter((status) => status === "FAILED").length;
  const runningSummary = summarizeRunningJobs(currentJobs);
  const derived = derivePersonalStatus({
    briefStatus: (brief?.status ?? null) as VideoBriefStatus | null,
    finalVideoStatus: (finalVideo?.status ?? null) as FinalVideoStatus | null,
    segmentsSucceeded,
    segmentsTotal: segmentCount,
    jobStatuses,
    ...runningSummary,
  });
  const playable = Boolean(finalVideo?.stitchedVideoUrl ?? brief?.finalVideoUrl);
  const status =
    !playable && isCancelledOrderJobs(jobStatuses)
      ? "cancelled"
      : refineOrderLibraryStatus(derived.status, jobStatuses);
  const active = status === "generating" || status === "assembling";
  const failure =
    brief && !isShowcase && (status === "failed" || failedSceneCount > 0)
      ? describeFilmFailure({ jobs: currentJobs, finalVideo, segmentCount })
      : null;
  /// P05-B 只重拼（与 stitch-service prepareRestitch 同一套判据）：READY + 有后期快照 +
  /// brief 在可改成片的状态（归档 / 弃用不行）+ 段原片不是会过期的临时签名地址 +
  /// 不是直接复用某段原片（reuse_single_segment / reuse_first_segment_demo 会把首段 URL 原样写进
  /// stitchedVideoUrl，没经过合成器，换设置不会生效）+ 不是旧的实拍图库成片（线路 2026-11-16 删除，
  /// 段是「图库原片 + 配音」，没有代码能再合成一遍；照常能看能下载，只是不再给改字幕 / 配乐 / 重做一段的入口）。
  const segmentUrls = currentJobs
    .map((job) => job.outputVideoUrl)
    .filter((url): url is string => Boolean(url));
  const reusedSegmentUrl =
    Boolean(finalVideo?.stitchedVideoUrl) &&
    segmentUrls.some((url) => url === finalVideo?.stitchedVideoUrl);
  const canChangeFilm =
    !isShowcase &&
    finalVideo?.status === "READY" &&
    Boolean(finalVideo.stitchedVideoUrl) &&
    finalVideo.postProduction != null &&
    canRestitchBriefStatus(brief?.status) &&
    brief?.videoRouteSnapshot !== BROLL_ROUTE_SNAPSHOT &&
    !segmentUrls.some(isEphemeralSignedUrl) &&
    !reusedSegmentUrl;
  const redoInFlight = redoCandidates.some((job) => REDO_IN_FLIGHT_STATUSES.has(job.status));
  const canRestitch = canChangeFilm && !redoInFlight;
  /// 当初那条出片线路已经下线的老片：换字幕、重新合成照样行，重拍不行（接口一律拒绝，见 assertVideoRouteNotRetiredForRegeneration）
  const routeRetired =
    isRetiredVideoRouteId(brief?.videoRouteSnapshot) ||
    currentJobs.some((job) => isRetiredVideoRouteId(job.videoRouteSnapshot) || isRetiredVideoProviderAdapter(job.videoProviderAdapterSnapshot));
  const segments = isShowcase
    ? []
    : librarySegments(currentJobs, redoCandidates, canRestitch && !routeRetired);

  return parseLibraryRow({
    id: order.id,
    briefId: brief?.id ?? null,
    source: "order",
    videoJobId: null,
    isShowcase,
    brandedVideoUrl: customerSafeFinalVideoUrl(brief?.brandedVideoUrl ?? null),
    bgmAttribution: bgmAttributionFor(finalVideo?.postProduction ?? null),
    title: order.title,
    product: productsByPhoto.get(brief?.storyboardRun?.inputAssetIds?.[0] ?? "") ?? null,
    hook: firstSpokenLine(finalVideo?.postProduction ?? null),
    updatedAt: order.updatedAt,
    status,
    /// 排队与暂停不显示进度（之前暂停写「0%」被读成卡死）。
    progress: status === "ready" ? 100 : active ? Math.round(derived.progressHint * 100) : 0,
    videoUrl: customerSafeFinalVideoUrl(
      finalVideo?.stitchedVideoUrl ?? brief?.finalVideoUrl ?? null,
    ),
    thumbnailUrl: customerSafeFinalVideoUrl(
      finalVideo?.thumbnailUrl ?? brief?.finalThumbnailUrl ?? null,
    ),
    durationSec: brief?.durationSec ?? null,
    aspectRatio: brief?.aspectRatio ?? null,
    failedSceneCount,
    canRetry: failure !== null && failure.retryBlocked === null,
    retryBlocked: failure?.retryBlocked ?? null,
    failureCause: status === "failed" ? (failure?.cause ?? null) : null,
    canRestitch,
    segments,
    redoInFlight,
    /// 只重拼在途（换字幕 / BGM / 片尾落款）：旧成片还挂着可看，新的一版正在合成
    restitchInFlight:
      !isShowcase &&
      Boolean(finalVideo?.previousStitchedVideoUrl) &&
      (finalVideo?.status === "PENDING" || finalVideo?.status === "STITCHING"),
    /// 成片是 READY 却带着报错，只有一种来历：rollbackRestitch 退回了旧成片
    changeFailed:
      !isShowcase &&
      finalVideo?.status === "READY" &&
      Boolean(finalVideo.ffmpegError) &&
      finalVideo.ffmpegError !== RESTITCH_CANCEL_MESSAGE &&
      Date.now() - (finalVideo.finishedAt?.getTime() ?? 0) < CHANGE_FAILED_NOTICE_MS,
    waitingMinutes: status === "generating" ? runningLongMinutes(runningSummary.runningElapsedMs) : null,
    elapsedMinutes: status === "generating" ? runningElapsedMinutes(runningSummary.runningElapsedMs) : null,
  });
}

const CHANGE_FAILED_NOTICE_MS = 24 * 60 * 60_000;

const REDO_IN_FLIGHT_STATUSES: ReadonlySet<string> = new Set([...CANCELLABLE_JOB_STATUSES, "SUCCEEDED"]);

type LibrarySegmentJob = FilmFailureJob & {
  id?: string;
  status: VideoJobStatus;
  segmentIndex?: number | null;
  segmentDurationSec?: number | null;
  outputVideoUrl?: string | null;
  replacesJobId?: string | null;
  createdAt?: Date | null;
};

/** 成片里每段一行（只列已成功、有原片的段），带这一段最近一次重做的状态。 */
function librarySegments(
  currentJobs: LibrarySegmentJob[],
  redoCandidates: LibrarySegmentJob[],
  canRedo: boolean,
): UnifiedLibrarySegment[] {
  const latestRedo = new Map<number, LibrarySegmentJob>();
  for (const job of redoCandidates) {
    if (job.segmentIndex == null) continue;
    const prior = latestRedo.get(job.segmentIndex);
    if (!prior || (job.createdAt?.getTime() ?? 0) >= (prior.createdAt?.getTime() ?? 0)) {
      latestRedo.set(job.segmentIndex, job);
    }
  }
  return currentJobs
    .filter(
      (job): job is LibrarySegmentJob & { segmentIndex: number } =>
        job.segmentIndex != null && job.status === "SUCCEEDED" && Boolean(job.outputVideoUrl),
    )
    .sort((a, b) => a.segmentIndex - b.segmentIndex)
    .map((job) => {
      const latest = latestRedo.get(job.segmentIndex);
      /// 比在用这段还早的候选行是上一轮的残留（之后已有一次重做换上了成片）
      const redo =
        latest && (latest.createdAt?.getTime() ?? 0) >= (job.createdAt?.getTime() ?? 0) ? latest : undefined;
      const failure = redo?.status === "FAILED" ? describeTakeFailure(redo) : null;
      return {
        segmentIndex: job.segmentIndex,
        durationSec: job.segmentDurationSec && job.segmentDurationSec > 0 ? job.segmentDurationSec : null,
        redo: redoStateOf(redo?.status),
        /// 有它，页面才摆「再试一次」
        redoJobId: failure?.canRetry ? (redo?.id ?? null) : null,
        redoCause: failure?.cause ?? null,
        canRedo,
      };
    });
}

function redoStateOf(status: VideoJobStatus | undefined): UnifiedLibrarySegment["redo"] {
  if (!status) return "none";
  if (status === "SUCCEEDED") return "adopting";
  if (status === "FAILED") return "failed";
  if (status === "CANCELLED") return "cancelled";
  return "running";
}

/** 只重拼表单的初值：当前成片的字幕 / 配乐设置（快照读不懂就不给表单）。 */
export function restitchDefaultsFor(postProduction: unknown, options: { directorLine?: boolean } = {}) {
  const parsed = postProductionPlanSchema.safeParse(postProduction);
  if (!parsed.success) return null;
  return {
    captions: parsed.data.captions,
    bgm: parsed.data.audio.bgm,
    signoff: parsed.data.signoff ?? null,
    cornerLogo: parsed.data.cornerLogo === true,
    /// 这条片自带模型原生配的音乐（导演线路）：表单不再摆曲库
    nativeMusic: parsed.data.audio.nativeMusic === true || options.directorLine === true,
  };
}

/** 片里说的每一句、用的哪种语言：按镜头脚本；没有脚本的老片退回后期快照里的口播稿。没有口播就是空的。 */
function filmSpeech(
  visualReference: unknown,
  postProduction: unknown,
  description: string,
): { language: SpokenLanguage; lines: string[] } {
  const script = readStoredDirectorScript(visualReference);
  if (script) return { language: script.spokenLanguage, lines: directorSpokenLines(script.job).map((line) => line.text) };
  const spoken = spokenScript(postProduction) ?? "";
  return { language: guessSpokenLanguage(spoken || description, "en-CA"), lines: splitSentences(spoken) };
}

/** 商家写的整段描述；订单标题只存了它的第一行。 */
function fullDescription(order: Pick<UnifiedLibraryDetailOrder, "productInput" | "title">): string {
  const input = order.productInput;
  const prompt = input && typeof input === "object" && !Array.isArray(input) ? input.rawPrompt : null;
  return typeof prompt === "string" && prompt.trim() ? prompt.trim() : order.title;
}

function toUnifiedLibraryDetail(
  order: UnifiedLibraryDetailOrder,
  isShowcase = false,
  productsByPhoto?: ReadonlyMap<string, LibraryProduct>,
) {
  const row = toUnifiedLibraryRow(order, isShowcase, productsByPhoto);
  if (!row) return null;
  const brief = order.rounds[0]?.angles[0]?.videoBrief ?? null;
  const finalVideo = brief?.finalVideo ?? null;
  const currentJobs = (brief?.videoJobs ?? []).filter(isCurrentSegmentJob);
  const description = fullDescription(order);
  const postProduction = postProductionPlanSchema.safeParse(finalVideo?.postProduction).data;
  return {
    ...row,
    /// 与取消接口同一个判据：从排队到成片合成好之前
    canCancel: !isShowcase && canCancelFilm({ jobs: currentJobs, finalVideo }),
    /// 没成 / 取消的片，这条的额度退回了没有（返还由清扫器做，比失败晚一两分钟）
    creditReturned: Boolean(brief?.quotaRefundedAt),
    /// 没成是哪一刻：订单的更新时间停在提交那一刻，不随失败变（取消会更新它）
    endedAt: filmFailedAt({ finalVideo, videoJobs: currentJobs }) ?? order.updatedAt,
    description,
    madeAt: order.createdAt,
    frameUrl: openingPicture(brief?.storyboardRun),
    targetPlatform: order.targetPlatform,
    speech: filmSpeech(brief?.storyboardRun?.visualReference, finalVideo?.postProduction, description),
    signoff: postProduction?.signoff ?? null,
    /// 下载的文件画面里带没带「AI 生成」小字（开拍前定的，做好之后不变）
    aiLabelInFile: postProduction?.aiLabel === true,
    /// 还在做、但有件事要照实说：查不到进度 / 模型报了问题在确认 / 第一次没成已经自动重来
    followState: currentJobs.map(filmFollowState).find((state) => state !== null) ?? null,
    subtitleFileUrl: customerSafeFinalVideoUrl(
      finalVideo?.subtitleFileUrl ?? null,
    ),
    /// 新的一版在做的时候也给：表单留在原处、锁住，不整块消失
    restitchDefaults: row.canRestitch || row.restitchInFlight
      ? restitchDefaultsFor(finalVideo?.postProduction ?? null, {
          /// 11-17 加 nativeMusic 标记之前出的导演线路成片：快照里没有这个标记，按「故事板带着镜头脚本」来认
          directorLine: isStoredDirectorScript(brief?.storyboardRun?.visualReference),
        })
      : null,
    makingProcess: deriveMakingProcess({
      orderCreatedAt: order.createdAt,
      briefCreatedAt: brief?.createdAt,
      briefStatus: brief?.status ?? null,
      storyboardStatus: brief?.storyboardRun?.status ?? null,
      storyboardCreatedAt: brief?.storyboardRun?.createdAt,
      storyboardApprovedAt: brief?.storyboardRun?.approvedAt,
      storyboardUpdatedAt: brief?.storyboardRun?.updatedAt,
      videoJobs: currentJobs,
      finalVideoStatus: finalVideo?.status ?? null,
      finalVideoStartedAt: finalVideo?.startedAt,
      finalVideoFinishedAt: finalVideo?.finishedAt,
      hasPlayableVideo: Boolean(row.videoUrl),
    }),
  };
}

/// 以前批量生产的 VideoJob → 成品库行（批量生产 2026-11-17 下线，旧片照样列出来）；品牌封装按 videoJobId 粒度操作。
/// 暂停是暂停、取消是取消：之前 PAUSED 归「生成中」、CANCELLED 归「失败」（1025 · B1.4）。
export function batchJobStatusToLibraryStatus(status: VideoJobStatus): UnifiedLibraryStatus {
  switch (status) {
    case "SUCCEEDED":
      return "ready";
    case "FAILED":
      return "failed";
    case "CANCELLED":
      return "cancelled";
    case "PAUSED":
      return "paused";
    case "QUEUED":
      return "planning";
    default:
      return "generating";
  }
}

type BatchLibraryJob = Prisma.VideoJobGetPayload<{
  select: typeof batchLibraryJobSelect;
}>;

const batchLibraryJobSelect = {
  id: true,
  batchIndex: true,
  status: true,
  lastProgress: true,
  submittedAt: true,
  outputVideoUrl: true,
  outputThumbUrl: true,
  brandedVideoUrl: true,
  templateSnapshot: true,
  updatedAt: true,
  batchJob: {
    select: {
      productName: true,
      template: { select: { nameZh: true, name: true } },
    },
  },
} satisfies Prisma.VideoJobSelect;

/**
 * 模板在客户界面上的名字：英文界面用 name，中文界面用 nameZh。
 * 批量成片的标题从这里取——标题拼在服务端、来自数据库，
 * 文案门禁扫不到，之前英文界面就一直挂着「价值感证明」这类中文模板名（B2.5）。
 */
export function templateDisplayName(
  template: { name: string; nameZh: string | null },
  locale: Locale,
): string {
  return locale === "zh-CN" ? (template.nameZh ?? template.name) : template.name;
}

export function toBatchLibraryRow(
  job: BatchLibraryJob,
  isShowcase = false,
  locale: Locale = "zh-CN",
): UnifiedLibraryRow | null {
  if (!job.batchJob) return null;
  const status = batchJobStatusToLibraryStatus(job.status);
  /// 曾经这里读的是 snapshot.durationSec / snapshot.aspectRatio —— 顶层没有这两个 key，
  /// 于是所有批量成片的时长与画幅在成品库里恒为空。它们其实冻在 lockedParams 里。
  const snapshot = readTemplateSnapshot(job.templateSnapshot);
  const templateName = templateDisplayName(job.batchJob.template, locale);
  const index = (job.batchIndex ?? 0) + 1;
  return parseLibraryRow({
    id: `batch-${job.id}`,
    briefId: null,
    source: "batch",
    videoJobId: job.id,
    isShowcase,
    brandedVideoUrl: customerSafeFinalVideoUrl(job.brandedVideoUrl),
    bgmAttribution: bgmAttributionFor(readBatchPostProductionFromSnapshot(job.templateSnapshot)),
    /// 序号放在产品名后面：窄屏截断时吃掉的是模板名，不是唯一能区分的「#12 / #11」。
    title: `${job.batchJob.productName ?? templateName} #${index} · ${templateName}`,
    updatedAt: job.updatedAt,
    status,
    progress:
      status === "ready" ? 100 : status === "generating" ? batchRunningProgress(job.lastProgress, job.submittedAt) : 0,
    videoUrl: customerSafeFinalVideoUrl(job.outputVideoUrl),
    thumbnailUrl: customerSafeFinalVideoUrl(job.outputThumbUrl),
    durationSec: snapshot?.durationSec ?? null,
    aspectRatio: snapshot?.aspectRatio ?? null,
    failedSceneCount: 0,
    canRetry: false,
    canRestitch: false,
  });
}


/**
 * PRD §4.3：素材库要收纳「上传原图、生成产品图、分镜、成片、**图文帖与轮播**、
 * 字幕/导出件」，按业务对象组织。
 *
 * 图文帖没有视频 URL，所以它的「可用」判据是**有没有出图**，
 * 而不是复用视频那套 videoUrl 判空 —— 纯文案帖本来就没有配图，
 * 它一样是可发布的成品，不能因为没有 videoUrl 就被当成半成品过滤掉。
 */
const contentPostLibrarySelect = {
  id: true,
  format: true,
  status: true,
  copyHook: true,
  renderedImageUrls: true,
  updatedAt: true,
} satisfies Prisma.ContentPostSelect;

type ContentPostLibraryRow = Prisma.ContentPostGetPayload<{
  select: typeof contentPostLibrarySelect;
}>;

export function toContentPostLibraryRow(
  post: ContentPostLibraryRow,
  isShowcase = false,
): UnifiedLibraryRow | null {
  /// 商家主动弃用的内容不进素材库，但记录仍在（不物理删除）。
  if (post.status === "DISCARDED") return null;

  const needsImage = post.format === "SINGLE_IMAGE" || post.format === "CAROUSEL";
  /// 轮播中途失败会在 renderedImageUrls 里留 "" 空位：成品库只摆真实的图
  /// （空串过不了 URL 校验，会把整行丢掉）。
  const images = post.renderedImageUrls.filter((url) => url.trim() !== "");
  const hasImages = images.length > 0;
  /// 图文出图整套 2026-11-16 删了（没有在途任务，也不会再有）：帖子不再有「出图中」这个状态。
  /// 没出过图的单图帖 / 轮播、只有脚本的短视频帖是「准备中」——成品库页只摆 ready 的，这些不显示。
  const status = (needsImage && !hasImages) || post.format === "VIDEO" ? "planning" : "ready";

  return parseLibraryRow({
    id: `post-${post.id}`,
    briefId: null,
    source: "post",
    videoJobId: null,
    isShowcase,
    brandedVideoUrl: null,
    /// 标题用帖子自己的钩子文案：同一计划的多个帖子若都叫「主题 · 形态」，
    /// 在成品库里看起来就是一堆重复行（0802 Lucas 实测反馈）。形态不拼进标题：那是要翻译的字
    title: post.copyHook,
    updatedAt: post.updatedAt,
    status,
    progress: status === "ready" ? 100 : 0,
    /// 图文帖没有视频；配图走 imageUrls，UI 据此渲染图而不是播放器。
    videoUrl: null,
    thumbnailUrl: images[0] ?? null,
    imageUrls: images,
    durationSec: null,
    aspectRatio: needsImage ? "2:3" : null,
    failedSceneCount: 0,
    canRetry: false,
    canRestitch: false,
  });
}

/**
 * Terminal failures without playable media are operational records, not useful
 * customer library items. Keep recoverable outputs visible even when their
 * status is failed so support and customers do not lose access to media.
 *
 * 失败行由「需要处理」区单独列出（exchange-readings.loadNeedsAttention，与导轨徽标同一个查询），
 * 取消的没有媒体也不进列表——取消是商家自己的决定，不是待办。
 */
export function filterCustomerLibraryRows<Row extends UnifiedLibraryRow>(rows: Row[]): Row[] {
  /// 图文帖没有 videoUrl 也可能是完整成品（纯文案帖），
  /// 所以只对视频来源套「失败 / 取消且无可播放媒体则隐藏」这条规则。
  return rows.filter(
    (row) =>
      row.source === "post" ||
      (row.status !== "failed" && row.status !== "cancelled") ||
      Boolean(row.videoUrl),
  );
}

/** 每个来源最多读这么多行；超出时页面写明截断（游标分页在下一轮）。 */
export const LIBRARY_ROWS_PER_SOURCE = 300;

/**
 * 成品库那面墙上的一行：合同里的那一行，加上墙自己要的几样——哪天做的、说的什么话、开场画面、落款、失败的下文。
 * 以前做的批量成片和图文帖没有脚本，这几样都是空的。
 */
export type LibraryWallRow = UnifiedLibraryRow & {
  /// 提交的那一刻：成片按它排、按它分月（换过字幕、重拍过也不挪位置）
  madeAt: Date;
  /// 片里说的是哪种语言、说了哪几句；没有口播的老片、图文帖是 null 和空的
  language: SpokenLanguage | null;
  lines: string[];
  /// 选定的那张开场画面（没有就是第一张商品照片）；片子没出来之前就拿它当这条片的样子
  frameUrl: string | null;
  /// 片尾写了谁家的（发布文案跟着它写）
  signoff: { brandName: string; cta: string | null } | null;
  creditReturned: boolean;
  /// 没成、取消是哪一刻；别的状态就是最近动过的时刻
  endedAt: Date;
};

export type LibraryWall = {
  rows: Array<LibraryWallRow & { liked: boolean }>;
  /// 这一刻之后没做成的，商家还没看过（与壳层的提醒同一个起点）
  failuresSince: Date;
  /** 本人数据里有来源超过了每来源上限（只显示最近的 LIBRARY_ROWS_PER_SOURCE 条）。 */
  truncated: boolean;
  perSourceLimit: number;
};

/** 片子没出来之前拿什么当它的样子：选定的开场画面，没有就是第一张商品照片。 */
function openingPicture(run: { frames: Array<{ outputUrl: string | null }>; inputImageUrls: string[] } | null | undefined): string | null {
  return customerSafeFinalVideoUrl(run?.frames[0]?.outputUrl ?? run?.inputImageUrls[0] ?? null);
}

function toLibraryWallRow(
  order: UnifiedLibraryOrder,
  isShowcase: boolean,
  productsByPhoto?: ReadonlyMap<string, LibraryProduct>,
): LibraryWallRow | null {
  const row = toUnifiedLibraryRow(order, isShowcase, productsByPhoto);
  if (!row) return null;
  const brief = order.rounds[0]?.angles[0]?.videoBrief ?? null;
  const finalVideo = brief?.finalVideo ?? null;
  const speech = filmSpeech(brief?.storyboardRun?.visualReference, finalVideo?.postProduction, order.title);
  const signoff = postProductionPlanSchema.safeParse(finalVideo?.postProduction).data?.signoff;
  return {
    ...row,
    madeAt: order.createdAt,
    language: speech.lines.length > 0 || brief?.storyboardRun ? speech.language : null,
    lines: speech.lines,
    frameUrl: openingPicture(brief?.storyboardRun),
    signoff: signoff?.enabled ? { brandName: signoff.brandName, cta: signoff.cta ?? null } : null,
    creditReturned: Boolean(brief?.quotaRefundedAt),
    endedAt: filmFailedAt({ finalVideo, videoJobs: (brief?.videoJobs ?? []).filter(isCurrentSegmentJob) }) ?? order.updatedAt,
  };
}

function withoutScript(row: UnifiedLibraryRow | null): LibraryWallRow | null {
  return row && { ...row, madeAt: row.updatedAt, language: null, lines: [], frameUrl: null, signoff: null, creditReturned: false, endedAt: row.updatedAt };
}

function mapRows(
  orders: UnifiedLibraryOrder[],
  batchJobs: BatchLibraryJob[],
  contentPosts: ContentPostLibraryRow[],
  isShowcase: boolean,
  locale: Locale,
  productsByPhoto?: ReadonlyMap<string, LibraryProduct>,
): LibraryWallRow[] {
  return [
    ...orders.map((order) => toLibraryWallRow(order, isShowcase, productsByPhoto)),
    ...batchJobs.map((job) => withoutScript(toBatchLibraryRow(job, isShowcase, locale))),
    ...contentPosts.map((post) => withoutScript(toContentPostLibraryRow(post, isShowcase))),
  ]
    .filter((row): row is LibraryWallRow => row !== null)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
}

async function loadRowsForOwner(
  ownerId: string,
  locale: Locale,
): Promise<{ rows: LibraryWallRow[]; truncated: boolean }> {
  /// 多取一行用来判断是否截断。
  const take = LIBRARY_ROWS_PER_SOURCE + 1;
  const [orders, batchJobs, contentPosts, productsByPhoto] = await Promise.all([
    db.deliveryOrder.findMany({
      where: { createdById: ownerId, productCategory: "unified_input" },
      orderBy: { updatedAt: "desc" },
      take,
      select: unifiedLibraryOrderSelect,
    }),
    db.videoJob.findMany({
      where: { batchJob: { userId: ownerId } },
      orderBy: { updatedAt: "desc" },
      take,
      select: batchLibraryJobSelect,
    }),
    /// PRD §4.3：图文帖与轮播也要进素材库，否则商家出完图就找不到它们了。
    db.contentPost.findMany({
      where: { plan: { userId: ownerId } },
      orderBy: { updatedAt: "desc" },
      take,
      select: contentPostLibrarySelect,
    }),
    loadProductsByPhoto(ownerId),
  ]);
  const truncated = [orders, batchJobs, contentPosts].some((list) => list.length > LIBRARY_ROWS_PER_SOURCE);
  const rows = mapRows(
    orders.slice(0, LIBRARY_ROWS_PER_SOURCE),
    batchJobs.slice(0, LIBRARY_ROWS_PER_SOURCE),
    contentPosts.slice(0, LIBRARY_ROWS_PER_SOURCE),
    false,
    locale,
    productsByPhoto,
  );

  return { rows, truncated };
}

/**
 * 样片账号名下、被白名单点名的单条订单（按订单 id，或按它的成片 FinalVideo id）。
 * 白名单里没有单条来源时返回 null——不查。
 */
export function showcaseOrderWhere(
  ownerId: string,
  allow: ShowcaseAllowlist,
): Prisma.DeliveryOrderWhereInput | null {
  const clauses: Prisma.DeliveryOrderWhereInput[] = [];
  if (allow.orderIds.length > 0) clauses.push({ id: { in: allow.orderIds } });
  if (allow.finalVideoIds.length > 0) {
    clauses.push({
      rounds: { some: { angles: { some: { videoBrief: { is: { finalVideoId: { in: allow.finalVideoIds } } } } } } },
    });
  }
  if (clauses.length === 0) return null;
  return { createdById: ownerId, productCategory: "unified_input", OR: clauses };
}

/** 样片每个账号都看得到，名字跟着界面语言走，不用库里存的中文标题。 */
function withShowcaseTitle<Row extends Pick<UnifiedLibraryRow, "id" | "title">>(row: Row, locale: Locale): Row {
  return { ...row, title: SHOWCASE_TITLES[row.id]?.[locale] ?? row.title };
}

/**
 * 白名单样片（2026-10-25 审计 A10）：只查被点名、且属于样片账号的条目，标 isShowcase、只留已成片。
 * 之前是把样片账号的全部已完成内容注入进来（混着非 SunnyShutter 的测试片）。
 */
async function loadShowcaseRows(
  ownerId: string,
  allow: ShowcaseAllowlist,
  locale: Locale,
): Promise<LibraryWallRow[]> {
  const orderWhere = showcaseOrderWhere(ownerId, allow);
  const [orders, batchJobs, contentPosts] = await Promise.all([
    orderWhere
      ? db.deliveryOrder.findMany({
          where: orderWhere,
          orderBy: { updatedAt: "desc" },
          take: LIBRARY_ROWS_PER_SOURCE,
          select: unifiedLibraryOrderSelect,
        })
      : Promise.resolve([] as UnifiedLibraryOrder[]),
    allow.batchVideoJobIds.length > 0
      ? db.videoJob.findMany({
          where: { id: { in: allow.batchVideoJobIds }, batchJob: { userId: ownerId } },
          orderBy: { updatedAt: "desc" },
          take: LIBRARY_ROWS_PER_SOURCE,
          select: batchLibraryJobSelect,
        })
      : Promise.resolve([] as BatchLibraryJob[]),
    allow.contentPostIds.length > 0
      ? db.contentPost.findMany({
          where: { id: { in: allow.contentPostIds }, plan: { userId: ownerId } },
          orderBy: { updatedAt: "desc" },
          take: LIBRARY_ROWS_PER_SOURCE,
          select: contentPostLibrarySelect,
        })
      : Promise.resolve([] as ContentPostLibraryRow[]),
  ]);
  return mapRows(orders, batchJobs, contentPosts, true, locale)
    .filter((row) => row.status === "ready")
    .map((row) => withShowcaseTitle(row, locale));
}

/** 商家点过「满意」的那些片（按 brief 认）。评价表还没建就当没有。 */
async function loadLikedBriefIds(userId: string): Promise<Set<string>> {
  const liked = await db.videoFeedback
    .findMany({ where: { userId, rating: "up" }, select: { videoBriefId: true } })
    .catch((error: unknown) => {
      if (!isMissingTableError(error)) throw error;
      return [];
    });
  return new Set(liked.map((feedback) => feedback.videoBriefId));
}

/**
 * 成品库那面墙：本人的片在前，白名单里的样片在后（白名单默认空：新账号看到的是真实空态）。
 * 没做成的也在里面（墙的最后一栏，看过了也还找得到）；自己取消、又没留下能放的片的不列——那是商家自己的决定，不是待办。
 */
export async function loadLibraryWall(
  userId: string,
  {
    locale = "zh-CN",
    showcaseSamples = SHOWCASE_SAMPLES,
  }: { locale?: Locale; showcaseSamples?: readonly ShowcaseSample[] } = {},
): Promise<LibraryWall> {
  const showcase = await resolveShowcaseFor(userId, showcaseSamples);
  const [own, samples, liked, workspace] = await Promise.all([
    loadRowsForOwner(userId, locale),
    showcase ? loadShowcaseRows(showcase.ownerId, showcase.allow, locale) : Promise.resolve([] as LibraryWallRow[]),
    loadLikedBriefIds(userId),
    db.workspace.findUnique({ where: { ownerId: userId }, select: { failuresAckedAt: true } }),
  ]);
  return {
    rows: [...own.rows.filter((row) => row.status !== "cancelled" || Boolean(row.videoUrl)), ...samples].map((row) => ({
      ...row,
      liked: !row.isShowcase && row.briefId !== null && liked.has(row.briefId),
    })),
    failuresSince: needsAttentionSince(new Date(), workspace?.failuresAckedAt),
    truncated: own.truncated,
    perSourceLimit: LIBRARY_ROWS_PER_SOURCE,
  };
}

/** 这个月还能拍几条（新拍和重拍用的是同一份总量）：重拍那一栏按下去之前先说。 */
export async function loadFilmingLeft(userId: string): Promise<number> {
  const { meters } = await getUsageSummary(userId);
  return meters.find((meter) => meter.resource === "SEEDANCE_SEGMENT")?.remaining ?? 0;
}

/** 店名（注册时填的）：片尾落款第一次打开时先填它。 */
export async function loadShopName(userId: string): Promise<string> {
  const workspace = await db.workspace.findUnique({ where: { ownerId: userId }, select: { name: true } });
  return workspace?.name ?? "";
}

/** 写好了还没拍的脚本，带上画好的第一张开场画面（没画好就是商品照片）。 */
export async function loadWaitingScripts(userId: string): Promise<Array<PendingStoryboardSummary & { frameUrl: string | null }>> {
  const rounds = await listPendingStoryboardsForUser(userId);
  if (rounds.length === 0) return [];
  const frames = await db.storyboardFrame.findMany({
    where: { storyboardRunId: { in: rounds.map((round) => round.id) }, isCurrent: true, status: "SUCCEEDED", outputUrl: { not: null } },
    orderBy: { ordinal: "desc" },
    select: { storyboardRunId: true, outputUrl: true },
  });
  /// 倒着排再逐个盖：留下的是序号最小的那一张
  const frameByRound = new Map(frames.map((frame) => [frame.storyboardRunId, frame.outputUrl]));
  return rounds.map((round) => ({ ...round, frameUrl: customerSafeFinalVideoUrl(frameByRound.get(round.id) ?? null) }));
}

/**
 * 最近几条视频（新手引导看做到哪一步了）：只读本人、只取最近 take 条（单条 + 批量，不含图文帖），
 * 不扫整个成品库。
 */
export async function loadRecentVideoRows(
  userId: string,
  { take, locale }: { take: number; locale: Locale },
): Promise<UnifiedLibraryRow[]> {
  const [orders, batchJobs] = await Promise.all([
    db.deliveryOrder.findMany({
      where: { createdById: userId, productCategory: "unified_input" },
      orderBy: { updatedAt: "desc" },
      take,
      select: unifiedLibraryOrderSelect,
    }),
    db.videoJob.findMany({
      where: { batchJob: { userId } },
      orderBy: { updatedAt: "desc" },
      take,
      select: batchLibraryJobSelect,
    }),
  ]);
  return filterCustomerLibraryRows(mapRows(orders, batchJobs, [], false, locale)).slice(0, take);
}

export async function getUnifiedLibraryItem(
  userId: string,
  orderId: string,
  showcaseSamples: readonly ShowcaseSample[] = SHOWCASE_SAMPLES,
) {
  if (!isPathId(orderId)) return null;
  const own = await db.deliveryOrder.findFirst({
    where: {
      id: orderId,
      createdById: userId,
      productCategory: "unified_input",
    },
    select: unifiedLibraryDetailSelect,
  });
  if (own) return toUnifiedLibraryDetail(own, false, await loadProductsByPhoto(userId));

  // 命中白名单样片（且属于样片账号、已成片）才以只读样片形式返回；白名单默认空 ⇒ 404。
  const showcase = await resolveShowcaseFor(userId, showcaseSamples);
  if (!showcase) return null;
  const sampleWhere = showcaseOrderWhere(showcase.ownerId, showcase.allow);
  if (!sampleWhere) return null;
  const sample = await db.deliveryOrder.findFirst({
    where: { ...sampleWhere, id: orderId },
    select: unifiedLibraryDetailSelect,
  });
  const detail = sample ? toUnifiedLibraryDetail(sample, true) : null;
  return detail && detail.status === "ready" ? withShowcaseTitle(detail, await getServerLocale()) : null;
}
