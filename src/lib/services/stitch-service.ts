import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { isDeepStrictEqual } from "util";
import {
  FinalVideoStatus,
  Prisma,
  VideoBriefStatus,
  VideoJobStatus,
} from "@prisma/client";
import { db } from "@/lib/db";
import { readDirectorPlanVoiceoverChunks } from "@/lib/schemas/director-plan";
import { cornerLogoFilter, cornerLogoGeometry } from "@/lib/video-generation/director-plan";
import { postProductionPlanSchema } from "@/lib/schemas/unified-input";
import type { PostProductionPlan } from "@/types/video-generation";
import {
  canRestitchBriefStatus,
  isPreDeliveryBriefStatus,
  PRE_DELIVERY_RENDER_STATUSES,
} from "@/lib/video-generation/brief-delivery-state";
import { filmFileName } from "@/lib/video-generation/film-file-name";
import { BRIEF_STITCH_FAILED_MESSAGE, isClipUnusable, takeNotComposedError } from "@/lib/video-generation/stitch-failure";
import { fetchBrandLogo, type BrandLogo } from "@/lib/media/brand-logo";
import { downloadToFile } from "@/lib/media/clip-download";
import { isEphemeralSignedUrl } from "@/lib/media/ephemeral-url";

/// 原本定义在这里；抽成轻模块后原样再导出，调用方（scripts / tests）不用改。
export { isEphemeralSignedUrl };
import {
  mergeRestitchPatch,
  parseRestitchPatch,
  RestitchRejectedError,
  restitchPatchIsNoop,
} from "@/lib/video-generation/restitch-patch";
import type { BrollClaimSegment } from "@/lib/video-generation/broll-segment-compose";
import {
  captionSpeechAlignEnabled,
  transcribeSpeechWithOpenAi,
} from "@/lib/providers/openai-transcription";
import {
  isSegmentRedoCandidate,
  SegmentRedoRejectedError,
} from "@/lib/video-generation/segment-redo";
import {
  composeTimeline,
  probeClip,
  resolveAspectResolution,
  runStitchStep,
  stitchKeyframeArgs,
  STITCH_VIDEO_CRF,
  STITCH_X264_PRESET,
  StitchBudgetExceededError,
  StitchCompositionError,
  type MediaBudget,
  type TimelineClip,
  type TimelineClipReport,
  type TimelineClipRole,
} from "@/lib/media/stitch-pipeline";
import {
  resolveStitchRuntimeMode,
  type StitchRuntimeMode,
} from "@/lib/media/stitch-runtime";
import { archiveSourceClip } from "./clip-archive-service";
import { chargeReturnedCredit, refundFailedBrief, refundFailedSegmentRedo } from "./quota-refund-service";
import { retryWrite } from "./retry-write";

/**
 * Stitch Service —— 多段成片的状态机 + 唯一的成功写入点。
 *
 * C3（2026-10-25）：生产只有一套合成实现 —— 应用内合成器（本文件 + stitch-composer +
 * src/lib/media/stitch-pipeline），跑在专用 Vercel 函数里（/api/cron/stitch-dispatch）。
 *
 *   运行模式（src/lib/media/stitch-runtime.ts）：
 *     inprocess（生产默认）—— 用户请求 / poll-videos 里只把 FinalVideo 留在 PENDING（就绪），
 *                不写库、不跑 ffmpeg；stitch-dispatch cron 用 claim 同一套 CAS 认领后进程内合成。
 *     external（回滚）    —— 与改造前完全一致：写「awaiting external stitcher」占位，
 *                由 GitHub Actions runner（scripts/stitch-runner.ts）经 internal API 认领。
 *     local（开发）       —— 在触发它的请求里直接认领 + 合成（与 inprocess 同一合成器）。
 *
 *   entrypoint：
 *     1) stitchFinalVideo(id)         —— 按模式决定：占位 / 留 PENDING / 内联合成
 *     2) claimStitchTask()            —— 外部 runner 认领（CAS PENDING→STITCHING + attemptToken）
 *        claimNextReadyFinalVideo()   —— 同一个 CAS，进程内合成器用（可按剩余预算挑任务）
 *     3) finishStitchTask(...)        —— 唯一成功写入点：审核 → READY + 成片 / 缩略图 / 字幕
 *                                        → brief QA_PENDING（markBriefReady）。runner 回调与
 *                                        进程内合成都走这里，失败同样在这里落 FAILED。
 *     4) runClaimedStitchAttempt(...) —— 进程内 / 本地：合成 → finishStitchTask；断线、时间不够
 *                                        这类一时的问题 → 放回 PENDING；任务被取消 / 收回 → 不写任何东西。
 *     5) restitchReadyFinalVideo(...)  —— P05-B 只重拼：READY 成片换字幕样式 / 配乐，
 *                                        CAS READY → PENDING 并把旧成片 URL 存进
 *                                        previousStitchedVideoUrl，再走同一套合成器。
 *        rollbackRestitch(...)         —— 只重拼的统一回滚出口：失败 / 清扫超时 / 取消都回到
 *                                        READY + 旧成片，不改 brief；四处调用见函数注释。
 *
 *   失败处理：一时的问题（断线、存储、数据库抖动）自动再来，隔 30 秒、4 分钟各一次（stitchAttempts 计数，
 *   满 3 次才算失败）；片段或设置本身的问题当场失败。第一次交付失败：这一单记成失败、额度退回一次
 *   （settleFailedStitch），商家可以在成品库再试。写到一半断了的收尾由 settleUnfinishedStitches 每分钟补齐。
 *   函数被平台杀掉 → 行停在 STITCHING → requeueLostStitches 几分钟后放回（外部 runner 由 sweep-service 超时收回）。
 *   只重拼（previousStitchedVideoUrl 非空）的失败一律回滚到旧片，永远不落 FAILED。
 */

export const MAX_STITCH_ATTEMPTS = 3;
export const STALE_STITCH_ATTEMPT_CODE = "STALE_STITCH_ATTEMPT";
export const STITCH_ATTEMPT_LOST_CODE = "STITCH_ATTEMPT_LOST";
export const STITCH_CANDIDATE_PAGE_SIZE = 20;
const AWAITING_EXTERNAL_STITCHER = "awaiting external stitcher";

type StitchReadinessCandidate = {
  segmentCount: number;
  segments: ReadonlyArray<{
    status: VideoJobStatus;
    outputVideoUrl: string | null;
    segmentIndex?: number | null;
  }>;
};

/** 每个 segmentIndex 只能挂一行（P05-C 换挂若漏摘旧行，按条数凑满会拼出重复段）。 */
function hasDuplicateSegmentIndex(segments: StitchReadinessCandidate["segments"]): boolean {
  const seen = new Set<number>();
  for (const segment of segments) {
    if (segment.segmentIndex == null) continue;
    if (seen.has(segment.segmentIndex)) return true;
    seen.add(segment.segmentIndex);
  }
  return false;
}

/**
 * Readiness remains an application-level invariant because Prisma cannot
 * compare the relation count with FinalVideo.segmentCount in a where clause.
 * Callers should still pre-filter obviously incomplete segments in SQL, then
 * use this exact-count check before claiming or dispatching work.
 */
export function isStitchCandidateReady(
  candidate: StitchReadinessCandidate,
): boolean {
  return (
    candidate.segments.length === candidate.segmentCount &&
    !hasDuplicateSegmentIndex(candidate.segments) &&
    candidate.segments.every(
      (segment) =>
        segment.status === VideoJobStatus.SUCCEEDED &&
        Boolean(segment.outputVideoUrl),
    )
  );
}

export interface StitchResult {
  finalVideoId: string;
  ok: boolean;
  status: FinalVideoStatus;
  stitchedVideoUrl?: string | null;
  subtitleFileUrl?: string | null;
  error?: string | null;
  skipped?: boolean;
  /// 外部 runner 的 attempt token 已过期；调用方应返回 HTTP 409，不得重放写入。
  conflict?: boolean;
  /// external 模式：已记录占位，等 GH Action 拉
  awaitingExternal?: boolean;
  /// inprocess 模式：已就绪留在 PENDING，等 stitch-dispatch 函数认领合成
  awaitingInprocess?: boolean;
  /// 只重拼失败：已回滚到旧成片（status 回 READY，stitchedVideoUrl 为旧 URL）
  rolledBack?: boolean;
}

export interface ClaimedStitchTask {
  finalVideoId: string;
  attemptToken: string;
  segmentUrls: string[];
  aspectRatio: string;
  targetDurationSec: number;
  postProduction: PostProductionPlan | null;
  /// b-roll 任务附带：runner 需要先「素材+TTS→段合成」再进拼接后期。
  /// null/缺省 = 普通任务（段已是成品视频）。
  brollSegments?: BrollClaimSegment[] | null;
  /// P04-C：派发时持久化的各段台词（stitchTaskPayload 从 brief.directorPlan 读）；缺省 = runner 按段时长切字幕。
  /// 与 scripts/stitch-runner.ts 的 StitchTask 同形。
  voiceoverChunks?: string[] | null;
}

/**
 * 实拍图库（b-roll）线路 2026-11-16 删除（入口 10-28 就撤了）。旧的 b-roll 成片照常能看能下载，
 * 但不能再重新合成：只重拼在预检（prepareRestitch）就拒绝，应用内合成器认出来也明确失败（BROLL_ROUTE_RETIRED）。
 * 这句话直接给客户看。
 */
export const BROLL_ROUTE_RETIRED_MESSAGE =
  "这条成片是用已下线的实拍图库线路做的，不能再更换字幕 / 配乐 / 片尾落款；成片照常可以看和下载。想换效果，请用同样的素材再做一条。";

/**
 * 从段任务的 assignedAssets 认出旧的 b-roll 成片（全部段都带 broll 标记才算；混合形态不存在——
 * 当初整链同源写入）。线路删了之后只用来「认出来」：拒绝重新合成、不让图库原片被当成片复用；
 * 运维重烧字幕（scripts/ops/reburn-final-video-captions.ts → scripts/stitch-runner.ts）仍靠它带出段输入。
 */
export function extractBrollClaimSegments(
  segments: Array<{
    segmentIndex: number | null;
    outputVideoUrl: string | null;
    assignedAssets: unknown;
  }>,
): BrollClaimSegment[] | null {
  if (segments.length === 0) return null;
  const out: BrollClaimSegment[] = [];
  for (const [index, segment] of segments.entries()) {
    const assets = segment.assignedAssets;
    const broll =
      assets && typeof assets === "object"
        ? (assets as { broll?: { ttsAudioUrl?: unknown } }).broll
        : null;
    const ttsAudioUrl =
      broll && typeof broll === "object" && typeof broll.ttsAudioUrl === "string"
        ? broll.ttsAudioUrl
        : null;
    if (!ttsAudioUrl || !segment.outputVideoUrl) return null;
    out.push({
      segmentIndex: segment.segmentIndex ?? index,
      clipUrl: segment.outputVideoUrl,
      ttsAudioUrl,
    });
  }
  return out;
}

/**
 * runner 任务载荷（纯映射，不写库）：生产认领 claimStitchTask 与运维重烧字幕
 * （scripts/ops/reburn-final-video-captions.ts）共用这一份，两边合成输入不会漂移。
 * 段须按 segmentIndex 升序传入。
 */
export function stitchTaskPayload(fv: {
  targetDurationSec: number;
  postProduction: unknown;
  brief: { aspectRatio: string | null; directorPlan?: unknown } | null;
  segments: Array<{ segmentIndex: number | null; outputVideoUrl: string | null; assignedAssets: unknown }>;
}) {
  /// P04-C：派发时持久化的各段台词（查询没带 directorPlan / 旧计划没有 → 不带，runner 按段时长切）
  const voiceoverChunks = readDirectorPlanVoiceoverChunks(fv.brief?.directorPlan);
  return {
    segmentUrls: fv.segments.map((s) => s.outputVideoUrl as string),
    aspectRatio: fv.brief?.aspectRatio ?? "9:16",
    targetDurationSec: fv.targetDurationSec,
    postProduction: parsePersistedPostProduction(fv.postProduction),
    brollSegments: extractBrollClaimSegments(fv.segments),
    ...(voiceoverChunks ? { voiceoverChunks } : {}),
  };
}

export function parsePersistedPostProduction(
  input: unknown,
): PostProductionPlan | null {
  if (input == null) return null;
  const parsed = postProductionPlanSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error("FinalVideo contains an invalid post-production snapshot");
  }
  return parsed.data;
}

/**
 * 拾取并处理所有 ready-to-stitch 的 FinalVideo（遗留 stitch-videos cron，仅 local 模式调用）。
 */
export async function processPendingFinalVideos(limit = 5): Promise<{
  scanned: number;
  stitched: number;
  failed: number;
  skipped: number;
  awaiting: number;
}> {
  const candidates = await db.finalVideo.findMany({
    where: {
      status: FinalVideoStatus.PENDING,
      stitchAttempts: { lt: MAX_STITCH_ATTEMPTS },
    },
    take: limit,
    orderBy: { updatedAt: "asc" },
  });

  let stitched = 0;
  let failed = 0;
  let skipped = 0;
  let awaiting = 0;
  for (const fv of candidates) {
    const result = await stitchFinalVideo(fv.id);
    if (result.awaitingExternal || result.awaitingInprocess) awaiting++;
    else if (result.skipped) skipped++;
    else if (result.ok) stitched++;
    else failed++;
  }
  return { scanned: candidates.length, stitched, failed, skipped, awaiting };
}

export type StitchDecision =
  /// external（或演示模式下的 b-roll）：写占位，等外部 runner 认领
  | "await_external"
  /// inprocess：什么都不写，留 PENDING 等 stitch-dispatch 函数认领
  | "await_inprocess"
  /// legacy 单段 + 持久 URL：直接复用首段（external / local 的旧捷径，保持不变）
  | "reuse_single_segment"
  /// ENABLE_VIDEO_STITCHING=false 演示模式：复用首段 URL
  | "reuse_first_segment_demo"
  /// local：在本请求里认领 + 合成
  | "compose_inline";

/**
 * 纯决策：一条就绪的 FinalVideo 在当前运行模式下怎么推进。
 * external / local 的分支顺序与改造前逐条一致（回滚 = 原样）；inprocess 一律不内联合成。
 */
export function decideStitchPath(args: {
  mode: StitchRuntimeMode;
  isBroll: boolean;
  isUnified: boolean;
  segmentCount: number;
  firstSegmentUrl: string | null;
  demo: boolean;
}): StitchDecision {
  if (args.isBroll) {
    /// b-roll 段是「素材 + TTS 输入」而非成品视频，必须先合成 ——
    /// 绝不能落进单段捷径/演示捷径（把图库原片直接当成片交付）。
    if (args.mode === "external" || args.demo) return "await_external";
    return args.mode === "inprocess" ? "await_inprocess" : "compose_inline";
  }
  if (args.isUnified) {
    if (args.mode === "external") return "await_external";
    return args.mode === "inprocess" ? "await_inprocess" : "compose_inline";
  }
  if (args.mode === "inprocess") {
    /// 生产：单段也走合成器（语音安全裁尾杀假名片 + 成片缩略图 + 转存持久存储）
    return args.demo ? "reuse_first_segment_demo" : "await_inprocess";
  }
  /// 单段：直接复用首段 URL。临时签名 URL（Seedance TOS 24h 过期）除外 ——
  /// 过期后 403，用户视角等于视频丢失；这类必须走真实 stitch 转存持久存储。
  if (
    args.segmentCount === 1 &&
    args.firstSegmentUrl &&
    !isEphemeralSignedUrl(args.firstSegmentUrl)
  ) {
    return "reuse_single_segment";
  }
  if (args.demo) return "reuse_first_segment_demo";
  return args.mode === "external" ? "await_external" : "compose_inline";
}

/**
 * 拼接一个 FinalVideo：状态机入口（reconcile / poll-videos / 重试 / 本地 cron 都调这里）。
 */
export async function stitchFinalVideo(
  finalVideoId: string,
): Promise<StitchResult> {
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    include: {
      brief: { select: { id: true } },
      segments: { orderBy: { segmentIndex: "asc" } },
    },
  });
  if (!fv) {
    return {
      finalVideoId,
      ok: false,
      status: FinalVideoStatus.FAILED,
      error: "FinalVideo 不存在",
    };
  }

  if (fv.status !== FinalVideoStatus.PENDING) {
    return { finalVideoId, ok: false, status: fv.status, skipped: true };
  }

  /// 段必须齐 + 全 SUCCEEDED，否则跳过（等下一轮 cron）
  const allSucceeded =
    fv.segments.length === fv.segmentCount &&
    fv.segments.every(
      (s) => s.status === VideoJobStatus.SUCCEEDED && !!s.outputVideoUrl,
    );
  if (!allSucceeded) {
    return {
      finalVideoId,
      ok: false,
      status: FinalVideoStatus.PENDING,
      skipped: true,
    };
  }

  const mode = stitchRuntimeMode();
  const isBroll = extractBrollClaimSegments(fv.segments) !== null;
  /// 只有 b-roll 之外才需要查 unified plan（与改造前的判定顺序一致）
  const isUnified = !isBroll && (await briefHasUnifiedAssembly(fv.brief?.id));
  const decision = decideStitchPath({
    mode,
    isBroll,
    isUnified,
    segmentCount: fv.segmentCount,
    firstSegmentUrl: fv.segments[0]?.outputVideoUrl ?? null,
    demo: process.env.ENABLE_VIDEO_STITCHING === "false",
  });

  switch (decision) {
    case "await_inprocess":
      return {
        finalVideoId,
        ok: false,
        status: FinalVideoStatus.PENDING,
        awaitingInprocess: true,
      };
    case "await_external":
      await db.finalVideo.updateMany({
        where: { id: fv.id, status: FinalVideoStatus.PENDING },
        data: { ffmpegError: AWAITING_EXTERNAL_STITCHER },
      });
      return {
        finalVideoId,
        ok: false,
        status: FinalVideoStatus.PENDING,
        awaitingExternal: true,
        error: AWAITING_EXTERNAL_STITCHER,
      };
    case "reuse_single_segment":
    case "reuse_first_segment_demo": {
      const first = fv.segments[0];
      await db.finalVideo.update({
        where: { id: fv.id },
        data: {
          status: FinalVideoStatus.READY,
          stitchedVideoUrl: first.outputVideoUrl,
          thumbnailUrl: first.outputThumbUrl,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });
      if (fv.brief) await markBriefReady(fv.brief.id);
      return {
        finalVideoId,
        ok: true,
        status: FinalVideoStatus.READY,
        stitchedVideoUrl: first.outputVideoUrl,
      };
    }
    case "compose_inline": {
      const attemptToken = await claimFinalVideoForStitch(fv.id);
      if (!attemptToken) {
        return { finalVideoId, ok: false, status: fv.status, skipped: true };
      }
      const outcome = await runClaimedStitchAttempt({ finalVideoId, attemptToken });
      return outcome.result;
    }
  }
}

/**
 * local 模式：对指定 FinalVideo 做与 claimStitchTask 同一个 CAS
 * （PENDING → STITCHING + attemptToken + startedAt）。抢不到返回 null。
 */
export async function claimFinalVideoForStitch(
  finalVideoId: string,
): Promise<string | null> {
  const attemptToken = randomUUID();
  const claim = await db.finalVideo.updateMany({
    where: { id: finalVideoId, status: FinalVideoStatus.PENDING },
    data: {
      status: FinalVideoStatus.STITCHING,
      stitchAttemptToken: attemptToken,
      startedAt: new Date(),
      ffmpegError: null,
    },
  });
  return claim.count > 0 ? attemptToken : null;
}

/// 上一次没成之后隔多久再来：第一次多半只是断了一下；第二次多等一会儿，给存储或数据库恢复的时间
const STITCH_RETRY_DELAYS_MS = [30_000, 4 * 60_000];

/** 排队中的成片现在能不能认领：没试过的马上做，试过的等够时间（PENDING 上的 startedAt = 重新排队时刻）。 */
export function stitchRetryDue(
  row: { stitchAttempts?: number; startedAt?: Date | null },
  now: Date,
): boolean {
  const delayMs = STITCH_RETRY_DELAYS_MS[(row.stitchAttempts ?? 0) - 1];
  return !delayMs || !row.startedAt || now.getTime() - row.startedAt.getTime() >= delayMs;
}

type StitchCandidateRow = {
  id: string;
  segmentCount: number;
  targetDurationSec: number;
  stitchAttempts: number;
  startedAt: Date | null;
  postProduction: unknown;
  brief: { aspectRatio: string | null; directorPlan?: unknown } | null;
  segments: Array<{
    segmentIndex: number | null;
    status: VideoJobStatus;
    outputVideoUrl: string | null;
    assignedAssets: unknown;
  }>;
};

/**
 * 认领核心（外部 runner 与进程内合成器共用同一个 CAS）：
 *   - 找 PENDING + 所有段 SUCCEEDED + stitchAttempts < MAX 的 FinalVideo（稳定分页，防饿死）；
 *     刚失败过的还没等够时间就先跳过（stitchRetryDue）
 *   - accept 返回 false 的候选跳过（进程内合成器按剩余预算挑「放得下」的任务）
 *   - prepare 在 CAS 之前计算载荷：载荷算不出来就不认领，不会留下认领了却没法合成的行
 *   - CAS PENDING → STITCHING + attemptToken + startedAt（防多个 worker 抢同一条）
 */
export async function claimNextReadyFinalVideo<T>(options: {
  prepare: (candidate: StitchCandidateRow) => T;
  accept?: (candidate: StitchCandidateRow) => boolean;
}): Promise<{ finalVideoId: string; attemptToken: string; prepared: T } | null> {
  let cursor: string | undefined;
  while (true) {
    const candidates = (await db.finalVideo.findMany({
      where: {
        status: FinalVideoStatus.PENDING,
        stitchAttempts: { lt: MAX_STITCH_ATTEMPTS },
        /// Exclude rows with a known non-ready segment at the database layer.
        /// A relation-count equality check is still required below for rows
        /// whose expected segment has not been created yet.
        segments: {
          every: {
            status: VideoJobStatus.SUCCEEDED,
            outputVideoUrl: { not: null },
          },
        },
      },
      take: STITCH_CANDIDATE_PAGE_SIZE,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        /// P04-C：带上 directorPlan，外部 runner 的载荷（stitchTaskPayload）才有各段台词 voiceoverChunks；
        /// 否则 runner 按段时长均分字幕——首次合成与只重拼（P05-B）都一样。进程内合成器自己从库里读。
        brief: { select: { aspectRatio: true, directorPlan: true } },
        segments: { orderBy: { segmentIndex: "asc" } },
      },
    })) as unknown as StitchCandidateRow[];

    for (const fv of candidates) {
      if (!isStitchCandidateReady(fv) || !stitchRetryDue(fv, new Date())) continue;
      if (options.accept && !options.accept(fv)) continue;
      /// 注意：不再跳过单段任务（历史 bug：带 unified assemblyPlan 的单段 brief 在
      /// 生产环境被 stitchFinalVideo 打上「awaiting external stitcher」占位 —— 该判定
      /// 先于单段捷径 —— 而这里又跳过 segmentCount<=1，导致没有任何 worker 认领，
      /// 任务永久卡在「正在合成 85%」）。单段走合成器会被归一化并转存持久存储，
      /// 顺带避免把 24h 过期的 Seedance 签名 URL 直接当成片 URL。
      const prepared = options.prepare(fv);

      /// CAS：从 PENDING → STITCHING；若已被别的 worker 抢走则继续找下一条
      const attemptToken = randomUUID();
      const claim = await db.finalVideo.updateMany({
        where: { id: fv.id, status: FinalVideoStatus.PENDING },
        data: {
          status: FinalVideoStatus.STITCHING,
          stitchAttemptToken: attemptToken,
          startedAt: new Date(),
          ffmpegError: null,
        },
      });
      if (claim.count === 0) continue;

      return { finalVideoId: fv.id, attemptToken, prepared };
    }

    if (candidates.length < STITCH_CANDIDATE_PAGE_SIZE) break;
    const nextCursor = candidates.at(-1)?.id;
    if (!nextCursor || nextCursor === cursor) break;
    cursor = nextCursor;
  }
  return null;
}

/**
 * 外部 runner（GH Action）拉取一个就绪任务（返回段 URL 列表 + aspectRatio + 后期快照）。
 * 返回 null 表示当前没有可拼任务，runner 可以直接退出。
 */
export async function claimStitchTask(): Promise<ClaimedStitchTask | null> {
  const claimed = await claimNextReadyFinalVideo({
    prepare: (fv) => stitchTaskPayload(fv),
  });
  if (!claimed) return null;
  return {
    finalVideoId: claimed.finalVideoId,
    attemptToken: claimed.attemptToken,
    ...claimed.prepared,
  };
}

/**
 * 成片最终没合成 → 叫醒运维（按成片一天一条）。自动重试的途中不发。任何失败只记日志，不影响状态写入。
 */
export async function alertStitchFailed(finalVideoId: string, failure: string): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "stitch_failed",
      dedupeKey: `stitch-failed:${finalVideoId}`,
      window: "day",
      title: "成片合成失败",
      lines: [
        `成片 ${finalVideoId}`,
        `原因：${failure}`,
        isClipUnusable(failure)
          ? "拍好的片段本身不能用，再合成也不会成；额度自动退回，商家可以用同样的素材再做一条"
          : "各段素材都在，额度自动退回；商家可以在成品库点重试（不重新生成）",
      ],
    });
  } catch (err) {
    console.warn(`[stitch] 合成失败告警未发出（已忽略）:`, (err as Error).message);
  }
}

/// 15 秒的片子正常交回来是 15.0 秒上下；短过这么多就是少拍了一截
const CLIP_SHORTFALL_SEC = 1;

/**
 * 视频模型交回来的片子比订的短 → 告诉团队（按成片一天一条）。成片照交：有总比没有好，要不要重拍由人定。
 * 订的是多长看 VideoJob.segmentDurationSec；任何失败只记日志。
 */
async function alertShortClips(
  finalVideoId: string,
  clips: ReadonlyArray<{ orderedSec: number | null | undefined; deliveredSec: number | null }>,
): Promise<void> {
  const short = clips.filter(
    ({ orderedSec, deliveredSec }) => orderedSec && deliveredSec && deliveredSec < orderedSec - CLIP_SHORTFALL_SEC,
  );
  if (short.length === 0) return;
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "clip_too_short",
      dedupeKey: `clip-too-short:${finalVideoId}`,
      window: "day",
      title: "视频模型交回来的片子比订的短",
      lines: [
        `成片 ${finalVideoId}`,
        ...short.map(({ orderedSec, deliveredSec }) => `订的 ${orderedSec} 秒，交回来 ${deliveredSec?.toFixed(1)} 秒`),
        "成片已经照常交给商家。最后几句台词可能没说完，请看一眼；要重拍，商家可以在成片页点「重拍整条」，不占条数",
      ],
    });
  } catch (err) {
    console.warn(`[stitch] 片子偏短的告警未发出（已忽略）:`, (err as Error).message);
  }
}

/**
 * 唯一的成功写入点（外部 runner 回调与进程内 / 本地合成共用）：
 *   - 成功：写 stitchedVideoUrl + thumbnailUrl + subtitleFileUrl + status=READY
 *           → brief QA_PENDING + finalVideoUrl / finalThumbnailUrl（markBriefReady）
 *   - 失败：写 ffmpegError + status=FAILED（stitchAttempts++），再把这一单收尾（settleFailedStitch）
 *   - 两者都对 STITCHING + attemptToken 做 CAS：取消 / 清扫收回 / 重新认领之后的旧回调一律 409。
 */
export async function finishStitchTask(args: {
  finalVideoId: string;
  attemptToken?: string;
  stitchedVideoUrl?: string | null;
  thumbnailUrl?: string | null;
  subtitleFileUrl?: string | null;
  error?: string | null;
}): Promise<StitchResult> {
  const {
    finalVideoId,
    attemptToken,
    stitchedVideoUrl,
    thumbnailUrl,
    subtitleFileUrl,
    error,
  } = args;
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    include: { brief: { select: { id: true } } },
  });
  if (!fv) {
    return {
      finalVideoId,
      ok: false,
      status: FinalVideoStatus.FAILED,
      error: "FinalVideo 不存在",
    };
  }

  /// attempt token 是这一次 STITCHING 的所有权凭证。
  /// 先快速拒绝明显 stale 回调；最终写入仍会再做一次 CAS，
  /// 防止这期间 sweep/reclaim 导致的 TOCTOU 竞态。
  const expectedAttemptToken = attemptToken ?? null;
  if (
    fv.status !== FinalVideoStatus.STITCHING ||
    fv.stitchAttemptToken !== expectedAttemptToken
  ) {
    return staleStitchAttempt(finalVideoId, fv.status);
  }

  if (error || !stitchedVideoUrl) {
    const failure = error ?? "external stitcher returned no URL";
    /// P05-B：只重拼失败不落 FAILED——回滚到旧成片（READY + 旧 URL），brief 不动。
    if (fv.previousStitchedVideoUrl) {
      const rolled = await rollbackRestitch(finalVideoId, failure, {
        status: [FinalVideoStatus.STITCHING],
        attemptToken: expectedAttemptToken,
      });
      if (!rolled.rolledBack) {
        return staleStitchAttempt(finalVideoId, fv.status);
      }
      return {
        finalVideoId,
        ok: false,
        status: FinalVideoStatus.READY,
        stitchedVideoUrl: rolled.stitchedVideoUrl,
        error: failure,
        rolledBack: true,
      };
    }
    const finished = await db.finalVideo.updateMany({
      where: {
        id: fv.id,
        status: FinalVideoStatus.STITCHING,
        stitchAttemptToken: expectedAttemptToken,
      },
      data: {
        status: FinalVideoStatus.FAILED,
        ffmpegError: failure,
        finishedAt: new Date(),
        stitchAttempts: { increment: 1 },
        stitchAttemptToken: null,
      },
    });
    if (finished.count === 0) {
      return staleStitchAttempt(finalVideoId, fv.status);
    }
    if (fv.brief) await settleFailedStitch(fv.brief.id);
    await alertStitchFailed(finalVideoId, failure);
    return {
      finalVideoId,
      ok: false,
      status: FinalVideoStatus.FAILED,
      error: failure,
    };
  }

  const finished = await db.finalVideo.updateMany({
    where: {
      id: fv.id,
      status: FinalVideoStatus.STITCHING,
      stitchAttemptToken: expectedAttemptToken,
    },
    data: {
      status: FinalVideoStatus.READY,
      stitchedVideoUrl,
      thumbnailUrl: thumbnailUrl ?? fv.thumbnailUrl,
      subtitleFileUrl: subtitleFileUrl ?? null,
      finishedAt: new Date(),
      stitchAttempts: { increment: 1 },
      ffmpegError: null,
      stitchAttemptToken: null,
      /// 只重拼成功：新片已就位，两份回滚依据都不再需要
      previousStitchedVideoUrl: null,
      previousPostProduction: Prisma.DbNull,
    },
  });
  if (finished.count === 0) {
    return staleStitchAttempt(finalVideoId, fv.status);
  }
  if (fv.brief) await markBriefReady(fv.brief.id);
  return {
    finalVideoId,
    ok: true,
    status: FinalVideoStatus.READY,
    stitchedVideoUrl,
    subtitleFileUrl: subtitleFileUrl ?? null,
  };
}

/**
 * 第一次交付的成片最后没合成：把这一单记成失败，并马上退回额度（只退一次，由 quotaRefundedAt 把关）。
 * 以前只有成片行记了失败，这一单停在「出片中」，额度永远不退。只重拼不走这里：旧片一直都在。
 * 写不进去只记日志，下一分钟由 settleUnfinishedStitches 补上。
 */
async function settleFailedStitch(briefId: string): Promise<void> {
  try {
    await db.videoBrief.updateMany({
      where: {
        id: briefId,
        finalVideoUrl: null,
        status: { in: [...PRE_DELIVERY_RENDER_STATUSES], not: VideoBriefStatus.RENDER_FAILED },
        /// 商家刚好这时点了重试，又在合成了：不能再记成失败、把钱退掉
        finalVideo: { is: { status: FinalVideoStatus.FAILED } },
      },
      data: { status: VideoBriefStatus.RENDER_FAILED, errorMessage: BRIEF_STITCH_FAILED_MESSAGE },
    });
    await refundFailedBrief(briefId);
  } catch (error) {
    console.warn("[stitch] failed film not settled yet; the next minute tries again", {
      briefId,
      error: error instanceof Error ? error.name : "error",
    });
  }
}

/// 往回看一个月（额度按月算，更早的退了也用不上）：上线之前没合成好、额度一直没退的老片也要收
const SETTLE_LOOKBACK_MS = 31 * 24 * 60 * 60_000;
const SETTLE_MAX_PER_RUN = 20;

/**
 * 补齐没写全的收尾，每分钟一遍，重复执行结果一样：
 *   - 成片已经判失败，额度却没退：写到一半数据库断了；或者商家刚点过重试，要等几分钟才能再退；
 *   - 成片已经做好，这一单却没拿到成片地址。
 */
export async function settleUnfinishedStitches(now = new Date()): Promise<void> {
  const finishedAt = { gte: new Date(now.getTime() - SETTLE_LOOKBACK_MS) };
  const status = { in: [...PRE_DELIVERY_RENDER_STATUSES] };
  const [failed, ready] = await Promise.all([
    db.videoBrief.findMany({
      where: {
        status,
        finalVideoUrl: null,
        brandedVideoUrl: null,
        quotaRefundedAt: null,
        finalVideo: {
          is: {
            status: FinalVideoStatus.FAILED,
            finishedAt,
            previousStitchedVideoUrl: null,
            segments: { some: {}, every: { status: VideoJobStatus.SUCCEEDED } },
          },
        },
      },
      select: { id: true },
      take: SETTLE_MAX_PER_RUN,
    }),
    db.videoBrief.findMany({
      where: {
        status,
        finalVideoUrl: null,
        finalVideo: { is: { status: FinalVideoStatus.READY, finishedAt, stitchedVideoUrl: { not: null } } },
      },
      select: { id: true },
      take: SETTLE_MAX_PER_RUN,
    }),
  ]);
  for (const brief of failed) await settleFailedStitch(brief.id);
  for (const brief of ready) await markBriefReady(brief.id);
}

/**
 * 合成到一半函数没了（内存不够、被平台杀掉）：行停在「合成中」，再没有人会来写它。放回队列再来，
 * 第三次就和别的失败一样收尾：退额度、叫醒运维。等清扫要 30 分钟一次，它放弃时也没人知道。
 * startedBefore 要早过一个函数的寿命；外部 runner 可能真的还在跑，不能用。
 */
export async function requeueLostStitches(startedBefore: Date): Promise<void> {
  const lost = await db.finalVideo.findMany({
    where: {
      status: FinalVideoStatus.STITCHING,
      startedAt: { lt: startedBefore },
      stitchAttemptToken: { not: null },
    },
    select: { id: true, stitchAttemptToken: true },
    take: SETTLE_MAX_PER_RUN,
  });
  for (const { id, stitchAttemptToken } of lost) {
    if (!stitchAttemptToken) continue;
    const { outcome } = await requeueStitchAttempt({
      finalVideoId: id,
      attemptToken: stitchAttemptToken,
      reason: "composing function died halfway (memory limit or restart)",
    });
    console.warn("[stitch] composing function died halfway", { finalVideoId: id, outcome });
  }
}

function staleStitchAttempt(
  finalVideoId: string,
  status: FinalVideoStatus,
): StitchResult {
  return {
    finalVideoId,
    ok: false,
    status,
    conflict: true,
    error: STALE_STITCH_ATTEMPT_CODE,
  };
}

/** 任务在合成途中被取消 / 被清扫器收回 / 被重新认领：立刻停手，不写任何东西。 */
export class StitchAttemptLostError extends Error {
  readonly code = STITCH_ATTEMPT_LOST_CODE;
  constructor(readonly finalVideoId: string) {
    super(`${STITCH_ATTEMPT_LOST_CODE}: ${finalVideoId} is no longer owned by this attempt`);
    this.name = "StitchAttemptLostError";
  }
}

/**
 * 合成途中的所有权检查点（每个重步骤之前调用）：行已不是 STITCHING + 本 token
 * （客户取消 → FAILED、清扫超时 → PENDING、重试重新认领）就中止。铁律 #7：每轮任务可取消。
 */
export function stitchOwnershipCheckpoint(
  finalVideoId: string,
  attemptToken: string,
): () => Promise<void> {
  return async () => {
    const owned = await db.finalVideo.count({
      where: {
        id: finalVideoId,
        status: FinalVideoStatus.STITCHING,
        stitchAttemptToken: attemptToken,
      },
    });
    if (owned === 0) throw new StitchAttemptLostError(finalVideoId);
  };
}

/**
 * 一时没成（断线、存储、时间不够）：把本次认领放回 PENDING（stitchAttempts+1，与清扫器同语义），
 * 隔一会儿再来（stitchRetryDue）；达上限转 FAILED（经 finishStitchTask，与其它失败同一写入点）。
 * 换字幕、重做一段时片段本身拿不到了就不再等：旧片还在，马上换回去，商家也马上知道。
 */
export async function requeueStitchAttempt(args: {
  finalVideoId: string;
  attemptToken: string;
  reason: string;
  now?: Date;
}): Promise<{ outcome: "requeued" | "failed" | "stale" }> {
  const now = args.now ?? new Date();
  const fv = await db.finalVideo.findUnique({
    where: { id: args.finalVideoId },
    select: {
      status: true,
      stitchAttemptToken: true,
      stitchAttempts: true,
      previousStitchedVideoUrl: true,
    },
  });
  if (
    !fv ||
    fv.status !== FinalVideoStatus.STITCHING ||
    fv.stitchAttemptToken !== args.attemptToken
  ) {
    return { outcome: "stale" };
  }
  const attempts = fv.stitchAttempts + 1;
  const pointless = Boolean(fv.previousStitchedVideoUrl) && isClipUnusable(args.reason);
  if (attempts < MAX_STITCH_ATTEMPTS && !pointless) {
    const updated = await db.finalVideo.updateMany({
      where: {
        id: args.finalVideoId,
        status: FinalVideoStatus.STITCHING,
        stitchAttemptToken: args.attemptToken,
      },
      data: {
        status: FinalVideoStatus.PENDING,
        stitchAttempts: attempts,
        stitchAttemptToken: null,
        /// PENDING 上的 startedAt = 重新排队时刻（排队超时从这里起算）
        startedAt: now,
        ffmpegError: `inprocess: ${args.reason}, requeued (attempt ${attempts}/${MAX_STITCH_ATTEMPTS})`,
      },
    });
    return { outcome: updated.count > 0 ? "requeued" : "stale" };
  }
  const result = await finishStitchTask({
    finalVideoId: args.finalVideoId,
    attemptToken: args.attemptToken,
    error: `${args.reason}; gave up after ${attempts} attempts`,
  });
  return { outcome: result.conflict ? "stale" : "failed" };
}

export type StitchAttemptOutcome = {
  kind: "succeeded" | "failed" | "requeued" | "lost";
  result: StitchResult;
};

/// 合成器点了名的错，除了这两种（文件没收全、尾卡没画出来）都是片段或设置本身的问题，再来也一样
const RETRYABLE_COMPOSITION_CODES: ReadonlySet<string> = new Set(["CLIP_UNREADABLE", "ASSEMBLY_RESOLVE_FAILED"]);

/** 失败落库的说明：稳定机器码优先，不带任何 URL / 签名参数。 */
export function stitchFailureMessage(err: unknown): string {
  if (err instanceof StitchCompositionError) return err.message.slice(0, 500);
  const message = err instanceof Error ? err.message : String(err);
  return message
    .replace(/https?:\/\/\S+/g, "<url>")
    .slice(0, 500);
}

/**
 * 进程内 / 本地：对已认领的任务跑应用内合成器，结果只经 finishStitchTask 写回。
 *   - 合成成功 → finishStitchTask（READY → brief QA_PENDING）
 *   - 片段或设置本身的问题 → finishStitchTask({ error })（FAILED，再来也一样）
 *   - 其它（断线、存储、数据库抖动、时间不够）→ requeueStitchAttempt（放回 PENDING，过一会儿从头再来）：
 *     片子的生成费已经付了，断一秒线不该让商家看到「失败」
 *   - 任务被取消 / 收回 → 不写任何东西（素材已在 Blob，不删）
 */
export async function runClaimedStitchAttempt(args: {
  finalVideoId: string;
  attemptToken: string;
  budget?: MediaBudget;
  compose?: (input: {
    finalVideoId: string;
    budget?: MediaBudget;
    checkpoint?: () => Promise<void>;
  }) => Promise<{
    stitchedVideoUrl: string;
    thumbnailUrl: string | null;
    subtitleFileUrl: string | null;
  }>;
  checkpoint?: () => Promise<void>;
  finish?: typeof finishStitchTask;
  requeue?: typeof requeueStitchAttempt;
}): Promise<StitchAttemptOutcome> {
  const { finalVideoId, attemptToken } = args;
  const finish = args.finish ?? finishStitchTask;
  const requeue = args.requeue ?? requeueStitchAttempt;
  const checkpoint =
    args.checkpoint ?? stitchOwnershipCheckpoint(finalVideoId, attemptToken);
  const compose =
    args.compose ??
    (async (input) => {
      /// 动态 import 断开 stitch-composer ↔ stitch-service 的模块环
      const { composeFinalVideoForStitch } = await import(
        "@/lib/services/stitch-composer"
      );
      return composeFinalVideoForStitch(input);
    });

  /// 下面每一笔写库都多试几次：写不进去，行就停在 STITCHING，要等 30 分钟清扫才有人管
  const tryAgainLater = async (reason: string, error = reason): Promise<StitchAttemptOutcome> => {
    const { outcome } = await retryWrite("stitch requeue", () =>
      requeue({ finalVideoId, attemptToken, reason }),
    );
    if (outcome === "stale") {
      return { kind: "lost", result: { ...staleStitchAttempt(finalVideoId, FinalVideoStatus.STITCHING), error } };
    }
    const status = outcome === "requeued" ? FinalVideoStatus.PENDING : FinalVideoStatus.FAILED;
    return { kind: outcome, result: { finalVideoId, ok: false, status, error } };
  };

  let output: Awaited<ReturnType<typeof compose>>;
  try {
    output = await compose({ finalVideoId, budget: args.budget, checkpoint });
  } catch (err) {
    if (err instanceof StitchAttemptLostError) {
      return { kind: "lost", result: staleStitchAttempt(finalVideoId, FinalVideoStatus.STITCHING) };
    }
    if (err instanceof StitchBudgetExceededError) {
      return tryAgainLater(`${err.code} at ${err.step}`, err.code);
    }
    const message = stitchFailureMessage(err);
    console.error("[stitch] composition failed", { finalVideoId, error: message });
    if (!(err instanceof StitchCompositionError) || RETRYABLE_COMPOSITION_CODES.has(err.code)) {
      return tryAgainLater(message);
    }
    const result = await retryWrite("stitch failure", () =>
      finish({ finalVideoId, attemptToken, error: message }),
    );
    return { kind: result.conflict ? "lost" : "failed", result };
  }

  try {
    /// 成片已经在存储里，只差记一笔。多写几次没关系：上一次其实写进去了，这里会读到「不归这次管」，
    /// 剩下的由 settleUnfinishedStitches 补
    const result = await retryWrite("stitch completion", () =>
      finish({
        finalVideoId,
        attemptToken,
        stitchedVideoUrl: output.stitchedVideoUrl,
        thumbnailUrl: output.thumbnailUrl,
        subtitleFileUrl: output.subtitleFileUrl,
      }),
    );
    if (result.conflict) return { kind: "lost", result };
    return { kind: result.ok ? "succeeded" : "failed", result };
  } catch (err) {
    const message = `completion_failed: ${stitchFailureMessage(err)}`.slice(0, 500);
    console.error("[stitch] completion failed", { finalVideoId, error: message });
    return tryAgainLater(message);
  }
}

/**
 * 重置 FinalVideo 拼接状态以便再次尝试（不重新提交 Seedance）。
 * 用户在「合成失败」UI 上点重试时调用。片段本身不能用的拒绝：再合成多少次都一样。
 * charge = 补扣已经退回的额度，和 retryFailedVideoJob 一样：动手之前扣一次，不够就不开始；排上队之后再看一眼。
 */
export async function retryStitch(finalVideoId: string, options: { charge?: () => Promise<unknown> } = {}) {
  const fv = await db.finalVideo.findUnique({ where: { id: finalVideoId } });
  if (!fv) throw new RestitchRejectedError("RESOURCE_NOT_FOUND", "没有找到这条成片。");
  /// 连点两下，第二下到的时候已经在做了：让他刷新看进度，不是出错
  if (fv.status !== FinalVideoStatus.FAILED) {
    throw new RestitchRejectedError("INVALID_STATE", "这条片已经在重新合成了，请刷新看最新进度。");
  }
  if (isClipUnusable(fv.ffmpegError)) {
    throw new RestitchRejectedError(
      "INVALID_STATE",
      "这条视频拍好的片段不能用，再合成也不会成。请用同样的素材再做一条。",
    );
  }
  await options.charge?.();
  const reset = await db.finalVideo.updateMany({
    where: {
      id: finalVideoId,
      status: FinalVideoStatus.FAILED,
      stitchAttemptToken: fv.stitchAttemptToken,
    },
    data: {
      status: FinalVideoStatus.PENDING,
      ffmpegError: null,
      stitchAttemptToken: null,
      /// 用户主动重试 → 重置尝试预算，否则 attempts>=MAX 的任务重试后
      /// 永远不会被 runner 领取（claim 过滤 attempts < MAX），又回到死区
      stitchAttempts: 0,
      /// PENDING 上的 startedAt = 重新排队时刻：排队超时从这里起算，不然段早已完成、
      /// 重试后下一轮清扫就判「排队超时」（1025 真机验收）
      startedAt: new Date(),
      finishedAt: null,
      subtitleFileUrl: null,
    },
  });
  if (reset.count !== 1) {
    throw new RestitchRejectedError("INVALID_STATE", "这条片已经在重新合成了，请刷新看最新进度。");
  }
  await chargeReturnedCredit(options.charge, finalVideoId, { finalVideoId });
  return stitchFinalVideo(finalVideoId);
}

/**
 * P05-B 只重拼：READY 成片换字幕样式 / 配乐，零生成计费（段都在，只跑合成器）。
 *
 *   - 只放行 captions / bgm（parseRestitchPatch；带口播一律 INVALID_STATE）；
 *   - brief 必须在可改成片的状态（canRestitchBriefStatus：交付前渲染态或已交付态，
 *     归档 / 弃用一律拒绝）；
 *   - 段原片若是会过期的临时签名地址（isEphemeralSignedUrl）直接拒绝——下载时多半已 403；
 *   - 用 decideStitchPath 判一次：会直接复用首段 URL 的行（reuse_single_segment /
 *     reuse_first_segment_demo）没有经过合成器，换了设置也不会体现 → 直接拒绝；
 *   - CAS READY → PENDING，同时写 previousStitchedVideoUrl = 当前成片、previousPostProduction = 当前快照
 *     （两份回滚依据）、stitchAttempts: 0、startedAt: now（排队超时从这里起算）与合并后的 postProduction；
 *   - 然后走 stitchFinalVideo：inprocess 留 PENDING 等 stitch-dispatch 认领，local 内联合成。
 *
 * 分两段：prepareRestitch 只读（解析 + 校验 + 算合并快照），commitRestitch 才写——路由把限流放在两者之间，
 * 不合法的补丁与明显不能重拼的状态不消耗限频名额（#16 审查 item 10）。
 * 旧成片 URL 在重拼期间仍留在 stitchedVideoUrl：成品库照常能看能下载；
 * 成功由 finishStitchTask 覆盖并清掉两个 previous 字段，失败走 rollbackRestitch。
 */
export interface PreparedRestitch {
  finalVideoId: string;
  briefId: string | null;
  /// CAS 期望值：READY 行的当前成片与（应为 null 的）attempt token
  expect: { stitchedVideoUrl: string; stitchAttemptToken: string | null };
  previousPostProduction: PostProductionPlan;
  merged: PostProductionPlan;
}

export async function prepareRestitch(
  finalVideoId: string,
  patchInput: unknown,
): Promise<PreparedRestitch> {
  const patch = parseRestitchPatch(patchInput);
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    include: {
      brief: { select: { id: true, status: true } },
      segments: { orderBy: { segmentIndex: "asc" } },
    },
  });
  if (!fv) {
    throw new RestitchRejectedError("RESOURCE_NOT_FOUND", "成片不存在。");
  }
  if (fv.status !== FinalVideoStatus.READY || !fv.stitchedVideoUrl) {
    throw new RestitchRejectedError(
      "INVALID_STATE",
      fv.previousStitchedVideoUrl
        ? "这条成片正在按新设置重拼，完成后再改。"
        : "只有已完成的成片可以更换字幕样式 / 配乐；正在合成或失败的请先等它完成或重试。",
    );
  }
  if (fv.brief && !canRestitchBriefStatus(fv.brief.status)) {
    throw new RestitchRejectedError("INVALID_STATE", "这条视频已归档或弃用，不能再更改成片。");
  }
  /// 实拍图库线路已删：段是「图库原片 + 配音」，没有代码能把它们再合成一遍。在限频与 CAS 之前拒绝，旧成片原样不动。
  if (extractBrollClaimSegments(fv.segments) !== null) {
    throw new RestitchRejectedError("INVALID_STATE", BROLL_ROUTE_RETIRED_MESSAGE);
  }
  if (!isStitchCandidateReady(fv)) {
    throw new RestitchRejectedError("INVALID_STATE", "分段素材不完整，不能只重拼。");
  }
  if (fv.segments.some((segment) => segment.outputVideoUrl && isEphemeralSignedUrl(segment.outputVideoUrl))) {
    throw new RestitchRejectedError(
      "INVALID_STATE",
      "分段原片是会过期的临时地址，可能已失效，不能只重拼；请重新生成。",
    );
  }
  let base: PostProductionPlan | null;
  try {
    base = parsePersistedPostProduction(fv.postProduction);
  } catch (err) {
    throw new RestitchRejectedError("INVALID_STATE", (err as Error).message);
  }
  if (!base) {
    throw new RestitchRejectedError(
      "INVALID_STATE",
      "这条成片没有后期设置快照（旧流程产物），不能只重拼；请重新生成。",
    );
  }

  const mode = stitchRuntimeMode();
  const isBroll = extractBrollClaimSegments(fv.segments) !== null;
  const isUnified = !isBroll && (await briefHasUnifiedAssembly(fv.brief?.id));
  const decision = decideStitchPath({
    mode,
    isBroll,
    isUnified,
    segmentCount: fv.segmentCount,
    firstSegmentUrl: fv.segments[0]?.outputVideoUrl ?? null,
    demo: process.env.ENABLE_VIDEO_STITCHING === "false",
  });
  if (decision === "reuse_single_segment" || decision === "reuse_first_segment_demo") {
    throw new RestitchRejectedError(
      "INVALID_STATE",
      "这条成片直接复用了单段原片，没有经过合成器，更换字幕 / 配乐不会生效。",
    );
  }

  const merged = mergeRestitchPatch(base, patch);
  if (restitchPatchIsNoop(base, merged)) {
    throw new RestitchRejectedError(
      "VALIDATION_FAILED",
      "字幕与配乐设置和当前成片一致，没有需要重拼的改动。",
    );
  }
  return {
    finalVideoId,
    briefId: fv.brief?.id ?? null,
    expect: { stitchedVideoUrl: fv.stitchedVideoUrl, stitchAttemptToken: fv.stitchAttemptToken },
    previousPostProduction: base,
    merged,
  };
}

export async function commitRestitch(
  prepared: PreparedRestitch,
  options: { now?: Date } = {},
): Promise<StitchResult> {
  const now = options.now ?? new Date();
  const reset = await db.finalVideo.updateMany({
    where: {
      id: prepared.finalVideoId,
      status: FinalVideoStatus.READY,
      stitchedVideoUrl: prepared.expect.stitchedVideoUrl,
      stitchAttemptToken: prepared.expect.stitchAttemptToken,
    },
    data: {
      status: FinalVideoStatus.PENDING,
      /// 两份回滚依据：失败 / 超时 / 取消都回到这一版成片 + 这一版设置
      previousStitchedVideoUrl: prepared.expect.stitchedVideoUrl,
      previousPostProduction: prepared.previousPostProduction as unknown as Prisma.InputJsonValue,
      postProduction: prepared.merged as unknown as Prisma.InputJsonValue,
      /// 照抄 retryStitch：重置尝试预算，否则 claim 的 attempts < MAX 过滤会跳过它
      stitchAttempts: 0,
      stitchAttemptToken: null,
      /// PENDING 上的 startedAt = 重新排队时刻（排队超时从这里起算）
      startedAt: now,
      finishedAt: null,
      ffmpegError: null,
    },
  });
  if (reset.count !== 1) {
    throw new RestitchRejectedError("INVALID_STATE", "成片状态已变化，请刷新后重试。");
  }
  return stitchFinalVideo(prepared.finalVideoId);
}

export async function restitchReadyFinalVideo(
  finalVideoId: string,
  patchInput: unknown,
  options: { now?: Date; beforeCommit?: (prepared: PreparedRestitch) => Promise<void> } = {},
): Promise<StitchResult> {
  const prepared = await prepareRestitch(finalVideoId, patchInput);
  await options.beforeCommit?.(prepared);
  return commitRestitch(prepared, { now: options.now });
}

/**
 * P05-C 成功段重做的成片侧预检（只读，在扣费之前跑）：新段生成成功后要走只重拼路径换上，
 * 所以只重拼会拒绝的状态这里也拒绝——READY、没有重拼在途、brief 可改成片、段齐、
 * 其余段原片不是会过期的临时签名地址（被重做的那一段除外，它会被换掉）、不是 b-roll、
 * 不会落进 reuse_single_segment / reuse_first_segment_demo（那两条不经过合成器，也不清回滚依据）。
 */
export async function prepareSegmentRedoStitch(
  finalVideoId: string,
  segmentIndex: number,
): Promise<{
  finalVideoId: string;
  replacedJob: { id: string; segmentDurationSec: number | null };
}> {
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    include: {
      brief: { select: { id: true, status: true } },
      segments: { orderBy: { segmentIndex: "asc" } },
    },
  });
  if (!fv) throw new SegmentRedoRejectedError("RESOURCE_NOT_FOUND", "成片不存在。");
  if (fv.status !== FinalVideoStatus.READY || !fv.stitchedVideoUrl || fv.previousStitchedVideoUrl) {
    throw new SegmentRedoRejectedError(
      "INVALID_STATE",
      fv.previousStitchedVideoUrl
        ? "这条成片正在按新设置重拼，完成后再重做片段。"
        : "只有已完成的成片可以重做某一段；正在合成或失败的请先等它完成或重试。",
    );
  }
  if (fv.brief && !canRestitchBriefStatus(fv.brief.status)) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "这条视频已归档或弃用，不能再更改成片。");
  }
  if (!isStitchCandidateReady(fv)) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "分段素材不完整，不能单独重做某一段。");
  }
  if (extractBrollClaimSegments(fv.segments) !== null) {
    throw new SegmentRedoRejectedError("INVALID_STATE", "实拍图库成片的段不是 AI 生成的，不能单独重做。");
  }
  const replaced = fv.segments.find((segment) => segment.segmentIndex === segmentIndex);
  if (!replaced) {
    throw new SegmentRedoRejectedError("RESOURCE_NOT_FOUND", `这条成片没有第 ${segmentIndex + 1} 段。`);
  }
  if (
    fv.segments.some(
      (segment) =>
        segment.id !== replaced.id &&
        segment.outputVideoUrl &&
        isEphemeralSignedUrl(segment.outputVideoUrl),
    )
  ) {
    throw new SegmentRedoRejectedError(
      "INVALID_STATE",
      "其余分段原片是会过期的临时地址，可能已失效，换上新段后没法重新合成；请整条重新生成。",
    );
  }
  try {
    parsePersistedPostProduction(fv.postProduction);
  } catch (err) {
    throw new SegmentRedoRejectedError("INVALID_STATE", (err as Error).message);
  }
  const isUnified = await briefHasUnifiedAssembly(fv.brief?.id);
  const decision = decideStitchPath({
    mode: stitchRuntimeMode(),
    isBroll: false,
    isUnified,
    segmentCount: fv.segmentCount,
    /// 换段后首段 URL 会变成新段的：按「新段是持久地址、会被单段复用」从严判
    firstSegmentUrl: "https://segment-redo.invalid/persistent.mp4",
    demo: process.env.ENABLE_VIDEO_STITCHING === "false",
  });
  if (decision === "reuse_single_segment" || decision === "reuse_first_segment_demo") {
    throw new SegmentRedoRejectedError(
      "INVALID_STATE",
      "这条成片直接复用了单段原片、没有经过合成器，不能单独重做；可以整条重新生成。",
    );
  }
  return {
    finalVideoId,
    replacedJob: {
      id: replaced.id,
      segmentDurationSec: replaced.segmentDurationSec,
    },
  };
}

export type SegmentRedoAdoption =
  | { adopted: true; result: StitchResult }
  | {
      adopted: false;
      reason: "not_candidate" | "replaced_row_detached" | "final_video_busy" | "conflict";
    };

class SegmentRedoAdoptionConflict extends Error {}

/**
 * P05-C 重做候选行成功 → 换挂 + 只重拼（同一个事务里三步 CAS，任何一步落空整体回滚）：
 *   ① 旧行：仍挂在这条成片上、没被替换 → finalVideoId = null + supersededAt = now（素材保留）；
 *   ② 候选行：仍是 SUCCEEDED 且没挂 → finalVideoId = 成片；
 *   ③ FinalVideo：READY 且没有只重拼在途 → PENDING，写 previousStitchedVideoUrl = 当前成片、
 *      previousPostProduction = 当前快照（后期设置不变）、stitchAttempts 0、startedAt now——
 *      与 commitRestitch 同一套回滚依据，于是合成失败 / 清扫超时 / 取消都走 rollbackRestitch 回到旧成片。
 * 成片当时不空闲（正在重拼 / 合成）就不换挂，留给下一轮（adoptPendingRedoCandidates）。
 * 旧行已经不在成片上（被别的重做换掉了）：这次候选落选，打 supersededAt 让它不再挡后续重做。
 */
export async function commitSegmentRedoRestitch(
  candidateJobId: string,
  options: { now?: Date } = {},
): Promise<SegmentRedoAdoption> {
  const now = options.now ?? new Date();
  const candidate = await db.videoJob.findUnique({
    where: { id: candidateJobId },
    select: {
      id: true,
      status: true,
      replacesJobId: true,
      finalVideoId: true,
      supersededAt: true,
      outputVideoUrl: true,
    },
  });
  if (
    !candidate?.replacesJobId ||
    !isSegmentRedoCandidate(candidate) ||
    candidate.status !== VideoJobStatus.SUCCEEDED ||
    !candidate.outputVideoUrl
  ) {
    return { adopted: false, reason: "not_candidate" };
  }
  const replaced = await db.videoJob.findUnique({
    where: { id: candidate.replacesJobId },
    select: { id: true, finalVideoId: true, supersededAt: true },
  });
  if (!replaced?.finalVideoId || replaced.supersededAt) {
    await db.videoJob.updateMany({
      where: { id: candidate.id, finalVideoId: null, supersededAt: null },
      data: { supersededAt: now },
    });
    console.warn("[segment-redo] replaced row no longer attached; candidate retired", {
      candidateJobId,
      replacesJobId: candidate.replacesJobId,
    });
    return { adopted: false, reason: "replaced_row_detached" };
  }
  const finalVideoId = replaced.finalVideoId;
  const fv = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    select: {
      status: true,
      stitchedVideoUrl: true,
      stitchAttemptToken: true,
      previousStitchedVideoUrl: true,
      postProduction: true,
    },
  });
  if (!fv || fv.status !== FinalVideoStatus.READY || !fv.stitchedVideoUrl || fv.previousStitchedVideoUrl) {
    return { adopted: false, reason: "final_video_busy" };
  }
  const currentUrl = fv.stitchedVideoUrl;

  try {
    await db.$transaction(async (tx) => {
      const detached = await tx.videoJob.updateMany({
        where: { id: replaced.id, finalVideoId, supersededAt: null },
        data: { finalVideoId: null, supersededAt: now },
      });
      if (detached.count !== 1) throw new SegmentRedoAdoptionConflict("replaced row moved");
      const attached = await tx.videoJob.updateMany({
        where: {
          id: candidate.id,
          status: VideoJobStatus.SUCCEEDED,
          finalVideoId: null,
          supersededAt: null,
        },
        data: { finalVideoId },
      });
      if (attached.count !== 1) throw new SegmentRedoAdoptionConflict("candidate moved");
      const reset = await tx.finalVideo.updateMany({
        where: {
          id: finalVideoId,
          status: FinalVideoStatus.READY,
          stitchedVideoUrl: currentUrl,
          stitchAttemptToken: fv.stitchAttemptToken,
          previousStitchedVideoUrl: null,
        },
        data: {
          status: FinalVideoStatus.PENDING,
          previousStitchedVideoUrl: currentUrl,
          previousPostProduction:
            fv.postProduction == null ? Prisma.DbNull : (fv.postProduction as Prisma.InputJsonValue),
          stitchAttempts: 0,
          stitchAttemptToken: null,
          startedAt: now,
          finishedAt: null,
          ffmpegError: null,
        },
      });
      if (reset.count !== 1) throw new SegmentRedoAdoptionConflict("final video moved");
    });
  } catch (err) {
    if (err instanceof SegmentRedoAdoptionConflict) {
      return { adopted: false, reason: "conflict" };
    }
    throw err;
  }
  console.info("[segment-redo] candidate adopted; restitching", {
    candidateJobId,
    replacesJobId: replaced.id,
    finalVideoId,
  });
  return { adopted: true, result: await stitchFinalVideo(finalVideoId) };
}

export interface RollbackRestitchOptions {
  /// 只在这些状态下回滚（CAS 条件之一）；缺省 = 任何状态
  status?: FinalVideoStatus[];
  /// 只在仍持有这个 attempt token 时回滚（finishStitchTask / 清扫 STITCHING 超时）；
  /// undefined = 不检查 token
  attemptToken?: string | null;
  now?: Date;
  /// 跟着退回来的那段重拍怎么记；缺省记成失败（合成没成）
  returnedTake?: Prisma.VideoJobUpdateManyMutationInput;
}

/**
 * P05-B 统一回滚出口：只重拼没成（合成失败 / 清扫超时 / 客户取消）→ 回到旧成片。
 *
 *   识别依据 previousStitchedVideoUrl != null；CAS 钉住这个 URL（Prisma 不能列对列赋值，
 *   先读再按读到的值做条件写）。同一个 CAS 里写回 status: READY、stitchedVideoUrl = 旧 URL、
 *   postProduction = previousPostProduction（旧快照，#16 blocker 1：否则回滚后快照是一套从没渲染成功的设置，
 *   配乐署名等读数会错）、清空两个 previous 字段、ffmpegError = reason；**不改 brief 状态**——
 *   客户视角成片一直都在，只是这次换设置没成。
 *
 *   这次重拼是为了换上重拍的一段：那一段同时退回去，原来的那段挂回成片。以前新的留在成片上，商家不知道，
 *   下一次改字幕就悄悄换成了他没看过的画面；它要是本身就坏了，之后怎么改字幕都不成。退回去之后它和别的
 *   「重拍没成」一样：这 1 段额度退回，页面给「再试一次」（画面没坏的接回来重新合成，不再付一次）。
 *
 *   四处调用：finishStitchTask 失败分支、sweepStuckStitching（STITCHING 超时达上限）、
 *   sweepAwaitingStitchTimeout（等合成超时）、cancelUnifiedOrderForUser（重拼中取消）。
 */
export async function rollbackRestitch(
  finalVideoId: string,
  reason: string,
  options: RollbackRestitchOptions = {},
): Promise<{ rolledBack: boolean; stitchedVideoUrl: string | null }> {
  const now = options.now ?? new Date();
  const row = await db.finalVideo.findUnique({
    where: { id: finalVideoId },
    select: { previousStitchedVideoUrl: true, previousPostProduction: true, postProduction: true },
  });
  const previous = row?.previousStitchedVideoUrl ?? null;
  if (!row || !previous) return { rolledBack: false, stitchedVideoUrl: null };
  const previousPostProduction = row.previousPostProduction ?? null;
  const ffmpegError = reason.replace(/https?:\/\/\S+/g, "<url>").slice(0, 500);

  const restoreFilm = async (client: Pick<Prisma.TransactionClient, "finalVideo">) => {
    const updated = await client.finalVideo.updateMany({
      where: {
        id: finalVideoId,
        previousStitchedVideoUrl: previous,
        ...(options.status ? { status: { in: options.status } } : {}),
        ...(options.attemptToken !== undefined ? { stitchAttemptToken: options.attemptToken } : {}),
      },
      data: {
        status: FinalVideoStatus.READY,
        stitchedVideoUrl: previous,
        previousStitchedVideoUrl: null,
        /// 旧快照写回（没存到就不动 postProduction——迁移前的在途行）
        ...(previousPostProduction != null
          ? { postProduction: previousPostProduction as Prisma.InputJsonValue }
          : {}),
        previousPostProduction: Prisma.DbNull,
        ffmpegError,
        stitchAttemptToken: null,
        finishedAt: now,
      },
    });
    return updated.count > 0;
  };

  /// 改设置的重拼，前后两份快照一定不一样（没变的在预检就拒了）；一样的只有换段
  const swap = isDeepStrictEqual(row.previousPostProduction, row.postProduction) ? await latestSegmentSwap(finalVideoId) : null;
  const rolledBack = swap
    ? await db.$transaction(async (tx) => {
        if (!(await restoreFilm(tx))) return false;
        const returned = await tx.videoJob.updateMany({
          where: { id: swap.takeId, finalVideoId, status: VideoJobStatus.SUCCEEDED },
          data: {
            ...(options.returnedTake ?? {
              status: VideoJobStatus.FAILED,
              errorMessage: takeNotComposedError(ffmpegError),
              userSafeError: "重拍的画面没能合成进成片，原来的成片不变。",
              finishedAt: now,
            }),
            finalVideoId: null,
          },
        });
        if (returned.count > 0) {
          await tx.videoJob.updateMany({
            where: { id: swap.replacedId, finalVideoId: null },
            data: { finalVideoId, supersededAt: null },
          });
        }
        return true;
      })
    : await restoreFilm(db);
  if (rolledBack) {
    console.warn("[stitch] restitch rolled back to previous video", { finalVideoId, reason, returnedTake: swap?.takeId });
  }
  if (rolledBack && swap) {
    await refundFailedSegmentRedo(swap.takeId, { now }).catch((error) => {
      console.warn(`[segment-redo] refund for ${swap.takeId} deferred to sweep:`, (error as Error).message);
    });
  }
  return { rolledBack, stitchedVideoUrl: previous };
}

/** 这条成片上最近换上来的那段重拍，和被它换下来的那一段。没重拍过是 null。 */
async function latestSegmentSwap(finalVideoId: string): Promise<{ takeId: string; replacedId: string } | null> {
  const takes = await db.videoJob.findMany({
    where: { finalVideoId, replacesJobId: { not: null }, status: VideoJobStatus.SUCCEEDED },
    select: { id: true, replacesJobId: true },
  });
  const replaced =
    takes.length > 0 &&
    (await db.videoJob.findFirst({
      where: { id: { in: takes.map((take) => take.replacesJobId as string) }, finalVideoId: null, supersededAt: { not: null } },
      orderBy: { supersededAt: "desc" },
      select: { id: true },
    }));
  const take = replaced && takes.find((job) => job.replacesJobId === replaced.id);
  return take ? { takeId: take.id, replacedId: replaced.id } : null;
}

/**
 * 成片就位 → brief 同步（#16 审查 item 6 改成白名单）。
 *   - 交付前渲染态（RENDER_QUEUED / RENDERING / RENDER_SUCCEEDED / RENDER_FAILED / QA_PENDING / QA_REJECTED）：
 *     brief → QA_PENDING + 成片 / 缩略图 URL，建 QA 桩。
 *   - 已交付（QA_APPROVED / PUBLISH_PENDING / PUBLISHED / METRICS_COLLECTING / SCORED）：状态不动、不建 QA 桩，
 *     只刷新 URL。
 *   - 其它（ARCHIVED / DROPPED / 更早阶段）：只刷新 URL，状态一律不动。
 *   - 已有品牌封装成片（brandedVideoUrl）的：封装的是旧片，**保留指针**只记日志「需要重新品牌封装」
 *     （item 9；brandedAt 也不动）。
 */
async function markBriefReady(briefId: string) {
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { finalVideoId: true, status: true, brandedVideoUrl: true, finalVideo: true },
  });
  if (!brief?.finalVideo) return;
  const preDelivery = isPreDeliveryBriefStatus(brief.status);
  if (brief.brandedVideoUrl) {
    console.warn("[stitch] 需要重新品牌封装：成片已更新，现有品牌封装成片对应的是旧片（指针保留）", {
      briefId,
      briefStatus: brief.status,
    });
  }
  await db.videoBrief.update({
    where: { id: briefId },
    data: {
      ...(preDelivery ? { status: VideoBriefStatus.QA_PENDING } : {}),
      finalVideoUrl: brief.finalVideo.stitchedVideoUrl,
      finalThumbnailUrl: brief.finalVideo.thumbnailUrl,
    },
  });
  if (preDelivery) await ensureQAPendingStub(briefId);
}

/**
 * QA 桩：成片就位时保证这条 brief 有一条 PENDING 的 QAReview（已有就不动）。
 * 2026-11-16 之前这里还会在 aiScoreBreakdown 上挂成片级复检标记（finalFrameQa），随成片画面质检一起删了；
 * 旧行上的标记与「[成片复检]」问题留在库里，没有代码再读写。
 */
async function ensureQAPendingStub(briefId: string) {
  const existing = await db.qAReview.findFirst({
    where: { videoBriefId: briefId, status: "PENDING" },
    select: { id: true },
  });
  if (existing) return;
  await db.qAReview.create({
    data: { videoBriefId: briefId, status: "PENDING" },
  });
}

/** 运行时模式（唯一判定见 src/lib/media/stitch-runtime.ts） */
function stitchRuntimeMode(): StitchRuntimeMode {
  return resolveStitchRuntimeMode();
}

// ---------------------------------------------------------------------------
// 合成 + 持久化（所有调用方共用：拼接器 / 品牌封装 / b-roll 同步交付）
// ---------------------------------------------------------------------------

export interface NormalizeAndConcatClip {
  url: string;
  /// 期望该 clip 在最终视频里的时长；非 null 时配合 trimToFit 决定是否截断
  intendedDurationSec: number | null;
  /// true = 该 clip 长度可能超出，按 intendedDurationSec 裁剪；false = 用原长
  trimToFit: boolean;
  /// 片段来源（AI 段 / 客户上传 / 尾卡 / b-roll）：决定裁尾与口播守卫
  role?: TimelineClipRole;
  /// AI 生成段的语音安全裁尾秒数（见 stitch-pipeline TimelineClip.tailTrimSec）
  tailTrimSec?: number;
  /// 必须带真实音轨（b-roll 配音）
  requireAudio?: boolean;
  /// 尾卡 / CTA 卡：不背字幕
  excludeFromCaptions?: boolean;
  /// 音轨取自这个 URL（b-roll TTS 配音），片段原声丢弃
  audioUrl?: string;
  /// 画面循环补长（b-roll 素材短于口播）
  loopVideo?: boolean;
  /// 显式输出时长（b-roll：配音时长 + 呼吸间隙）
  targetDurationSec?: number;
  /// 计划时长（legacy 段 = VideoJob.segmentDurationSec）：旧数据没有持久化台词时字幕按它切，不按裁尾后的实测
  plannedDurationSec?: number | null;
}

export interface ComposedTimelineUrls {
  stitchedVideoUrl: string;
  subtitleFileUrl: string | null;
  thumbnailUrl: string | null;
  durationSec: number;
  /// 字幕实际铺到的秒数（null = 铺满全片）
  captionWindowSec: number | null;
  clips: TimelineClipReport[];
  timings: Record<string, number>;
}

/**
 * 右上角 Logo（2026-11-17，和导演线路的 `post` 同一套版式）：把品牌 Logo 变成一个角标，全程挂在右上角。
 * 返回叠好的文件；ffmpeg 出错就返回原片路径并记一条日志——角标是点缀，不能让成片失败。
 */
async function overlayCornerLogo(args: {
  finalVideoId: string;
  videoPath: string;
  logo: BrandLogo;
  durationSec: number;
  tmpDir: string;
  budget?: MediaBudget;
}): Promise<string> {
  try {
    const video = await probeClip(args.videoPath, args.budget);
    const geometry = cornerLogoGeometry(
      video.width ?? 1080,
      video.height ?? 1920,
      "top-right",
      args.logo.width / args.logo.height,
    );
    const output = path.join(args.tmpDir, "with-corner-logo.mp4");
    await runStitchStep(
      [
        "-y", "-loglevel", "error", "-i", args.videoPath, "-loop", "1", "-i", args.logo.path,
        "-filter_complex", cornerLogoFilter({ geometry, tone: "light", mask: args.logo.mask }),
        "-map", "[v]", "-map", "0:a?",
        "-c:v", "libx264", "-preset", STITCH_X264_PRESET, "-crf", STITCH_VIDEO_CRF, "-pix_fmt", "yuv420p",
        /// 和合成那一遍一样每 2 秒一个关键帧：拖进度条、平台再压一次都靠它
        ...stitchKeyframeArgs(String(video.fps ?? 24)),
        "-c:a", "copy", "-movflags", "+faststart", output,
      ],
      { step: "encode", label: "corner logo overlay", mediaSec: args.durationSec, budget: args.budget },
    );
    return output;
  } catch (error) {
    if (error instanceof StitchBudgetExceededError) throw error;
    console.warn("[stitch] corner logo overlay failed; delivering without it", {
      finalVideoId: args.finalVideoId,
      error: error instanceof Error ? error.message : String(error),
    });
    return args.videoPath;
  }
}

/// 没有时间预算的调用方（品牌封装、尾卡）上传一个文件最多等这么久
const UPLOAD_TIMEOUT_MS = 120_000;
/// 有预算的到了截止时间也给这么一下：文件多半已经传完，只差回音
const MIN_UPLOAD_MS = 5_000;
/// 成片都传完了原片还没存好，最多再等这么久
const ARCHIVE_WAIT_MS = 15_000;

/** 离截止时间还有多久；没有预算的不限。 */
function timeLeftMs(budget: MediaBudget | undefined): number {
  return budget?.deadlineAt ? Math.max(0, budget.deadlineAt - budget.now()) : Number.POSITIVE_INFINITY;
}

/** 等一件事，到点就不等了（抛错）；那件事自己在后面做完也没关系。 */
async function waitAtMost<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)}s`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 下载片段 → 应用内单遍合成（逐段归一化 + 拼接 + 字幕混音，只编码一次 / 缩略图）→ 上传。
 * 不写库：落库只经 finishStitchTask（拼接器）或调用方自己的写入（品牌封装 / b-roll 同步交付）。
 */
export async function composeAndPersistTimeline(params: {
  finalVideoId: string;
  aspectRatio: string;
  clips: NormalizeAndConcatClip[];
  postProduction?: PostProductionPlan | null;
  /**
   * 字幕只允许铺到成片的前 N 秒（= 口播所在主片段的时长）。
   * 不传 = 按 excludeFromCaptions 片段的实际时长自动扣除；都没有则铺满全片。
   */
  captionWindowSec?: number | null;
  /// 强制帧率（b-roll：30）；不传 = 主片源帧率
  frameRate?: string;
  /// P04-C：派发时持久化的各 AI 段台词（DirectorPlan.segmentPlan[].voiceoverChunk，按段序）；字幕逐段对齐用
  voiceoverChunks?: ReadonlyArray<string> | null;
  /// 目标平台（抖音：字幕安全区 + 默认烧「AI生成」角标）与角标显式开关，原样交给合成管线
  platform?: string | null;
  aiBadge?: boolean;
  /// 片尾落款要带的品牌 Logo 的地址（调用方按成片主人取的；没有 = 不带）。下载不下来就不带 Logo，落款文字照常
  signoffLogoUrl?: string | null;
  /// 右上角 Logo 的地址（快照里 cornerLogo 开着时调用方按成片主人取）。下载或叠加失败都只是不带角标，成片照常
  cornerLogoUrl?: string | null;
  /// 导演线路：脚本里每句台词的时间（形状同语音识别的逐字时间）。没开语音识别、或没识别出来时，字幕按它排，
  /// 不按字数摊满整段
  scriptSpeechWords?: ReadonlyArray<{ text: string; startMs: number; endMs: number }> | null;
  extractThumbnail?: boolean;
  budget?: MediaBudget;
  checkpoint?: () => Promise<void>;
}): Promise<ComposedTimelineUrls> {
  const tmpDir = path.join(
    os.tmpdir(),
    `aivora-stitch-${params.finalVideoId.replace(/[^A-Za-z0-9_-]/g, "_")}-${Date.now()}`,
  );
  await mkdir(tmpDir, { recursive: true });
  const sourceClips: Parameters<typeof archiveSourceClip>[0][] = [];
  const archiving: Promise<void>[] = [];
  const archive = () => void archiving.push(...sourceClips.splice(0).map((clip) => archiveSourceClip(clip)));
  try {
    const localClips: TimelineClip[] = [];
    for (const [i, clip] of params.clips.entries()) {
      await params.checkpoint?.();
      const ext = path.extname(safePathFromUrl(clip.url) ?? ".mp4") || ".mp4";
      const localInput = path.join(tmpDir, `in-${i}${ext}`);
      await downloadToFile(clip.url, localInput, { index: i, budget: params.budget });
      if (clip.role === "ai_generated") {
        sourceClips.push({ finalVideoId: params.finalVideoId, url: clip.url, filePath: localInput });
      }
      let localAudio: string | undefined;
      if (clip.audioUrl) {
        const audioExt = path.extname(safePathFromUrl(clip.audioUrl) ?? ".mp3") || ".mp3";
        localAudio = path.join(tmpDir, `in-${i}-audio${audioExt}`);
        await downloadToFile(clip.audioUrl, localAudio, { index: i, budget: params.budget });
      }
      localClips.push({
        path: localInput,
        intendedDurationSec: clip.intendedDurationSec,
        trimToFit: clip.trimToFit,
        role: clip.role,
        tailTrimSec: clip.tailTrimSec,
        requireAudio: clip.requireAudio,
        excludeFromCaptions: clip.excludeFromCaptions,
        audioPath: localAudio,
        loopVideo: clip.loopVideo,
        targetDurationSec: clip.targetDurationSec,
        plannedDurationSec: clip.plannedDurationSec,
      });
    }

    /// Logo 是点缀：下载失败、图读不了都只是不带它，成片与落款文字不受影响。落款和角标多半是同一张图，只取一次
    const logoFrom = (url: string | null | undefined, name: string) =>
      url ? fetchBrandLogo(url, { finalVideoId: params.finalVideoId, workDir: tmpDir, name, budget: params.budget }) : null;
    const signoffLogo = await logoFrom(params.signoffLogoUrl, "signoff-logo");
    const cornerLogo =
      params.cornerLogoUrl && params.cornerLogoUrl === params.signoffLogoUrl
        ? signoffLogo
        : await logoFrom(params.cornerLogoUrl, "corner-logo");

    const composed = await composeTimeline({
      clips: localClips,
      aspectRatio: params.aspectRatio,
      postProduction: params.postProduction ?? null,
      signoffLogoPath: signoffLogo?.path ?? null,
      cornerLogoAspect: cornerLogo && cornerLogo.width / cornerLogo.height,
      captionWindowSec: params.captionWindowSec ?? null,
      voiceoverChunks: params.voiceoverChunks ?? null,
      /// 字幕按谁的时间排，由管线定：识别到的人声（缺省关，CAPTION_SPEECH_ALIGN=on 才识别）→ 脚本里每句台词的时间
      /// → 按字数摊。没识别到、或识别出来的和台词对不上，都退到下一样
      scriptSpeechWords: params.scriptSpeechWords ?? null,
      transcribeSpeech: captionSpeechAlignEnabled()
        ? ({ audioPath, language }) => transcribeSpeechWithOpenAi({ audioPath, language }).catch(() => null)
        : null,
      platform: params.platform ?? null,
      aiBadge: params.aiBadge,
      workDir: path.join(tmpDir, "work"),
      frameRate: params.frameRate,
      budget: params.budget,
      checkpoint: params.checkpoint,
      extractThumbnail: params.extractThumbnail ?? false,
    });
    /// 合成得出来，片段就是完整的：这时才存原片，和上传成片同时进行
    archive();
    await alertShortClips(
      params.finalVideoId,
      composed.clips.map((clip, index) => ({
        orderedSec: localClips[index].plannedDurationSec,
        deliveredSec: clip.sourceDurationSec,
      })),
    );

    await params.checkpoint?.();
    /// 右上角 Logo：合成之后再叠一道（合成器里的 Logo 位只管片尾落款）。任何一步失败都只是不带角标
    let finalVideoPath = composed.videoPath;
    if (cornerLogo) {
      finalVideoPath = await overlayCornerLogo({
        finalVideoId: params.finalVideoId,
        videoPath: composed.videoPath,
        logo: cornerLogo,
        durationSec: composed.durationSec,
        tmpDir,
        budget: params.budget,
      });
      await params.checkpoint?.();
    }
    const fileName = filmFileName({
      title: await filmTitle(params.finalVideoId),
      brandName: params.postProduction?.signoff?.brandName,
      durationSec: composed.durationSec,
    });
    const keyBase = `final-videos/${params.finalVideoId}/${Date.now()}/${fileName}`;
    const stitchedVideoUrl = await persistStitchedFile(finalVideoPath, `${keyBase}.mp4`, params.budget);
    const [subtitleFileUrl, thumbnailUrl] = await Promise.all([
      composed.srtPath
        ? persistStitchedSubtitleFile(composed.srtPath, `${keyBase}.srt`, params.budget)
        : Promise.resolve(null),
      composed.thumbnailPath
        ? persistStitchedThumbnail(composed.thumbnailPath, `${keyBase}.jpg`, params.budget)
        : Promise.resolve(null),
    ]);
    return {
      stitchedVideoUrl,
      subtitleFileUrl,
      thumbnailUrl,
      durationSec: composed.durationSec,
      captionWindowSec: composed.captionWindowSec,
      clips: composed.clips,
      timings: composed.timings,
    };
  } catch (error) {
    /// 没成，但不怪片段：原片也先存下来。片段本身有问题就不存——换成自己那份坏的，下一次就没法从供应商那里重新取了
    if (!isClipUnusable(stitchFailureMessage(error))) archive();
    throw error;
  } finally {
    await waitAtMost(
      Promise.all(archiving),
      Math.min(ARCHIVE_WAIT_MS, timeLeftMs(params.budget)),
      "source clip copy",
    ).catch((error: Error) => console.warn(`[stitch] ${error.message}`));
    await rm(tmpDir, { recursive: true, force: true });
  }
}

/** 成片的标题，只用来给文件起名：查不到就用统一的名字，不影响成片。 */
async function filmTitle(finalVideoId: string): Promise<string | null> {
  const brief = await db.videoBrief
    .findUnique({
      where: { finalVideoId },
      select: { contentAngle: { select: { round: { select: { deliveryOrder: { select: { title: true } } } } } } },
    })
    .catch(() => null);
  return brief?.contentAngle?.round?.deliveryOrder?.title ?? null;
}

/**
 * 兼容入口：只要成片 URL（assembly logo 角标转存等）。
 */
export async function runFfmpegNormalizeAndConcat(params: {
  finalVideoId: string;
  aspectRatio: string;
  clips: NormalizeAndConcatClip[];
}): Promise<string> {
  const result = await composeAndPersistTimeline(params);
  return result.stitchedVideoUrl;
}

/**
 * 兼容入口：品牌封装 / b-roll 同步交付沿用的签名（成片 + 可选 SRT）。
 */
export async function runFfmpegNormalizeAndConcatWithPostProduction(params: {
  finalVideoId: string;
  aspectRatio: string;
  clips: NormalizeAndConcatClip[];
  postProduction?: PostProductionPlan | null;
  captionWindowSec?: number | null;
}): Promise<{
  stitchedVideoUrl: string;
  subtitleFileUrl: string | null;
}> {
  const result = await composeAndPersistTimeline(params);
  return {
    stitchedVideoUrl: result.stitchedVideoUrl,
    subtitleFileUrl: result.subtitleFileUrl,
  };
}

function safePathFromUrl(url: string): string | null {
  try {
    if (url.startsWith("file://")) return fileURLToPath(url);
    const u = new URL(url);
    return u.pathname;
  } catch {
    return null;
  }
}

/**
 * 检查 brief 是否带有 unified VideoGenerationPlan.assemblyPlan，是 → 走 assembly 分支。
 * 旧 Sunny Shutter / 没经过 unified-input dispatch 的 brief 返回 false → 走 legacy 分支。
 */
async function briefAspectRatio(
  briefId: string | null | undefined,
): Promise<string> {
  if (!briefId) return "9:16";
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { aspectRatio: true },
  });
  return brief?.aspectRatio || "9:16";
}

/** 纯函数：plan 里是否有可执行的 assemblyPlan.clips */
export function planHasUnifiedAssembly(plan: unknown): boolean {
  const typed = plan as { assemblyPlan?: { clips?: unknown[] } } | null | undefined;
  return Array.isArray(typed?.assemblyPlan?.clips) && (typed?.assemblyPlan?.clips?.length ?? 0) > 0;
}

async function briefHasUnifiedAssembly(briefId: string | null | undefined): Promise<boolean> {
  if (!briefId) return false;
  const brief = await db.videoBrief.findUnique({
    where: { id: briefId },
    select: { videoGenerationPlan: true },
  });
  return planHasUnifiedAssembly(brief?.videoGenerationPlan);
}

async function uploadRender(
  filePath: string,
  blobPath: string,
  contentType: string,
  what: string,
  budget?: MediaBudget,
): Promise<string> {
  const { getStorageProvider } = await import("@/lib/storage");
  const storage = getStorageProvider();
  if (!storage.isConfigured()) {
    throw new Error(
      `Storage provider "${storage.id}" not configured; refusing to ${what}`,
    );
  }
  const buffer = await readFile(filePath);
  const uploading = storage.uploadBuffer("renders", buffer, {
    key: blobPath,
    access: "public",
    contentType,
    overwrite: true,
  });
  /// 断线和 5xx 存储客户端自己会重试，但越等越久，能等过这个函数的寿命——那样整条片要等 30 分钟清扫。
  /// 到点就算没成，放回队列过一会儿再来
  const obj = await waitAtMost(
    uploading,
    budget?.deadlineAt ? Math.max(MIN_UPLOAD_MS, timeLeftMs(budget)) : UPLOAD_TIMEOUT_MS,
    "upload",
  );
  return obj.url;
}

/**
 * 把本地 mp4 上传到对象存储（Vercel Blob），
 * 返回可在 DB 中持久化的 URL。
 *
 * 强约束：storage provider 必须已配置 → 直接 throw，绝不再回退到 file:// 静默兜底
 * （旧逻辑会写 `file:///tmp/...mp4` 进数据库，导致前端永远播不出）。
 */
async function persistStitchedFile(
  filePath: string,
  blobPath: string,
  budget?: MediaBudget,
): Promise<string> {
  return uploadRender(
    filePath,
    blobPath,
    "video/mp4",
    "silently persist stitched mp4 to file://",
    budget,
  );
}

async function persistStitchedSubtitleFile(
  filePath: string,
  blobPath: string,
  budget?: MediaBudget,
): Promise<string> {
  return uploadRender(
    filePath,
    blobPath,
    "text/plain; charset=utf-8",
    "persist subtitle output",
    budget,
  );
}

async function persistStitchedThumbnail(
  filePath: string,
  blobPath: string,
  budget?: MediaBudget,
): Promise<string> {
  return uploadRender(filePath, blobPath, "image/jpeg", "persist thumbnail output", budget);
}

/// 仅供测试导入
export const __test__ = {
  stitchRuntimeMode,
  persistStitchedFile,
  AWAITING_EXTERNAL_STITCHER,
  resolveAspectResolution,
  briefHasUnifiedAssembly,
  briefAspectRatio,
};
