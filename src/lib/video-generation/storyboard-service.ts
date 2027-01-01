import { createHash, randomUUID } from "node:crypto";
import {
  Prisma,
  ProviderSubmissionState,
  StoryboardApprovalPolicy,
  StoryboardFrameStatus,
  StoryboardRunStatus,
  type MediaAsset,
} from "@prisma/client";
import { brandPackageScopeFor } from "@/lib/brand/global-brand-access";
import { db } from "@/lib/db";
import {
  fetchShuyuOutputImage,
  pollShuyuImageTask,
  submitShuyuImageTask,
} from "@/lib/providers/shuyu-image-provider";
import { SHUYU_MAX_REFERENCE_IMAGES } from "@/lib/providers/shuyu";
import type { VideoProviderAdapterSnapshot } from "@/lib/video-generation/video-route-registry";
import type { PlanningStage } from "@/types/video-generation";
import {
  createOwnedMediaAsset,
  MediaAssetNotFoundError,
  MediaAssetTypeError,
  resolveOwnedImageAssets,
} from "@/lib/services/media-asset-service";
import { retryWrite } from "@/lib/services/retry-write";
import { getStorageProvider } from "@/lib/storage";
import { asProviderSubmissionError } from "@/lib/video-generation/providers/submission-error";
import {
  DIRECTOR_OPENING_FRAME_BEAT,
  SHOT_CARD_NEW_LOCATION_PREFIX,
  STORYBOARD_BEATS_LONG,
  STORYBOARD_BEATS_SHORT,
} from "@/lib/video-generation/storyboard-beats";
import {
  SHOT_CARD_LINE_PREFIX,
  formatShotCardSequence,
  readShotCardFromFramePrompt,
  type StoryboardShotCard,
} from "@/lib/video-generation/shot-cards";
import {
  STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK,
  applyStoryboardReferenceRoles,
  composeStoryboardFrameInputImages,
  fitStoryboardFramePrompt,
  planStoryboardFrameInputs,
  STORYBOARD_FRAME_DIRECTION_MAX,
  STORYBOARD_FRAME_INPUT_IMAGES_DEFAULT_MAX,
  STORYBOARD_FRAME_SOURCE_ASSETS_MAX,
  STORYBOARD_REGENERATION_LINE,
  STORYBOARD_STORY_CONTEXT_PREFIX,
  type StoryboardFrameInputImage,
  readStoryContextFromFramePrompt,
  storyboardFrameStoryBudget,
  storyboardUserDirectionLine,
  truncateStoryText,
} from "@/lib/video-generation/storyboard-frame-inputs";
import {
  readStoredVisualReference,
  type VisualReferenceAnalysis,
} from "@/lib/video-generation/visual-reference-analysis";
import { STORYBOARD_PERSON_REFS_MAX } from "@/lib/video-generation/storyboard-person-refs";
import {
  DIRECTOR_OPENING_CANDIDATES,
  directorOpeningCandidateCount,
  directorOpeningFrame,
  directorScriptStyleId,
  directorScriptView,
  isStoredDirectorScript,
  readStoredDirectorScript,
  replaceDirectorLines,
  writeDirectorScriptForStoryboard,
  type DirectorLineWriteResult,
  type StoredDirectorScript,
} from "@/lib/video-generation/director-line";
import {
  DIRECTOR_LINE_BLOCKER_MESSAGE,
  DIRECTOR_LINE_BLOCKER_REASON,
  directorLineBlocker,
  type DirectorLineEdit,
  type DirectorScriptView,
} from "@/lib/video-generation/director-line-policy";
import type { CustomerErrorTextCode } from "@/i18n/error-copy";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { HookAngleId } from "@/lib/create/hook-angles";
import { readSpokenLanguageNote } from "@/lib/create/spoken-language-note";
import { createOpenAiDirectorCompleter } from "@/lib/video-generation/director-writer-openai";
import { takeStoryboardSlots, type StoryboardSlots } from "@/lib/video-generation/storyboard-limits";
import { StoryboardRequestError } from "@/lib/video-generation/storyboard-request-error";
import {
  cancelStoryboardWriting,
  claimStoryboardWriting,
  storyboardWritingState,
} from "@/lib/video-generation/storyboard-writing-claim";
import {
  logPlanningDegradations,
  mergePlanningDegradation,
  planningDegradation,
  readPlanningDegradations,
} from "@/lib/video-generation/planning-degradation";

export { StoryboardRequestError };

const STORYBOARD_LEASE_MS = 2 * 60_000;
const STORYBOARD_POLL_RETRY_MS = 20_000;
/// 帧停留在 SUBMITTING 的最长时长。单次提交只有一次目录查询 + 一次 POST，
/// 超过这个窗口只可能是进程在提交半途崩溃——提交结局不可知，按 ACK_UNKNOWN 终结。
const STORYBOARD_SUBMIT_STALL_MS = 10 * 60_000;
/// 一张画面从交出去算起最多等多久（实测平时一两分钟，最慢的一天等过 27 分钟）。过了就按没画成处理，让商家能重画：
/// 以前没有这条线，卡住的一张会一直「正在画」。对方后来真画出来的那张不再去取，代价是一张图的点数。
const STORYBOARD_FRAME_DEADLINE_MS = 45 * 60_000;
const STORYBOARD_FRAME_TIMED_OUT_CODE = "FRAME_TIMED_OUT";
/// 用户能取消的状态：还在出帧，或出完等用户确认。APPROVED 已交给（或即将交给）
/// 派发，FAILED 已全部终态——两者都不会再产生出图费用，前端放弃即可。
/// 已确认但还没交给视频生成的一轮也能取消（2026-11-18）：以前只在浏览器里把它记成「不再恢复」，服务端仍是已确认，
/// 成品库在别的设备上、清了浏览器之后还会一直提示「有一轮故事板已经确认，还没开始生成视频」。
/// 交给视频生成之后（有预留键或已挂 brief）照旧不能取消，那两条在取消的条件里单独把关。
const CANCELLABLE_STORYBOARD_STATUSES: StoryboardRunStatus[] = [
  StoryboardRunStatus.GENERATING,
  StoryboardRunStatus.AWAITING_APPROVAL,
  StoryboardRunStatus.APPROVED,
];
/// 单帧重做上限（每帧 attempt 1 之后最多再重做 3 次）。批量自动重投自有更低上限。
const STORYBOARD_FRAME_MAX_REGENERATIONS = 3;
/// 同一次提交已经在写脚本时，隔多久看一眼、最多等多久（接口上限 300 秒，给收尾留余量）
const STORYBOARD_JOIN_CHECK_MS = 2_000;
const STORYBOARD_JOIN_WAIT_MS = 220_000;
const STORYBOARD_CANCELLED_FRAME_MESSAGE =
  "这一轮已取消，此分镜没有提交生成，不产生费用。";

const storyboardInclude = {
  frames: {
    where: { isCurrent: true },
    include: { outputAsset: true },
    orderBy: { ordinal: "asc" as const },
  },
} as const;

type StoryboardRunRecord = Prisma.StoryboardRunGetPayload<{
  include: typeof storyboardInclude;
}>;

type StoryboardFrameRecord = Prisma.StoryboardFrameGetPayload<{
  include: {
    outputAsset: true;
    storyboardRun: { include: { frames: { where: { isCurrent: true } } } };
  };
}>;

export interface StoryboardFramePlan {
  ordinal: number;
  beat: string;
  prompt: string;
}

export interface CreateStoryboardRunInput {
  userId: string;
  idempotencyKey: string;
  prompt: string;
  durationSec: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  sourceAssetIds?: string[];
  /// 主播参考图（P02-D(s)）：最多 4 张，落 StoryboardRun.personAssetIds（M1 列，首张 = 主播，保留顺序）；
  /// 不进 inputAssetIds / inputImageUrls（那两列只放商家实拍），不算实拍张数。
  personAssetIds?: string[];
  /// 已不再看这一项：导演线路不收主播参考图，带了就由 directorLineBlocker 明确拒绝（幂等回放之后）。
  /// 路由还在算、还在传；等主播参考图整条线（路由、开关、派发里的判断）单独清理时一起删。
  personRefsAllowed?: boolean;
  approvalPolicy?: "MANUAL" | "AUTO";
  purpose?: string;
  /// 用户在创作台直接发起时为 true：新建 run 前过限流（storyboard-limits）。
  /// 批量内部准备不传——一个批次不能把同一用户的单条创作锁住。
  userInitiated?: boolean;
  /// 内部账号：不计每月与试用合计的上限
  quotaExempt?: boolean;
  /// 已定的口播稿（2026-10-29）：只给镜头卡设计做参考（按台词顺序排镜头、标谁说话），不入库、不进幂等哈希——
  /// 改了口播稿再点出故事板，同一提交标识照旧回放，不会冲突，也不会悄悄重出一套付费故事板。
  voiceoverScript?: string | null;
  /// 创作页选的风格模板（null = 自动匹配）。只用来决定走不走导演线路、片种定不定成快销；不入库、不进幂等哈希。
  styleTemplateId?: string | null;
  /// 台词用哪种语言念；不传 = 按描述猜
  spokenLanguage?: SpokenLanguage;
  /// 商家点名要的开场
  openingAngle?: HookAngleId;
  /// 品牌名与行动指引（创作页片尾落款里填的那两项）
  brandName?: string;
  callToAction?: string;
  /// 商家界面的语言：场景卡和每镜说明用它写
  interfaceLocale?: string;
}

export interface StoryboardRunView {
  id: string;
  status: string;
  approvalPolicy: string;
  durationSec: number;
  aspectRatio: string;
  approvedAt: string | null;
  /// 界面认得的错误码（error-copy）；库里存的排查用原码不下发
  errorCode: CustomerErrorTextCode | null;
  errorMessage: string | null;
  canApprove: boolean;
  /// 服务端是否接受取消（还在出帧 / 等确认，且没有交给视频派发）。
  canCancel: boolean;
  /// 台词现在能不能改（选定开场画面之前）；改完只换脚本里的字，画面不重画
  canEditLines: boolean;
  /// 建故事板时哪几步 AI 没用上、退回了兜底（目前只有镜头卡）；面板据此提醒商家。原因原文不下发。
  degradedStages: PlanningStage[];
  /// 导演线路的故事板（开场画面 + 一份镜头脚本）才有：给面板看的脚本摘要。老的四 / 五帧故事板是 null。
  director: DirectorScriptView | null;
  /// 导演线路这一轮现在有几张开场画面：商家选定之前是候选张数（2），选定之后、或旧轮次是 1；老的分帧故事板是 0。
  openingCandidates: number;
  frames: Array<{
    id: string;
    ordinal: number;
    attempt: number;
    beat: string;
    prompt: string;
    status: string;
    imageUrl: string | null;
    errorCode: CustomerErrorTextCode | null;
    errorMessage: string | null;
    canRegenerate: boolean;
    /// 这一帧还没好的话，已经等了多少秒（从交给出图服务算起，还没交出去就从建帧算起）；好了 / 失败了是 null。
    /// 在服务端按服务器时间算好：面板直接用，不拿客户端的钟去比（手机的钟不准会把等待时间算错）。
    waitedSec: number | null;
  }>;
}

interface ResumableStoryboardAsset {
  id: string;
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

export interface ResumableStoryboardContext {
  prompt: string;
  durationSec: number;
  aspectRatio: string;
  /// 商家实拍（inputAssetIds）。
  sourceAssets: ResumableStoryboardAsset[];
  /// 主播参考图（personAssetIds，M1 列）；创作台露出留 P02-D2。
  personAssets: ResumableStoryboardAsset[];
  /// 这一轮的脚本是按哪种风格写的（自动匹配或旧轮次 = null）：恢复时风格下拉要显示它，不能退回「自动匹配」
  styleTemplateId: string | null;
  /// 这一轮的台词用哪种语言念：恢复时语言选择框要跟着它；没有脚本的旧轮次 = null
  spokenLanguage: SpokenLanguage | null;
}

interface StoryboardRuntimeDependencies {
  submitTask: typeof submitShuyuImageTask;
  pollTask: typeof pollShuyuImageTask;
  fetchOutput: typeof fetchShuyuOutputImage;
  storage: typeof getStorageProvider;
  createAsset: typeof createOwnedMediaAsset;
  /// 导演线路：给这一轮写镜头脚本（真实实现调 OpenAI；测试里换成假的）
  writeDirectorScript: (input: Parameters<typeof writeDirectorScriptForStoryboard>[0]) => Promise<DirectorLineWriteResult>;
  wait: (ms: number) => Promise<void>;
}

const defaultRuntime: StoryboardRuntimeDependencies = {
  submitTask: submitShuyuImageTask,
  pollTask: pollShuyuImageTask,
  fetchOutput: fetchShuyuOutputImage,
  storage: getStorageProvider,
  createAsset: createOwnedMediaAsset,
  writeDirectorScript: (input) => writeDirectorScriptForStoryboard(input, { complete: createOpenAiDirectorCompleter() }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
let runtimeOverride: Partial<StoryboardRuntimeDependencies> | null = null;
const runtime = (): StoryboardRuntimeDependencies => ({
  ...defaultRuntime,
  ...runtimeOverride,
});

class StoryboardLeaseLostError extends Error {
  constructor() {
    super("Storyboard frame lease was lost");
    this.name = "StoryboardLeaseLostError";
  }
}

export function storyboardFrameCountForDuration(durationSec: number): number {
  if (durationSec <= 15) return 4;
  return 5;
}

/**
 * 这一轮故事板该有几帧：导演线路只出开场画面（脚本存在 visualReference 里）——商家选定之前是几张候选
 * （见 directorOpeningCandidateCount），选定之后是一张；老的分帧故事板按时长 4 / 5 帧。
 * 判「出齐了没有」的地方都用它，别直接按时长算。
 */
export function expectedStoryboardFrameCount(run: { durationSec: number; visualReference?: unknown }): number {
  return isStoredDirectorScript(run.visualReference)
    ? directorOpeningCandidateCount(run.visualReference)
    : storyboardFrameCountForDuration(run.durationSec);
}

/**
 * 这一轮是不是「几张开场画面里挑一张」：是的话，任一张画好就能选它开拍（不用等另一张），
 * 另一张失败也不算这一轮失败。
 */
function isOpeningCandidateRun(run: { durationSec: number; visualReference?: unknown }): boolean {
  return directorOpeningCandidateCount(run.visualReference) > 1;
}

function storyboardBeatsForDuration(durationSec: number): readonly string[] {
  return storyboardFrameCountForDuration(durationSec) === 4 ? STORYBOARD_BEATS_SHORT : STORYBOARD_BEATS_LONG;
}

const SINGLE_SHOT_LOCK =
  "SINGLE SHOT LOCK: exactly one scene from one camera — never a grid, panels, collage, split screen, picture-in-picture, inset or magnifier circles, before/after halves, or several moments in one image.";

export function buildStoryboardFramePlans(input: {
  prompt: string;
  durationSec: number;
  aspectRatio: string;
  /// P02-B：参考图张数，只用来按同一套入参规则预演每帧的 REFERENCE ROLES 序号与首帧 PRESENTER LOCK；
  /// 省略 = 纯文字起稿，不写 REFERENCE ROLES 行。提交时按真实图片重算并对齐。
  productImageCount?: number;
  anchorCutoutCount?: number;
  personImageCount?: number;
  maxInputImages?: number;
  /// 镜头卡（shot-cards.ts，按节奏顺序）；省略 / null = 旧的模板节奏，出帧提示词逐字节不变。
  shotCards?: ReadonlyArray<StoryboardShotCard | null> | null;
}): StoryboardFramePlan[] {
  const count = storyboardFrameCountForDuration(input.durationSec);
  const beats = storyboardBeatsForDuration(input.durationSec);
  const maxInputImages = input.maxInputImages ?? STORYBOARD_FRAME_INPUT_IMAGES_DEFAULT_MAX;
  /// 整组一起格式化：地点和上一张不同的卡标 New location（出帧换连续性锁、派发标硬切到新地点）
  const shotCardTexts = input.shotCards ? formatShotCardSequence(input.shotCards) : null;
  return beats.map((beat, ordinal) => ({
    ordinal,
    beat,
    prompt: buildStoryboardFramePrompt({
      story: input.prompt,
      ordinal,
      count,
      beat,
      shotCard: shotCardTexts?.[ordinal] ?? null,
      aspectRatio: input.aspectRatio,
      inputs: planStoryboardFrameInputs({
        ordinal,
        productImageCount: input.productImageCount ?? 0,
        anchorCutoutCount: input.anchorCutoutCount ?? 0,
        personImageCount: input.personImageCount ?? 0,
        max: maxInputImages,
      }),
      maxInputImages,
      tailLines: [],
      reservedRegenerations: STORYBOARD_FRAME_MAX_REGENERATIONS,
    }),
  }));
}

/** 一帧出帧提示词：建 run 与重做（P05-A）共用，保证重做是「从 plan 重建」而不是在旧提示词后累加。 */
function buildStoryboardFramePrompt(input: {
  story: string;
  ordinal: number;
  count: number;
  beat: string;
  /// 格式化后的镜头卡正文；有卡时帧按卡构图（镜头动作开始的那一刻），并原样落一行供派发视频读回。
  shotCard?: string | null;
  aspectRatio: string;
  inputs: readonly StoryboardFrameInputImage[];
  maxInputImages: number;
  /// 追加在末尾的行（重做时的 REGENERATION / USER DIRECTION），计入预算的固定部分。
  tailLines: readonly string[];
  /// 额外为「旧逻辑累加的重做行」预留的次数；从 plan 重建的重做传 0。
  reservedRegenerations: number;
}): string {
  // 1025 真机验收：STORY 放在 FRAME 前面时，多镜头描述会被画成拼图（4 格、5 格、圆形放大插图），
  // 拼图关键帧喂给图生视频会直接毁片。先写这一帧，故事只作连续性背景，并把「单镜头」写成硬约束。
  const shotCard = input.shotCard?.trim() || null;
  const lines = (storyText: string) => [
    "Create ONE photorealistic commercial storyboard keyframe with GPT Image 2: a single continuous camera shot of one moment, full-bleed edge to edge.",
    shotCard
      ? `THIS FRAME ${input.ordinal + 1}/${input.count}: ${input.beat}. Depict only this beat, framed exactly as the shot card below at the moment its action begins.`
      : `THIS FRAME ${input.ordinal + 1}/${input.count}: ${input.beat}. Depict only this beat.`,
    ...(shotCard ? [`${SHOT_CARD_LINE_PREFIX}${shotCard}`] : []),
    `${STORYBOARD_STORY_CONTEXT_PREFIX}${storyText}`,
    /// 1028 P0：只禁「额外添加」的字和 logo；商品自己印的 logo / 标签是商品的一部分，照原样保留
    `FORMAT: ${input.aspectRatio}. Add no text, subtitles, logos, watermark, split screen, or collage; a logo or lettering printed on the product itself stays exactly as in the product photos.`,
    SINGLE_SHOT_LOCK,
    "PRODUCT IDENTITY LOCK: reproduce the uploaded product exactly—same shape, construction, material, color, proportions, packaging, hardware, and printed logo or label; do not invent or remove details.",
    /// 镜头卡标了换地点：不再要求同一个房间（REFERENCE ROLES 的前帧说明跟着这一行换，见 storyboard-frame-inputs）
    shotCard?.startsWith(SHOT_CARD_NEW_LOCATION_PREFIX)
      ? STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK
      : "CONTINUITY LOCK: keep the same room, camera language, lighting direction, person identity, wardrobe, and product identity across every frame; change only the story beat and simple action.",
    "Use physically plausible hands, shadows, perspective, contact points, and product mechanics.",
    ...input.tailLines,
  ];
  /// 5000 字预算（Shuyu 图像提示词硬上限，超了不可重试）：故事让位给固定锁行与尾行、REFERENCE ROLES 最坏长度、
  /// PRESENTER LOCK 与预留的重做行；提交前还会按同一上限兜底一次。
  const budget = storyboardFrameStoryBudget({
    fixedPromptLength: lines("").join("\n").length,
    maxInputImages: input.maxInputImages,
    regenerations: input.reservedRegenerations,
  });
  return applyStoryboardReferenceRoles(
    lines(truncateStoryText(input.story.trim(), budget)).join("\n"),
    input.inputs,
  );
}

/**
 * 重做一帧的提示词（P05-A，纯函数）：从商家原话 + 这一帧的节奏重新生成，只带一行 REGENERATION 与最新一条
 * USER DIRECTION；REFERENCE ROLES 按这次真正要提交的入参写。故事按同一把 UTF-16 尺子在 5000 字内截断。
 */
export function buildRegeneratedStoryboardFramePrompt(input: {
  story: string;
  durationSec: number;
  aspectRatio: string;
  ordinal: number;
  beat: string;
  /// 原帧提示词里的镜头卡（readShotCardFromFramePrompt）：重做沿用同一张卡，派发视频才读得回来。
  shotCard?: string | null;
  inputs: readonly StoryboardFrameInputImage[];
  direction?: string | null;
}): string {
  const direction = storyboardUserDirectionLine(input.direction);
  return buildStoryboardFramePrompt({
    story: input.story,
    ordinal: input.ordinal,
    count: storyboardFrameCountForDuration(input.durationSec),
    beat: input.beat,
    shotCard: input.shotCard,
    aspectRatio: input.aspectRatio,
    inputs: input.inputs,
    maxInputImages: Math.max(1, input.inputs.length),
    tailLines: [STORYBOARD_REGENERATION_LINE, ...(direction ? [direction] : [])],
    reservedRegenerations: 0,
  });
}

/** 还在画的帧已经等了多少秒（从交给出图服务算起，还没交出去就从建帧算起）；不在画、或没有时间戳 → null。 */
function frameWaitedSec(
  frame: { status: StoryboardFrameStatus; submittedAt?: Date | null; createdAt?: Date | null },
  nowMs: number,
): number | null {
  if (frame.status !== StoryboardFrameStatus.QUEUED && frame.status !== StoryboardFrameStatus.PROCESSING) return null;
  const since = frame.submittedAt ?? frame.createdAt;
  return since ? Math.max(0, Math.round((nowMs - since.getTime()) / 1000)) : null;
}

/**
 * 一张没画成的画面，界面该说哪句话。商家要知道的只有三件事：能重画、不用管我们在查、或者只能用另一张；
 * 库里那些原码（拒单 / 退款 / 确认未知……）是给排查用的，而且同名的码在成片那边说的是另一回事。
 */
function customerFrameErrorCode(
  runStatus: StoryboardRunStatus,
  frame: Parameters<typeof canRegenerateStoryboardFrame>[0] & { attempt: number; completedAt?: Date | null },
  nowMs: number,
): CustomerErrorTextCode | null {
  if (frame.status !== StoryboardFrameStatus.FAILED) return null;
  if (runStatus === StoryboardRunStatus.CANCELLED) return "STORYBOARD_CANCELLED";
  if (frame.errorCode === STORYBOARD_FRAME_TIMED_OUT_CODE) return "FRAME_TIMED_OUT";
  if (frame.submissionState === ProviderSubmissionState.ACK_UNKNOWN) {
    /// 有任务号的会按真实状态接回来；没有任务号的，刚失败那阵子后台会自己重投一次（retryAckUnknownSingleStoryboardFrames）
    const retriesItself =
      SINGLE_ACK_UNKNOWN_AUTO_RETRY_RUN_STATUSES.includes(runStatus) &&
      frame.attempt < SINGLE_ACK_UNKNOWN_AUTO_RETRY_BELOW_ATTEMPT &&
      frame.completedAt != null &&
      nowMs - frame.completedAt.getTime() < SINGLE_ACK_UNKNOWN_AUTO_RETRY_WINDOW_MS;
    if (frame.externalTaskId != null || retriesItself) return "FRAME_CHECKING";
  }
  return canRegenerateStoryboardFrame(frame) ? "FRAME_FAILED" : "BILLING_STATE_UNCONFIRMED";
}

export function storyboardRunView(run: StoryboardRunRecord): StoryboardRunView {
  const cancelled = run.status === StoryboardRunStatus.CANCELLED;
  const viewedAt = Date.now();
  const frames = [...run.frames]
    .filter((frame) => frame.isCurrent !== false)
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((frame) => ({
      id: frame.id,
      ordinal: frame.ordinal,
      attempt: frame.attempt,
      beat: frame.beat,
      prompt: frame.prompt,
      status: String(frame.status),
      imageUrl: frame.outputAsset?.url ?? frame.outputUrl ?? null,
      errorCode: customerFrameErrorCode(run.status, frame, viewedAt),
      errorMessage: frame.errorMessage ?? null,
      // 已取消的一轮不再出帧：任何分镜都不能重做。
      canRegenerate: !cancelled && canRegenerateStoryboardFrame(frame),
      waitedSec: frameWaitedSec(frame, viewedAt),
    }));
  const expected = expectedStoryboardFrameCount(run);
  const allReady =
    frames.length === expected &&
    frames.every((frame) => frame.status === StoryboardFrameStatus.SUCCEEDED);
  const directorScript = readStoredDirectorScript(run.visualReference);
  /// 候选轮：有一张画好了就能确认（还在画另一张时也行），确认时带上选的是哪一张
  const candidateReady =
    isOpeningCandidateRun(run) &&
    (run.status === StoryboardRunStatus.GENERATING || run.status === StoryboardRunStatus.AWAITING_APPROVAL) &&
    frames.some((frame) => frame.status === StoryboardFrameStatus.SUCCEEDED);
  return {
    id: run.id,
    status: String(run.status),
    approvalPolicy: String(run.approvalPolicy),
    durationSec: run.durationSec,
    aspectRatio: run.aspectRatio,
    approvedAt: run.approvedAt?.toISOString() ?? null,
    /// 整轮没成都是因为画面没成：说画面那句，能不能重画才对得上
    errorCode: cancelled
      ? "STORYBOARD_CANCELLED"
      : run.errorCode
        ? frames.find((frame) => frame.errorCode)?.errorCode ?? "FRAME_FAILED"
        : null,
    errorMessage: run.errorMessage ?? null,
    canApprove:
      run.approvalPolicy === StoryboardApprovalPolicy.MANUAL &&
      ((run.status === StoryboardRunStatus.AWAITING_APPROVAL && allReady) || candidateReady),
    openingCandidates: directorScript ? expected : 0,
    canCancel: isStoryboardRunCancellable(run),
    canEditLines: Boolean(directorScript) && !run.approvedAt && isStoryboardRunCancellable(run),
    degradedStages: [...new Set(readPlanningDegradations(run.planningDegradations).map((entry) => entry.stage))],
    director: directorScript ? directorScriptView(directorScript) : null,
    frames,
  };
}

function isStoryboardRunCancellable(run: {
  status: StoryboardRunStatus | string;
  dispatchReservationKey?: string | null;
  videoBriefId?: string | null;
  videoJobId?: string | null;
}): boolean {
  return (
    (CANCELLABLE_STORYBOARD_STATUSES as string[]).includes(String(run.status)) &&
    !run.dispatchReservationKey &&
    !run.videoBriefId &&
    // 批量视频的故事板随批次取消（cancelStoryboardRunsForVideoJobs），不单独取消。
    !run.videoJobId
  );
}

/**
 * 帧行没有「供应商」列：2026-10-28 ~ 11-16 走 Runway 出图的帧把 planId 记成字面量 "runway:gpt_image_2"。
 * 那条线路的代码 11-16 删了，这类旧帧只读不调：planId 不当 Shuyu 套餐快照交出去，任务号不拿去问 Shuyu
 * （那是 Runway 的任务号）；碰到就把这一帧落成失败并提示重新生成——重做会建一条不带 planId 的新帧，走 Shuyu。
 */
const RETIRED_STORYBOARD_FRAME_PLAN_PREFIX = "runway:";
export const STORYBOARD_RETIRED_PROVIDER_FRAME_CODE = "PROVIDER_RETIRED";
export const STORYBOARD_RETIRED_PROVIDER_FRAME_MESSAGE =
  "这一帧当初用的出图线路已经下线，接不上原来的任务了，请重新生成这一帧。";

export function isRetiredStoryboardFramePlan(planId: string | null | undefined): boolean {
  return typeof planId === "string" && planId.startsWith(RETIRED_STORYBOARD_FRAME_PLAN_PREFIX);
}

export function canRegenerateStoryboardFrame(frame: {
  status: StoryboardFrameStatus | string;
  submissionState: ProviderSubmissionState | string;
  lastProviderStatus?: string | null;
  externalTaskId: string | null;
  planId?: string | null;
  errorCode?: string | null;
}): boolean {
  if (frame.status === StoryboardFrameStatus.SUCCEEDED) return true;
  if (frame.status !== StoryboardFrameStatus.FAILED) return false;
  /// 等过了期限的：我们已经不等它了，重画的敞口最多一张图的点数
  if (frame.errorCode === STORYBOARD_FRAME_TIMED_OUT_CODE) return true;
  /// 已下线线路的失败帧没有可核对的真实状态（任务号问不了任何人）：一律允许重做，不卡在「等核对」
  if (isRetiredStoryboardFramePlan(frame.planId)) return true;
  if (frame.submissionState === ProviderSubmissionState.REJECTED) return true;
  if (frame.submissionState === ProviderSubmissionState.ACK_UNKNOWN) {
    // 任务号已知时真实状态可查，由 reconcile 复活或落地，禁止抢先重生成；
    // 任务号未知则合作方无按键反查接口，唯一安全出路是显式计费的新 attempt
    // （新 Idempotency-Key），重复扣费敞口以单帧图片费用为上限。
    return frame.externalTaskId == null;
  }
  return frame.lastProviderStatus === "refunded";
}

function requestHash(
  input: CreateStoryboardRunInput,
  assetUrls: string[],
  personAssetIds: readonly string[] = [],
): string {
  return createHash("sha256")
    .update(JSON.stringify({
      prompt: input.prompt.trim(),
      durationSec: input.durationSec,
      aspectRatio: input.aspectRatio,
      sourceAssetIds: [...(input.sourceAssetIds ?? [])].sort(),
      assetUrls,
      approvalPolicy: input.approvalPolicy ?? "MANUAL",
      purpose: input.purpose ?? "single-video-storyboard",
      /// 只在非空时入 hash：没有主播图的请求与 P02-D(s) 之前算出的幂等键一字不差（刷新重提不冲突）。
      /// 保留原始顺序（首张 = 主播），换序就是另一份内容。
      ...(personAssetIds.length > 0 ? { personAssetIds: [...personAssetIds] } : {}),
      /// 同样只在商家填了的时候才算：没有这几项的旧请求照旧回放
      ...(input.spokenLanguage ? { spokenLanguage: input.spokenLanguage } : {}),
      ...(input.openingAngle ? { openingAngle: input.openingAngle } : {}),
      ...(input.brandName ? { brandName: input.brandName } : {}),
      ...(input.callToAction ? { callToAction: input.callToAction } : {}),
    }))
    .digest("hex");
}

/**
 * 主播参考图解析器（建 run 校验与提交解析共用）：只取本人素材，按 personAssetIds 列内顺序返回
 *（首张 = 主播），缺失的直接丢弃，由调用方决定是报错（建 run）还是告警继续（提交）。
 */
async function resolveStoryboardPersonImages(
  userId: string,
  assetIds: readonly string[],
  client: Pick<Prisma.TransactionClient, "mediaAsset"> = db,
): Promise<Array<{ id: string; url: string; mimeType: string }>> {
  const ids = [...new Set(assetIds)];
  if (ids.length === 0) return [];
  const assets = await client.mediaAsset.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true, url: true, mimeType: true },
  });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return ids
    .map((assetId) => byId.get(assetId))
    .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));
}

/** 商家自己的图（本人素材 + 可见品牌包）：建一轮和重做一帧都从这里解析，只收图片，保留顺序。 */
async function resolveStoryboardSourceAssets(
  userId: string,
  assetIds: string[],
): Promise<Array<{ id: string; url: string }>> {
  try {
    const assets = await resolveOwnedImageAssets({ userId, assetIds });
    return assets.map((asset) => ({ id: asset.id, url: asset.url }));
  } catch (error) {
    if (error instanceof MediaAssetNotFoundError) {
      throw new StoryboardRequestError("有一张图片找不到了，请换一张。", "NOT_FOUND", 404, { reason: "ASSET_MISSING" });
    }
    if (error instanceof MediaAssetTypeError) {
      throw new StoryboardRequestError("故事板只接受图片素材。", "VALIDATION_FAILED", 400, { reason: "FILE_TYPE_NOT_SUPPORTED" });
    }
    throw error;
  }
}

function frameRequestKey(runId: string, ordinal: number, attempt: number): string {
  return `storyboard:${runId}:frame:${ordinal}:attempt:${attempt}`;
}

async function findRun(runId: string, userId?: string): Promise<StoryboardRunRecord | null> {
  return db.storyboardRun.findFirst({
    where: { id: runId, ...(userId ? { userId } : {}) },
    include: storyboardInclude,
  });
}

/** 同一把幂等键已经建过的那一轮；没有 → null，同一把键交来别的内容 → 拒绝。 */
async function replayStoryboardRun(
  input: CreateStoryboardRunInput,
  hash: string,
): Promise<StoryboardRunView | null> {
  const existing = await db.storyboardRun.findUnique({
    where: {
      userId_idempotencyKey: {
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
      },
    },
    include: storyboardInclude,
  });
  if (!existing) return null;
  if (existing.requestHash !== hash) {
    throw new StoryboardRequestError(
      "该故事板提交标识已用于其他内容。",
      "IDEMPOTENCY_CONFLICT",
      409,
    );
  }
  return storyboardRunView(await reconcileStoryboardRun(existing.id, input.userId));
}

function scriptNotWritten(): StoryboardRequestError {
  /// 写不成就明说、可以再点一次：不再退回老的分帧故事板（那条线路的出品不是我们认可的水平）
  return new StoryboardRequestError(
    "AI 这次没能写出镜头脚本，没有扣任何额度。请再点一次「生成 AI 故事板」；连续几次都不行，请稍后再试。",
    "DIRECTOR_SCRIPT_FAILED",
    503,
  );
}

/** 同一次提交已经在写脚本（手机断网之后页面自己又交了一次）：等它写完，拿同一轮回去，不另写一份。 */
async function joinStoryboardBeingWritten(
  input: CreateStoryboardRunInput,
  hash: string,
): Promise<StoryboardRunView> {
  for (let waited = 0; waited < STORYBOARD_JOIN_WAIT_MS; waited += STORYBOARD_JOIN_CHECK_MS) {
    await runtime().wait(STORYBOARD_JOIN_CHECK_MS);
    /// 先看登记再看故事板：那一边是先建好故事板才销登记，这个顺序不会把刚写成的那一轮看漏
    const state = await storyboardWritingState(input.userId, input.idempotencyKey);
    const run = await replayStoryboardRun(input, hash);
    if (run) return run;
    if (state === "cancelled") throw new StoryboardRequestError("这一轮已经取消了。", "STORYBOARD_CANCELLED", 409);
    if (!state) throw scriptNotWritten();
  }
  throw new StoryboardRequestError("镜头脚本还在写，写好会自己出现，不用再点。", "REQUEST_IN_PROGRESS", 409);
}

export async function createStoryboardRun(
  request: CreateStoryboardRunInput,
): Promise<StoryboardRunView> {
  /// 机器任务指定的台词语言记在描述最后一行：认出来、拿掉，后面谁都看不到它
  const noted = readSpokenLanguageNote(request.prompt);
  const input: CreateStoryboardRunInput = {
    ...request,
    prompt: noted.description,
    spokenLanguage: request.spokenLanguage ?? noted.spokenLanguage ?? undefined,
  };
  if (!input.prompt.trim()) {
    throw new StoryboardRequestError("请描述视频故事。", "VALIDATION_FAILED", 400, { reason: "DESCRIPTION_TOO_SHORT" });
  }
  const assetIds = [...new Set(input.sourceAssetIds ?? [])];
  const personAssetIds = [...new Set(input.personAssetIds ?? [])];
  if (personAssetIds.length > STORYBOARD_PERSON_REFS_MAX) {
    throw new StoryboardRequestError(
      `主播参考图最多 ${STORYBOARD_PERSON_REFS_MAX} 张。`,
      "VALIDATION_FAILED",
    );
  }
  if (personAssetIds.some((assetId) => assetIds.includes(assetId))) {
    throw new StoryboardRequestError(
      "同一张图不能既是商品图又是主播参考图。",
      "VALIDATION_FAILED",
    );
  }
  const assets = assetIds.length ? await resolveStoryboardSourceAssets(input.userId, assetIds) : [];
  // 主播图只校验归属与类型、落 id 列；URL 在提交第 0 帧时用同一个解析器按列重新解析
  //（M1 没有主播 URL 列；派发分组也按 personAssetIds 解析），不混进 inputImageUrls——那一列只放商家实拍。
  const personAssets = await resolveStoryboardPersonImages(input.userId, personAssetIds);
  if (personAssets.length !== personAssetIds.length) {
    throw new StoryboardRequestError("主播参考图不存在或无权访问。", "NOT_FOUND", 404, { reason: "ASSET_MISSING" });
  }
  if (personAssets.some((asset) => !asset.mimeType.toLowerCase().startsWith("image/"))) {
    throw new StoryboardRequestError("主播参考图只接受图片素材。", "VALIDATION_FAILED");
  }
  const hash = requestHash(input, assets.map((asset) => asset.url), personAssetIds);
  const replay = await replayStoryboardRun(input, hash);
  if (replay) return replay;
  /// 导演线路做不了的请求（没传商品图、别的时长、带主播参考图、下线的模板）当场说清楚。放在幂等回放之后：
  /// 同一键的旧请求刷新重提仍能拿回原来那一轮；放在计数之前：一眼能拒的请求不占名额。时长只在这一处判。
  const blocked = directorLineBlocker({
    durationSec: input.durationSec,
    productImageCount: assets.length,
    personImageCount: personAssetIds.length,
    styleTemplateId: input.styleTemplateId ?? null,
  });
  if (blocked) {
    throw new StoryboardRequestError(DIRECTOR_LINE_BLOCKER_MESSAGE[blocked], "VALIDATION_FAILED", 400, {
      reason: DIRECTOR_LINE_BLOCKER_REASON[blocked],
    });
  }
  const source = { hash, assets, personAssetIds };
  if (!input.userInitiated) return writeStoryboardRun(input, source);

  const finishWriting = await claimStoryboardWriting(input.userId, input.idempotencyKey);
  if (!finishWriting) return joinStoryboardBeingWritten(input, hash);
  try {
    // 只给「真正新建」计数：同一幂等键的回放（刷新后重提）不占名额。
    const slots = await takeStoryboardSlots({
      userId: input.userId,
      action: "create",
      quotaExempt: input.quotaExempt,
    });
    return await writeStoryboardRun(input, source, slots);
  } finally {
    await finishWriting();
  }
}

/**
 * 请求里没带品牌名时（没开片尾落款、机器开拍），用商家自己默认品牌包里的那个：写手知道名字才避得开——
 * 名字写进画面描述，出图会照着画字，画出来常常错一个字母。读不到就当没有，不挡写脚本。
 */
async function ownBrandName(userId: string): Promise<string | null> {
  try {
    const own = await db.workspaceBrandPackage.findFirst({
      where: { isActive: true, isGlobal: false, OR: brandPackageScopeFor(userId, false) },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      select: { brandName: true },
    });
    return own?.brandName ?? null;
  } catch (error) {
    console.warn("[storyboard] could not read the merchant's brand name (ignored)", (error as Error).message);
    return null;
  }
}

/**
 * 导演线路是单条创作唯一的出片方式（2026-11-17 锁定）：由导演写手看商品图写一份镜头脚本，只出开场画面，
 * 出片时整条一次生成——和 Claude 这边 `npm run director` 是同一套规则。
 */
async function writeStoryboardRun(
  input: CreateStoryboardRunInput,
  source: { hash: string; assets: Array<{ id: string; url: string }>; personAssetIds: string[] },
  slots?: StoryboardSlots,
): Promise<StoryboardRunView> {
  const id = randomUUID();
  const written = await runtime().writeDirectorScript({
    description: input.prompt,
    spokenLanguage: input.spokenLanguage ?? null,
    interfaceLocale: input.interfaceLocale ?? null,
    openingAngle: input.openingAngle ?? null,
    brandName: input.brandName ?? (await ownBrandName(input.userId)),
    callToAction: input.callToAction ?? null,
    durationSec: input.durationSec,
    aspectRatio: input.aspectRatio,
    photos: source.assets,
    styleTemplateId: input.styleTemplateId ?? null,
    voiceoverScript: input.voiceoverScript ?? null,
    jobId: `sb-${id.replace(/[^a-z0-9]/gu, "").slice(0, 24)}`,
  });
  if (!written.ok) {
    console.warn(`[director-line] storyboard ${id}: writer failed: ${written.cause}`);
    await slots?.giveBackAfterFailure();
    throw scriptNotWritten();
  }
  const opening = directorOpeningFrame(written.script.job);
  /// 有人挑才出两张：AUTO 批准的轮次（接口建的）只出一张
  const candidates = input.approvalPolicy === "AUTO" ? 1 : DIRECTOR_OPENING_CANDIDATES;
  console.log(
    `[director-line] storyboard ${id}: script ready (${written.script.job.video.shots.length} shots, ${written.script.spokenLanguage}, ${written.script.attempts} draft(s), model ${written.script.model}, ${candidates} opening candidate(s))`,
  );
  let directorRun: StoryboardRunRecord;
  try {
    directorRun = await db.storyboardRun.create({
      data: {
        id,
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
        requestHash: source.hash,
        approvalPolicy:
          input.approvalPolicy === "AUTO"
            ? StoryboardApprovalPolicy.AUTO
            : StoryboardApprovalPolicy.MANUAL,
        status: StoryboardRunStatus.GENERATING,
        durationSec: input.durationSec,
        aspectRatio: input.aspectRatio,
        purpose: input.purpose ?? "single-video-storyboard",
        sourcePrompt: input.prompt.trim(),
        inputAssetIds: source.assets.map((asset) => asset.id),
        inputImageUrls: source.assets.map((asset) => asset.url),
        personAssetIds: source.personAssetIds,
        planningDegradations: [] as unknown as Prisma.InputJsonValue,
        /// 脚本记录里顺带记两件事（没加列）：开场画面有几张候选、这一轮是按哪种风格写的（刷新后恢复时带回去）
        visualReference: {
          ...written.stored,
          openingCandidates: candidates,
          styleTemplateId: input.styleTemplateId?.trim() || null,
        } as unknown as Prisma.InputJsonValue,
        frames: {
          /// 候选之间只差序号：同一份提示词、同一组入参，各出各的
          create: Array.from({ length: candidates }, (_, ordinal) => ({
            ordinal,
            attempt: 1,
            isCurrent: true,
            beat: DIRECTOR_OPENING_FRAME_BEAT,
            prompt: opening.prompt,
            /// 帧级入参：提交时原样使用（顺序 = 提示词里的 image N），不按 run 重算
            inputImageUrls: opening.inputImageUrls,
            providerRequestKey: frameRequestKey(id, ordinal, 1),
          })),
        },
      },
      include: storyboardInclude,
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
    const replay = await replayStoryboardRun(input, source.hash);
    if (!replay) throw new StoryboardRequestError("故事板提交冲突。", "IDEMPOTENCY_CONFLICT", 409);
    return replay;
  }
  /// 写脚本这几分钟里商家取消了：这一轮照样记下来，画面一张都不去画。查不到就当没取消，页面拿到这一轮还会再停一次
  if (slots && (await storyboardWritingState(input.userId, input.idempotencyKey).catch(() => null)) === "cancelled") {
    await slots.giveBackSharedFrames();
    return cancelStoryboardRun(id, input.userId);
  }
  /// 这里只交第一张：写脚本已经用掉大半个请求时限。第二张留在排队里，页面的第一次轮询（几秒后）或后台任务
  /// 经 advanceRun 把它交出去，两张同时在画。
  const openingFrame = directorRun.frames[0];
  if (openingFrame) await submitStoryboardFrame(openingFrame.id);
  return storyboardRunView((await findRun(directorRun.id, input.userId)) ?? directorRun);
}

/**
 * 出帧阶段才发现的降级（主播照片没取到、提示词被截短）：run 早已建好，读出来并进 planningDegradations
 * 再写回，商家在故事板面板看到同一套「请注意」。同一步只记第一条；任何失败只记日志，绝不挡出帧。
 * 只能在事务之外调用：这里用的是另一条连接，事务里若已锁住这一行 run 会自己等自己。
 */
async function noteStoryboardFrameDegradation(
  runId: string,
  stage: "presenter_reference" | "frame_prompt",
  cause: string,
): Promise<void> {
  try {
    const run = await db.storyboardRun.findUnique({
      where: { id: runId },
      select: { planningDegradations: true },
    });
    if (!run) return;
    const degradation = planningDegradation(stage, cause);
    const merged = mergePlanningDegradation(run.planningDegradations, degradation);
    if (!merged) return;
    /// updateMany：只写这一列，不碰 status（run 的状态写入一律带源状态，见 storyboard-cancel 的静态守卫）
    await db.storyboardRun.updateMany({
      where: { id: runId },
      data: { planningDegradations: merged as unknown as Prisma.InputJsonValue },
    });
    logPlanningDegradations({ source: "storyboard", runId }, [degradation]);
  } catch (error) {
    console.warn("[storyboard] failed to record a frame-stage degradation (ignored):", (error as Error).message);
  }
}

/**
 * 按 run 的列编排第 ordinal 帧的入参（提交与重做共用）：前帧取当前已成功的；主播参考图只进第 0 帧
 *（含重做第 0 帧），其余帧不查库。主播解析放在抢占 / 建帧之前：查库失败时不会把一次 DB 抖动记成供应商拒绝。
 */
async function composeRunFrameInputImages(input: {
  run: {
    id: string;
    userId: string;
    anchorCutoutUrls?: string[] | null;
    personAssetIds?: string[] | null;
    frames?: Array<{
      isCurrent: boolean;
      ordinal: number;
      status: StoryboardFrameStatus | string;
      outputUrl: string | null;
    }>;
  };
  frameId: string;
  ordinal: number;
  productImages: readonly string[];
  max: number;
  client?: Pick<Prisma.TransactionClient, "mediaAsset">;
}): Promise<StoryboardFrameInputImage[]> {
  const { run } = input;
  const priorFrames = (run.frames ?? [])
    .filter((candidate) =>
      candidate.isCurrent &&
      candidate.ordinal < input.ordinal &&
      candidate.status === StoryboardFrameStatus.SUCCEEDED &&
      candidate.outputUrl,
    )
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((candidate) => candidate.outputUrl!);
  const personAssetIds = run.personAssetIds ?? [];
  const personAssets =
    input.ordinal === 0
      ? await resolveStoryboardPersonImages(run.userId, personAssetIds, input.client)
      : [];
  if (input.ordinal === 0 && personAssetIds.length > 0 && personAssets.length === 0) {
    console.warn("[storyboard] presenter references resolved to nothing; submitting without them", {
      frameId: input.frameId,
      runId: run.id,
      personAssetIds,
    });
    /// 重做第 0 帧走事务（input.client）：那条路只留上面的日志，不在事务里另开连接写 run
    if (!input.client) {
      await noteStoryboardFrameDegradation(
        run.id,
        "presenter_reference",
        `presenter photos resolved to nothing (${personAssetIds.length} selected)`,
      );
    }
  }
  return composeStoryboardFrameInputImages({
    productImages: input.productImages,
    /// anchorCutoutUrls 由 P02-E 写入；之前恒为空数组，这里只是把接口接上。
    anchorCutouts: run.anchorCutoutUrls ?? [],
    personImages: personAssets.map((asset) => asset.url),
    priorFrames,
    isFirstFrame: input.ordinal === 0,
    max: input.max,
  });
}

async function submitStoryboardFrame(frameId: string): Promise<void> {
  const frame = await db.storyboardFrame.findUnique({
    where: { id: frameId },
    include: {
      outputAsset: true,
      storyboardRun: { include: { frames: { where: { isCurrent: true } } } },
    },
  });
  if (
    !frame ||
    !frame.isCurrent ||
    frame.status !== StoryboardFrameStatus.QUEUED ||
    frame.submissionState !== ProviderSubmissionState.NOT_STARTED ||
    frame.storyboardRun.status === StoryboardRunStatus.CANCELLED
  ) return;
  const run = frame.storyboardRun;
  /// 旧线路的帧（见 isRetiredStoryboardFramePlan）不提交：它的 planId 不是 Shuyu 套餐，交出去只会换来一次莫名的拒单
  if (isRetiredStoryboardFramePlan(frame.planId)) {
    await db.storyboardFrame.updateMany({
      where: {
        id: frame.id,
        isCurrent: true,
        status: StoryboardFrameStatus.QUEUED,
        submissionState: ProviderSubmissionState.NOT_STARTED,
      },
      data: {
        status: StoryboardFrameStatus.FAILED,
        submissionState: ProviderSubmissionState.REJECTED,
        completedAt: new Date(),
        errorCode: STORYBOARD_RETIRED_PROVIDER_FRAME_CODE,
        errorMessage: STORYBOARD_RETIRED_PROVIDER_FRAME_MESSAGE,
      },
    });
    return;
  }
  /// 重试沿用首次选定的套餐快照；帧行没存 input_images_max，按默认上限 6 兜底（E1：图像档全部 = 6，P02-B2）。
  const planSnapshot =
    frame.planId && frame.modelSnapshot && frame.resolutionSnapshot && frame.pointsSnapshot != null
      ? {
          planId: frame.planId,
          model: frame.modelSnapshot,
          resolution: frame.resolutionSnapshot as "1K" | "2K" | "4K",
          points: frame.pointsSnapshot,
          family: frame.modelSnapshot,
          inputImagesMax: STORYBOARD_FRAME_INPUT_IMAGES_DEFAULT_MAX,
        }
      : undefined;
  let inputImages: string[];
  let aligned: string;
  const frameInputImages = frame.inputImageUrls ?? [];
  if (frameInputImages.length > 0) {
    /// 重做（P05-A）建帧时已按当时的入参写好帧级 URL 与 REFERENCE ROLES：原样提交，不再按 run 重算。
    inputImages = [...frameInputImages];
    aligned = frame.prompt;
  } else {
    const composedInputs = await composeRunFrameInputImages({
      run,
      frameId: frame.id,
      ordinal: frame.ordinal,
      productImages: run.inputImageUrls,
      max: planSnapshot?.inputImagesMax ?? STORYBOARD_FRAME_INPUT_IMAGES_DEFAULT_MAX,
    });
    inputImages = composedInputs.map((image) => image.url);
    /// REFERENCE ROLES 序号按真正提交的图片重算（前帧还没出来 / 全部失败时与建 run 的预演不同）。
    aligned = applyStoryboardReferenceRoles(frame.prompt, composedInputs);
  }
  /// 按 5000 字上限兜底一次（旧数据或 P05-A 之前多次重做叠加的提示词）。
  const prompt = fitStoryboardFramePrompt(aligned);
  if (prompt !== aligned) {
    console.warn("[storyboard] frame prompt exceeded the provider limit and was trimmed", {
      frameId: frame.id,
      before: aligned.length,
      after: prompt.length,
    });
    await noteStoryboardFrameDegradation(
      run.id,
      "frame_prompt",
      `frame ${frame.ordinal + 1} prompt trimmed from ${aligned.length} to ${prompt.length} chars`,
    );
  }

  const submittedAt = new Date();
  // 取消会把 QUEUED 帧就地落成终态；这里的帧级 CAS 与它互斥，外加 run 级
  // 兜底：已取消的一轮永远不会再有新的提交。
  const claimed = await db.storyboardFrame.updateMany({
    where: {
      id: frame.id,
      isCurrent: true,
      status: StoryboardFrameStatus.QUEUED,
      submissionState: ProviderSubmissionState.NOT_STARTED,
      storyboardRun: { status: { not: StoryboardRunStatus.CANCELLED } },
    },
    data: {
      status: StoryboardFrameStatus.PROCESSING,
      submissionState: ProviderSubmissionState.SUBMITTING,
      submittedAt,
      errorCode: null,
      errorMessage: null,
    },
  });
  if (claimed.count !== 1) return;

  if (prompt !== frame.prompt) {
    // 回写只为让界面与供应商看到同一份提示词；写不进去不影响提交（提示词已在内存里），只留日志。
    await db.storyboardFrame
      .updateMany({
        where: {
          id: frame.id,
          providerRequestKey: frame.providerRequestKey,
          submissionState: ProviderSubmissionState.SUBMITTING,
        },
        data: { prompt },
      })
      .catch((error: unknown) => {
        console.warn("[storyboard] frame prompt write-back failed", {
          frameId: frame.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }
  /// 合作方一旦返回任务号，提交就已确认；此后任何本地失败都不该把这帧
  /// 归为「确认未知」。任务号捕获在外层，写不进库就隔一会儿再写（数据库断线最长十几秒）；
  /// 一直写不进也要把任务号写进失败行，让后续对账能按它查真实状态。
  let acknowledgedTaskId: string | null = null;
  const acceptFrameSubmission = (externalTaskId: string) =>
    db.storyboardFrame.updateMany({
      where: {
        id: frame.id,
        providerRequestKey: frame.providerRequestKey,
        submissionState: ProviderSubmissionState.SUBMITTING,
      },
      data: {
        externalTaskId,
        submissionState: ProviderSubmissionState.ACCEPTED,
        lastProviderStatus: "queued",
        lastCheckedAt: new Date(),
        pollErrors: 0,
      },
    });
  try {
    const submitted = await runtime().submitTask({
      requestKey: frame.providerRequestKey,
      prompt,
      aspectRatio: frame.storyboardRun.aspectRatio as "9:16" | "16:9" | "1:1",
      /// 合作方 0728 起下线 1K 档，目录最低为 2K。成本让位于可用性：
      /// 宁可每帧多几个积分，也不让整条产线因档位缺失而停摆。
      resolution: "2K",
      /// 导演线路的开场帧走 GPT Image 2 的高质量档（成片的气质在这一帧就定了）；老的四帧故事板照旧取最便宜的一档
      ...(isStoredDirectorScript(run.visualReference) ? { quality: "high" as const } : {}),
      inputImages,
      planSnapshot,
      onPlanSelected: async (plan) => {
        const persisted = await db.storyboardFrame.updateMany({
          where: {
            id: frame.id,
            providerRequestKey: frame.providerRequestKey,
            submissionState: ProviderSubmissionState.SUBMITTING,
          },
          data: {
            planId: plan.planId,
            modelSnapshot: plan.model,
            resolutionSnapshot: plan.resolution,
            pointsSnapshot: plan.points,
          },
        });
        if (persisted.count !== 1) throw new StoryboardLeaseLostError();
      },
    });
    acknowledgedTaskId = submitted.externalTaskId;
    const accepted = await retryWrite("frame accepted", () => acceptFrameSubmission(submitted.externalTaskId));
    if (accepted.count !== 1) throw new StoryboardLeaseLostError();
  } catch (error) {
    const failure = asProviderSubmissionError({
      error,
      providerId: "shuyu",
      evidence: acknowledgedTaskId ? { stage: "persistence" } : undefined,
    });
    const unknown = failure.disposition === "acknowledgement_unknown";
    const state = unknown
      ? ProviderSubmissionState.ACK_UNKNOWN
      : ProviderSubmissionState.REJECTED;
    const code = unknown ? "SUBMISSION_ACK_UNKNOWN" : "PROVIDER_REJECTED";
    const message = unknown
      ? acknowledgedTaskId
        ? "这一帧已经交给出图服务（GPT Image 2），系统稍后会自动核对真实进度，无需重新提交。"
        : "该分镜的提交确认未知，系统会自动按新尝试重新生成这一帧；其余分镜不受影响。"
      : "出图服务（GPT Image 2）没有接这一帧，可以重新生成。";
    // Only this frame fails here. The run settles in advanceRun once every
    // sibling reaches a terminal state, so in-flight paid frames still finish.
    await retryWrite("frame submission failure", () =>
      db.storyboardFrame.updateMany({
        where: { id: frame.id, submissionState: ProviderSubmissionState.SUBMITTING },
        data: {
          status: StoryboardFrameStatus.FAILED,
          submissionState: state,
          completedAt: new Date(),
          errorCode: code,
          errorMessage: message,
          // 已知任务号绝不丢弃：reconcile 会按它查合作方真实状态并复活这一帧。
          ...(unknown && acknowledgedTaskId
            ? { externalTaskId: acknowledgedTaskId }
            : {}),
        },
      }),
    );
  }
}

async function claimFrame(frameId: string, leaseOwner: string): Promise<StoryboardFrameRecord | null> {
  const now = new Date();
  const claimed = await db.storyboardFrame.updateMany({
    where: {
      id: frameId,
      isCurrent: true,
      status: StoryboardFrameStatus.PROCESSING,
      submissionState: ProviderSubmissionState.ACCEPTED,
      externalTaskId: { not: null },
      AND: [{ OR: [{ availableAt: null }, { availableAt: { lte: now } }] }],
      OR: [{ leaseOwner: null }, { leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
    },
    data: {
      leaseOwner,
      leaseExpiresAt: new Date(now.getTime() + STORYBOARD_LEASE_MS),
    },
  });
  if (claimed.count !== 1) return null;
  return db.storyboardFrame.findFirst({
    where: { id: frameId, leaseOwner, leaseExpiresAt: { gt: now } },
    include: {
      outputAsset: true,
      storyboardRun: { include: { frames: { where: { isCurrent: true } } } },
    },
  });
}

/** 这一次没等到结果：记一笔、放开租约，下一轮再看。已经等过期限的就此落成没画成，商家可以重画一张。 */
async function leaveFrameUnfinished(
  frame: StoryboardFrameRecord,
  leaseOwner: string,
  data: Prisma.StoryboardFrameUpdateManyMutationInput,
): Promise<void> {
  const now = new Date();
  const since = frame.submittedAt ?? frame.createdAt;
  const overdue = now.getTime() - since.getTime() > STORYBOARD_FRAME_DEADLINE_MS;
  const saved = await db.storyboardFrame.updateMany({
    where: {
      id: frame.id,
      leaseOwner,
      leaseExpiresAt: { gt: now },
      status: StoryboardFrameStatus.PROCESSING,
    },
    data: {
      ...data,
      lastCheckedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
      ...(overdue
        ? {
            status: StoryboardFrameStatus.FAILED,
            completedAt: now,
            errorCode: STORYBOARD_FRAME_TIMED_OUT_CODE,
            errorMessage: "这张画面画得太久，我们停掉了，没有扣额度。可以重画一张。",
          }
        : {}),
    },
  });
  if (overdue && saved.count === 1) {
    console.warn("[storyboards] opening frame gave up after the deadline", {
      frameId: frame.id,
      runId: frame.storyboardRunId,
      externalTaskId: frame.externalTaskId,
      submittedAt: since.toISOString(),
    });
  }
}

async function reconcileStoryboardFrame(frameId: string): Promise<void> {
  const leaseOwner = randomUUID();
  const frame = await claimFrame(frameId, leaseOwner);
  if (!frame?.externalTaskId) return;
  /// 旧线路的帧（见 isRetiredStoryboardFramePlan）：任务号是那家供应商的，不拿去问 Shuyu；这一帧就此落成失败，可重做
  if (isRetiredStoryboardFramePlan(frame.planId)) {
    const now = new Date();
    await db.storyboardFrame.updateMany({
      where: { id: frame.id, leaseOwner, leaseExpiresAt: { gt: now } },
      data: {
        status: StoryboardFrameStatus.FAILED,
        lastCheckedAt: now,
        completedAt: now,
        errorCode: STORYBOARD_RETIRED_PROVIDER_FRAME_CODE,
        errorMessage: STORYBOARD_RETIRED_PROVIDER_FRAME_MESSAGE,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    return;
  }
  /// 供应商没答上来、或者图取不回来：歇一会儿再试
  const tryAgainLater = (): Prisma.StoryboardFrameUpdateManyMutationInput => ({
    pollErrors: { increment: 1 },
    availableAt: new Date(Date.now() + STORYBOARD_POLL_RETRY_MS),
  });
  let result: Awaited<ReturnType<typeof pollShuyuImageTask>>;
  try {
    result = await runtime().pollTask(frame.externalTaskId);
  } catch {
    return leaveFrameUnfinished(frame, leaseOwner, tryAgainLater());
  }
  if (result.status === "queued" || result.status === "processing") {
    return leaveFrameUnfinished(frame, leaseOwner, {
      lastProviderStatus: result.rawStatus,
      pollErrors: 0,
      availableAt: null,
    });
  }
  if (result.status === "failed") {
    const now = new Date();
    const refunded = result.rawStatus === "refunded";
    const refundError = result.rawStatus === "refund_error";
    const message = refundError
      ? "故事板生成失败且退款状态异常。为避免重复计费，请联系支持核对。"
      : refunded
        ? "这一帧没画成，出图的费用已退回，可以重新生成。"
        : "故事板分镜生成失败，但退款状态尚未确认。为避免重复计费，请联系支持核对。";
    // Frame-level failure only; advanceRun settles the run after every
    // sibling reaches a terminal state so completed frames stay harvestable.
    await db.storyboardFrame.updateMany({
      where: { id: frame.id, leaseOwner, leaseExpiresAt: { gt: now } },
      data: {
        status: StoryboardFrameStatus.FAILED,
        lastProviderStatus: result.rawStatus,
        lastCheckedAt: now,
        completedAt: now,
        errorCode: refundError
          ? "PROVIDER_REFUND_ERROR"
          : refunded
            ? "PROVIDER_REFUNDED"
            : "PROVIDER_FAILED",
        errorMessage: message,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    return;
  }

  try {
    await harvestStoryboardFrame(frame, leaseOwner, result);
  } catch (error) {
    /// 租约已经被别人接走的不算没取到：那一边会接着办
    if (!(error instanceof StoryboardLeaseLostError)) await leaveFrameUnfinished(frame, leaseOwner, tryAgainLater());
    throw error;
  }
}

/** 画好了：把图取回来、存进我们自己的存储，再把这一帧记成画好。 */
async function harvestStoryboardFrame(
  frame: StoryboardFrameRecord,
  leaseOwner: string,
  result: Awaited<ReturnType<typeof pollShuyuImageTask>>,
): Promise<void> {
  const outputUrl = result.outputUrls[0];
  if (!outputUrl) throw new Error("Shuyu storyboard completed without an image");
  const generated = await runtime().fetchOutput(outputUrl);
  const storage = runtime().storage();
  if (!storage.isConfigured()) throw new Error("故事板存储暂不可用");
  const extension = generated.mimeType === "image/png"
    ? "png"
    : generated.mimeType === "image/webp"
      ? "webp"
      : "jpg";
  const key = `storyboards/${frame.storyboardRun.userId}/${frame.storyboardRunId}/frame-${frame.ordinal}-attempt-${frame.attempt}-${randomUUID()}.${extension}`;
  const object = await storage.uploadBuffer("renders", generated.bytes, {
    key,
    contentType: generated.mimeType,
    access: "public",
    overwrite: false,
  });
  let asset: MediaAsset | null = null;
  try {
    asset = await runtime().createAsset({
      userId: frame.storyboardRun.userId,
      storageKey: object.key,
      url: object.url,
      mimeType: generated.mimeType,
      bytes: generated.bytes,
    });
    await db.$transaction(async (tx) => {
      const now = new Date();
      const finished = await tx.storyboardFrame.updateMany({
        where: {
          id: frame.id,
          leaseOwner,
          leaseExpiresAt: { gt: now },
          status: StoryboardFrameStatus.PROCESSING,
        },
        data: {
          status: StoryboardFrameStatus.SUCCEEDED,
          outputUrl: asset!.url,
          outputAssetId: asset!.id,
          lastProviderStatus: result.rawStatus,
          lastCheckedAt: now,
          completedAt: now,
          pollErrors: 0,
          errorCode: null,
          errorMessage: null,
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
      if (finished.count !== 1) throw new StoryboardLeaseLostError();
    });
  } catch (error) {
    if (asset) {
      const removed = await db.mediaAsset.deleteMany({
        where: { id: asset.id, storyboardFrames: { none: {} } },
      }).catch(() => ({ count: 0 }));
      if (removed.count === 1) await storage.deleteObject("renders", object.key).catch(() => undefined);
    } else {
      await storage.deleteObject("renders", object.key).catch(() => undefined);
    }
    throw error;
  }
}

async function advanceRun(runId: string): Promise<StoryboardRunRecord> {
  let run = await findRun(runId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  // 已取消的一轮只收割已提交的帧（reconcile 在帧级完成），run 本身不再迁移、
  // 不再提交排队帧。
  if (run.status === StoryboardRunStatus.CANCELLED) return run;
  const expected = expectedStoryboardFrameCount(run);
  const settled =
    run.frames.length === expected &&
    run.frames.every((frame) =>
      frame.status === StoryboardFrameStatus.SUCCEEDED ||
      frame.status === StoryboardFrameStatus.FAILED,
    );
  const anyFailed = run.frames.some((frame) => frame.status === StoryboardFrameStatus.FAILED);
  /// 候选轮：有一张画成了，这一轮就能用——另一张失败不判整轮失败，商家选画成的那张即可（也可以单独重做失败的那张）
  const usableCandidate =
    isOpeningCandidateRun(run) &&
    run.frames.some((frame) => frame.status === StoryboardFrameStatus.SUCCEEDED);
  if (!settled && run.status === StoryboardRunStatus.FAILED) {
    // Frames are still queued, generating, or freshly revived while the run
    // carries a FAILED verdict (old fail-fast semantics, or an ACK_UNKNOWN
    // frame that reconcile just brought back). Heal the run to GENERATING so
    // the scheduler and UI polling continue to drive the remaining frames;
    // paid in-flight work must never be abandoned.
    await db.storyboardRun.updateMany({
      where: { id: run.id, status: StoryboardRunStatus.FAILED },
      data: { status: StoryboardRunStatus.GENERATING, errorCode: null, errorMessage: null },
    });
  }
  if (anyFailed && settled && !usableCandidate) {
    // 显式源状态：只有还在出帧 / 等确认的 run 会被判失败；CANCELLED、APPROVED
    // 永远不被覆盖。
    await db.storyboardRun.updateMany({
      where: {
        id: run.id,
        status: {
          in: [StoryboardRunStatus.GENERATING, StoryboardRunStatus.AWAITING_APPROVAL],
        },
      },
      data: {
        status: StoryboardRunStatus.FAILED,
        errorCode: "FRAME_FAILED",
        errorMessage: "部分分镜需要处理；已完成的分镜已保留，可在故事板中单独处理失败的分镜。",
      },
    });
    return (await findRun(run.id))!;
  }
  if (
    run.frames.length === expected &&
    (run.frames.every((frame) => frame.status === StoryboardFrameStatus.SUCCEEDED) ||
      (settled && usableCandidate))
  ) {
    /// AUTO（批量 / 接口建的）全部出图即批准；MANUAL 停在 AWAITING_APPROVAL 等商家确认。
    const auto = run.approvalPolicy === StoryboardApprovalPolicy.AUTO;
    // FAILED is also a legal source state: a revived ACK_UNKNOWN frame can
    // finish the run after an earlier premature FAILED verdict.
    await db.storyboardRun.updateMany({
      where: {
        id: run.id,
        status: { in: [StoryboardRunStatus.GENERATING, StoryboardRunStatus.FAILED] },
      },
      data: {
        status: auto ? StoryboardRunStatus.APPROVED : StoryboardRunStatus.AWAITING_APPROVAL,
        approvedAt: auto ? new Date() : null,
        errorCode: null,
        errorMessage: null,
      },
    });
    return (await findRun(run.id))!;
  }
  const next = run.frames.find((frame) => frame.status === StoryboardFrameStatus.QUEUED);
  if (next) await submitStoryboardFrame(next.id);
  run = (await findRun(run.id))!;
  return run;
}

export async function reconcileStoryboardRun(
  runId: string,
  userId?: string,
): Promise<StoryboardRunRecord> {
  const run = await findRun(runId, userId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  const now = Date.now();
  for (const frame of run.frames) {
    // 进程在提交半途崩溃的帧会永远停在 SUBMITTING，没有任何轮询会碰它。
    // 超过提交窗口后按「确认未知」终结（崩溃前后不可区分），无任务号的
    // 走显式计费的重新生成解冻，而不是让整条 run 无限等待。
    if (
      frame.status === StoryboardFrameStatus.PROCESSING &&
      frame.submissionState === ProviderSubmissionState.SUBMITTING &&
      frame.submittedAt &&
      now - frame.submittedAt.getTime() > STORYBOARD_SUBMIT_STALL_MS
    ) {
      await db.storyboardFrame.updateMany({
        where: {
          id: frame.id,
          isCurrent: true,
          submissionState: ProviderSubmissionState.SUBMITTING,
          submittedAt: frame.submittedAt,
        },
        data: {
          status: StoryboardFrameStatus.FAILED,
          submissionState: ProviderSubmissionState.ACK_UNKNOWN,
          completedAt: new Date(),
          errorCode: "SUBMISSION_ACK_UNKNOWN",
          errorMessage:
            "该分镜的提交确认未知，系统会自动按新尝试重新生成这一帧；其余分镜不受影响。",
        },
      });
      continue;
    }
    // ACK_UNKNOWN 但任务号已知：合作方真实状态可查。先复活回收割轨道再
    // reconcile——活着继续渲染、成了就收割、败了按退款语义落地。全程零提交，
    // billing-safe。
    if (
      frame.status === StoryboardFrameStatus.FAILED &&
      frame.submissionState === ProviderSubmissionState.ACK_UNKNOWN &&
      frame.externalTaskId
    ) {
      const revived = await db.storyboardFrame.updateMany({
        where: {
          id: frame.id,
          isCurrent: true,
          status: StoryboardFrameStatus.FAILED,
          submissionState: ProviderSubmissionState.ACK_UNKNOWN,
          externalTaskId: frame.externalTaskId,
        },
        data: {
          status: StoryboardFrameStatus.PROCESSING,
          submissionState: ProviderSubmissionState.ACCEPTED,
          completedAt: null,
          errorCode: null,
          errorMessage: null,
          pollErrors: 0,
          availableAt: null,
        },
      });
      if (revived.count === 1) {
        try {
          await reconcileStoryboardFrame(frame.id);
        } catch (error) {
          console.error("[storyboards] ack-unknown frame reconcile failed", {
            frameId: frame.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      continue;
    }
    if (
      frame.status === StoryboardFrameStatus.PROCESSING &&
      frame.submissionState === ProviderSubmissionState.ACCEPTED &&
      frame.externalTaskId
    ) {
      try {
        await reconcileStoryboardFrame(frame.id);
      } catch (error) {
        // One frame's harvest failure (storage, output fetch) must not block
        // reconciling siblings or reading the run; the frame retries on the
        // next poll once its lease expires.
        console.error("[storyboards] frame reconcile failed", {
          frameId: frame.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return advanceRun(run.id);
}

export async function getStoryboardRunForUser(
  runId: string,
  userId: string,
): Promise<StoryboardRunView> {
  return storyboardRunView(await reconcileStoryboardRun(runId, userId));
}

/// 脚本写好、画面画好（或还在画）的一轮留两周：小店主常常周一晚上弄一半、周三才回来，以前过一天就找不到了。
/// 没成的只留一天——没有可以接着用的东西，再提只是打扰。
const STORYBOARD_RESUME_WINDOW_MS = 14 * 24 * 60 * 60_000;
const STORYBOARD_FAILED_RESUME_WINDOW_MS = 24 * 60 * 60_000;

/** 还能接着做的那些轮：没交去出片、在保留期内。恢复与成品库的提示用同一个条件。 */
function resumableStoryboardWhere(userId: string, now: Date = new Date()): Prisma.StoryboardRunWhereInput {
  const touchedWithin = (windowMs: number) => ({ updatedAt: { gte: new Date(now.getTime() - windowMs) } });
  return {
    userId,
    purpose: "single-video-storyboard",
    videoBriefId: null,
    videoJobId: null,
    /// 只带回导演线路的那一轮（2026-11-17）：以前逐帧出的故事板已经不能用来出片，不再把人带回去
    visualReference: { path: ["kind"], equals: "director_script" },
    status: {
      in: [
        StoryboardRunStatus.GENERATING,
        StoryboardRunStatus.AWAITING_APPROVAL,
        StoryboardRunStatus.APPROVED,
        StoryboardRunStatus.FAILED,
      ],
    },
    OR: [
      touchedWithin(STORYBOARD_FAILED_RESUME_WINDOW_MS),
      {
        status: {
          in: [
            StoryboardRunStatus.GENERATING,
            StoryboardRunStatus.AWAITING_APPROVAL,
            StoryboardRunStatus.APPROVED,
          ],
        },
        ...touchedWithin(STORYBOARD_RESUME_WINDOW_MS),
      },
    ],
  };
}

export type PendingStoryboardSummary = {
  id: string;
  status: "GENERATING" | "AWAITING_APPROVAL" | "APPROVED" | "FAILED";
  /// 商家当初写的描述和第一张商品图：同时有几轮时靠它们认出是哪一条
  prompt: string;
  photoUrl: string | null;
  readyFrames: number;
  totalFrames: number;
  updatedAt: Date;
};

/**
 * 成品库的「还没走完的故事板」（2026-11-10）：只读库，不向供应商查询、不推进任务。最近动过的在前。
 * 离开创作页之后，进行中 / 等确认的故事板在别处没有别的入口；打开其中一轮用 findStoryboardRunToResume。
 */
export async function listPendingStoryboardsForUser(userId: string, limit = 12): Promise<PendingStoryboardSummary[]> {
  const runs = await db.storyboardRun.findMany({
    where: resumableStoryboardWhere(userId),
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      id: true,
      status: true,
      sourcePrompt: true,
      inputImageUrls: true,
      updatedAt: true,
      frames: { where: { isCurrent: true }, select: { status: true } },
    },
  });
  return runs.map((run) => ({
    id: run.id,
    status: run.status as PendingStoryboardSummary["status"],
    prompt: run.sourcePrompt,
    photoUrl: run.inputImageUrls[0] ?? null,
    readyFrames: run.frames.filter((frame) => frame.status === "SUCCEEDED").length,
    totalFrames: run.frames.length,
    updatedAt: run.updatedAt,
  }));
}

export interface ResumableStoryboard {
  run: StoryboardRunView;
  context: ResumableStoryboardContext;
}

/** 刷新、误关之后能接着做的最近一轮。读的时候顺带对账：离开期间画好的画面会一起带回来。 */
export async function findResumableStoryboardRunForUser(userId: string): Promise<ResumableStoryboard | null> {
  return resumeStoryboardRun(userId, {});
}

/** 接着做指定的一轮（同时有几轮没走完时，从成品库点进来的是哪一轮就回哪一轮）。 */
export async function findStoryboardRunToResume(userId: string, runId: string): Promise<ResumableStoryboard | null> {
  return resumeStoryboardRun(userId, { id: runId });
}

async function resumeStoryboardRun(
  userId: string,
  which: Pick<Prisma.StoryboardRunWhereInput, "id">,
): Promise<ResumableStoryboard | null> {
  const candidate = await db.storyboardRun.findFirst({
    where: { ...resumableStoryboardWhere(userId), ...which },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  if (!candidate) return null;
  const run = await reconcileStoryboardRun(candidate.id, userId);
  /// 旧行没有 personAssetIds 列值时按空数组处理（M1 迁移默认 []，这里只是防御）。
  const personAssetIds = run.personAssetIds ?? [];
  const wantedAssetIds = [...new Set([...run.inputAssetIds, ...personAssetIds])];
  const assets = wantedAssetIds.length
    ? await db.mediaAsset.findMany({
        where: { id: { in: wantedAssetIds }, userId },
        select: { id: true, url: true, mimeType: true, width: true, height: true },
      })
    : [];
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const pick = (assetIds: readonly string[]): ResumableStoryboardAsset[] =>
    assetIds
      .map((assetId) => assetsById.get(assetId))
      .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset))
      .map((asset) => ({
        id: asset.id,
        url: asset.url,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
      }));
  return {
    run: storyboardRunView(run),
    context: {
      prompt: run.sourcePrompt,
      durationSec: run.durationSec,
      aspectRatio: run.aspectRatio,
      sourceAssets: pick(run.inputAssetIds),
      personAssets: pick(personAssetIds),
      styleTemplateId: directorScriptStyleId(run.visualReference),
      spokenLanguage: readStoredDirectorScript(run.visualReference)?.spokenLanguage ?? null,
    },
  };
}

export async function regenerateStoryboardFrame(input: {
  userId: string;
  runId: string;
  frameId: string;
  /// 创作台用户点「重做这一帧」时为 true（计入每小时限流）；批量自动重投不传。
  userInitiated?: boolean;
  /// 内部账号：不计试用合计的上限
  quotaExempt?: boolean;
  /// P05-A：这一帧的补充要求（≤1000 字），只保留这一条。
  promptOverride?: string | null;
  /// P05-A：这一帧改用的商家图（≤5 张，必须归本人）；不传 = 沿用这轮的商家实拍。
  sourceAssetIds?: string[];
}): Promise<StoryboardRunView> {
  const sourceAssetIds = [...new Set(input.sourceAssetIds ?? [])];
  if (sourceAssetIds.length > STORYBOARD_FRAME_SOURCE_ASSETS_MAX) {
    throw new StoryboardRequestError(
      `重做这一帧最多选 ${STORYBOARD_FRAME_SOURCE_ASSETS_MAX} 张参考图。`,
      "VALIDATION_FAILED",
    );
  }
  if ((input.promptOverride ?? "").trim().length > STORYBOARD_FRAME_DIRECTION_MAX) {
    throw new StoryboardRequestError(
      `补充要求最多 ${STORYBOARD_FRAME_DIRECTION_MAX} 字。`,
      "VALIDATION_FAILED",
    );
  }
  /// 归属校验放在限流之前：传错图不占重做名额。
  const sourceAssets = sourceAssetIds.length
    ? await resolveStoryboardSourceAssets(input.userId, sourceAssetIds)
    : [];
  const slots = input.userInitiated
    ? await takeStoryboardSlots({ userId: input.userId, action: "frame-regenerate", quotaExempt: input.quotaExempt })
    : null;
  const created = await db.$transaction(async (tx) => {
    const existing = await tx.storyboardFrame.findFirst({
      where: {
        id: input.frameId,
        storyboardRunId: input.runId,
        isCurrent: true,
        storyboardRun: { userId: input.userId },
      },
      include: { storyboardRun: { include: { frames: { where: { isCurrent: true } } } } },
    });
    if (!existing) throw new StoryboardRequestError("故事板分镜不存在。", "NOT_FOUND", 404);
    if (existing.storyboardRun.status === StoryboardRunStatus.CANCELLED) {
      throw new StoryboardRequestError(
        "这一轮故事板已取消，不能再重做分镜。请修改创作方向后开始新的一轮。",
        "STORYBOARD_CANCELLED",
        409,
      );
    }
    if (existing.attempt - 1 >= STORYBOARD_FRAME_MAX_REGENERATIONS) {
      throw new StoryboardRequestError(
        `这一帧已经重做了 ${STORYBOARD_FRAME_MAX_REGENERATIONS} 次。继续重抽很少变好：建议换一张更清楚的产品照片，或把创作描述写得更具体，再开新的一轮。`,
        "FRAME_REGENERATION_LIMIT",
        409,
      );
    }
    if (!canRegenerateStoryboardFrame(existing)) {
      throw new StoryboardRequestError(
        "该分镜的合作方接收或退款状态尚未确认。为避免重复计费，请联系支持核对。",
        "BILLING_STATE_UNCONFIRMED",
        409,
      );
    }
    // 显式源状态 CAS：已取消 / 已确认并交给派发的 run 不能被拉回 GENERATING。
    // 与取消并发时，取消先提交则这里 count=0、整个事务回滚，不会留下新帧。
    const reopened = await tx.storyboardRun.updateMany({
      where: {
        id: existing.storyboardRunId,
        userId: input.userId,
        status: {
          in: [
            StoryboardRunStatus.GENERATING,
            StoryboardRunStatus.AWAITING_APPROVAL,
            StoryboardRunStatus.FAILED,
          ],
        },
        dispatchReservationKey: null,
        videoBriefId: null,
      },
      data: {
        status: StoryboardRunStatus.GENERATING,
        approvedAt: null,
        approvedById: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    if (reopened.count !== 1) {
      throw new StoryboardRequestError(
        "故事板状态已变化（可能已取消或已确认），请刷新后再试。",
        "INVALID_STATE",
        409,
      );
    }
    const invalidated = await tx.storyboardFrame.updateMany({
      where: { id: existing.id, isCurrent: true },
      data: { isCurrent: false },
    });
    if (invalidated.count !== 1) {
      throw new StoryboardRequestError("故事板分镜已变化，请刷新后再试。", "INVALID_STATE", 409);
    }
    const attempt = existing.attempt + 1;
    const run = existing.storyboardRun;
    /// 导演线路的开场帧：提示词与入参都来自镜头脚本（image N 的编号写在脚本里），重做只多一行补充要求。
    const directorScript = readStoredDirectorScript(run.visualReference);
    if (directorScript) {
      if (sourceAssets.length > 0) {
        throw new StoryboardRequestError(
          "这一轮的镜头脚本是按原来的商品图写的，开场帧不能单独换图。想换商品图，请修改创作方向重新开始一轮。",
          "VALIDATION_FAILED",
        );
      }
      const opening = directorOpeningFrame(directorScript.job);
      const direction = storyboardUserDirectionLine(input.promptOverride);
      return tx.storyboardFrame.create({
        data: {
          storyboardRunId: existing.storyboardRunId,
          ordinal: existing.ordinal,
          attempt,
          isCurrent: true,
          beat: existing.beat,
          prompt: fitStoryboardFramePrompt(direction ? `${opening.prompt}\n\n${direction}` : opening.prompt),
          inputImageUrls: opening.inputImageUrls,
          providerRequestKey: frameRequestKey(existing.storyboardRunId, existing.ordinal, attempt),
        },
      });
    }
    /// 入参与 REFERENCE ROLES 在建帧时一次算定并落帧级列，提交时原样使用（submitStoryboardFrame）。
    const inputs = await composeRunFrameInputImages({
      run,
      frameId: existing.id,
      ordinal: existing.ordinal,
      productImages: sourceAssets.length ? sourceAssets.map((asset) => asset.url) : run.inputImageUrls ?? [],
      max: STORYBOARD_FRAME_INPUT_IMAGES_DEFAULT_MAX,
      client: tx,
    });
    return tx.storyboardFrame.create({
      data: {
        storyboardRunId: existing.storyboardRunId,
        ordinal: existing.ordinal,
        attempt,
        isCurrent: true,
        beat: existing.beat,
        /// 从 plan 重建，不在旧提示词后累加：多次重做的提示词长度不增长，旧的补充要求不残留。
        prompt: buildRegeneratedStoryboardFramePrompt({
          /// 沿用这一帧建 run 时写的故事（10-29 起是英文版），旧帧没有这一行才回到原话
          story: readStoryContextFromFramePrompt(existing.prompt) ?? run.sourcePrompt ?? "",
          durationSec: run.durationSec,
          aspectRatio: run.aspectRatio,
          ordinal: existing.ordinal,
          beat: existing.beat,
          shotCard: readShotCardFromFramePrompt(existing.prompt),
          inputs,
          direction: input.promptOverride,
        }),
        inputAssetIds: sourceAssets.map((asset) => asset.id),
        inputImageUrls: inputs.map((image) => image.url),
        providerRequestKey: frameRequestKey(existing.storyboardRunId, existing.ordinal, attempt),
      },
    });
  }).catch(async (error: unknown) => {
    /// 一张都没去画（已取消、重做到顶、刚被别处改过）：大家合用的出图名额还回去
    await slots?.giveBackSharedFrames();
    throw error;
  });
  await submitStoryboardFrame(created.id);
  const run = await findRun(input.runId, input.userId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  return storyboardRunView(run);
}

export async function approveStoryboard(input: {
  userId: string;
  runId: string;
  /// 几张开场画面里选的是哪一张（帧 id）。不传 = 序号最靠前的那张画好的；只有一张的轮次不看这一项。
  frameId?: string | null;
}): Promise<StoryboardRunView> {
  const run = await findRun(input.runId, input.userId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  if (run.status === StoryboardRunStatus.CANCELLED) {
    throw new StoryboardRequestError(
      "这一轮故事板已取消，不能再确认。请修改创作方向后开始新的一轮。",
      "STORYBOARD_CANCELLED",
      409,
    );
  }
  if (isOpeningCandidateRun(run)) return approveOpeningCandidate(run, input);
  const expected = expectedStoryboardFrameCount(run);
  if (
    run.approvalPolicy !== StoryboardApprovalPolicy.MANUAL ||
    run.status !== StoryboardRunStatus.AWAITING_APPROVAL ||
    run.frames.length !== expected ||
    !run.frames.every((frame) => frame.status === StoryboardFrameStatus.SUCCEEDED)
  ) {
    throw new StoryboardRequestError("故事板尚未全部完成，暂时不能确认。", "INVALID_STATE", 409, {
      reason: run.status === StoryboardRunStatus.GENERATING ? "STORYBOARD_INCOMPLETE" : undefined,
    });
  }
  const approved = await db.storyboardRun.updateMany({
    where: {
      id: run.id,
      userId: input.userId,
      status: StoryboardRunStatus.AWAITING_APPROVAL,
      approvalPolicy: StoryboardApprovalPolicy.MANUAL,
    },
    data: {
      status: StoryboardRunStatus.APPROVED,
      approvedAt: new Date(),
      approvedById: input.userId,
    },
  });
  if (approved.count !== 1) throw new StoryboardRequestError("故事板状态已变化。", "INVALID_STATE", 409);
  return storyboardRunView((await findRun(run.id, input.userId))!);
}

/**
 * 候选轮的确认：商家在几张开场画面里选一张开拍。
 *
 * 有一张画好了就能选（另一张还在画、或失败了都不用等）。选定的同时把没选的那几张退出当前帧（isCurrent=false），
 * 并把脚本记录里的候选张数改回 1——之后这一轮和「只出一张」的轮次完全一样，派发、合成、成品库都不用知道有过候选。
 * 没选的那张如果还在画，供应商那边照常画完、点数照扣，我们不再去取它。
 */
async function approveOpeningCandidate(
  run: StoryboardRunRecord,
  input: { userId: string; frameId?: string | null },
): Promise<StoryboardRunView> {
  const openStatuses = [StoryboardRunStatus.GENERATING, StoryboardRunStatus.AWAITING_APPROVAL];
  if (
    run.approvalPolicy !== StoryboardApprovalPolicy.MANUAL ||
    !openStatuses.some((status) => status === run.status)
  ) {
    throw new StoryboardRequestError("故事板状态已变化，请刷新后再试。", "INVALID_STATE", 409);
  }
  const drawn = run.frames.filter(
    (frame) => frame.status === StoryboardFrameStatus.SUCCEEDED && Boolean(frame.outputAsset?.url),
  );
  const chosen = input.frameId ? drawn.find((frame) => frame.id === input.frameId) : drawn[0];
  if (!chosen) {
    throw new StoryboardRequestError(
      input.frameId
        ? "选的这张开场画面还没画好，请等它画完，或者选另一张。"
        : "开场画面还没画好，暂时不能确认。",
      "INVALID_STATE",
      409,
      { reason: "STORYBOARD_INCOMPLETE" },
    );
  }
  const stored =
    run.visualReference && typeof run.visualReference === "object" && !Array.isArray(run.visualReference)
      ? (run.visualReference as Record<string, unknown>)
      : {};
  await db.$transaction(async (tx) => {
    const approved = await tx.storyboardRun.updateMany({
      where: {
        id: run.id,
        userId: input.userId,
        status: { in: openStatuses },
        approvalPolicy: StoryboardApprovalPolicy.MANUAL,
        /// 下面要把整份脚本记录写回去：刚被改过台词的话（editStoryboardLines）不能拿旧的盖掉
        visualReference: { equals: run.visualReference as Prisma.InputJsonValue },
      },
      data: {
        status: StoryboardRunStatus.APPROVED,
        approvedAt: new Date(),
        approvedById: input.userId,
        errorCode: null,
        errorMessage: null,
        visualReference: {
          ...stored,
          openingCandidates: 1,
          chosenOpeningOrdinal: chosen.ordinal,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    if (approved.count !== 1) throw new StoryboardRequestError("故事板状态已变化。", "INVALID_STATE", 409);
    /// 选的那张必须此刻仍是当前帧、仍是画好的（和「重做这一帧」并发时，重做先提交则这里对不上、整笔回滚）
    const kept = await tx.storyboardFrame.count({
      where: { id: chosen.id, storyboardRunId: run.id, isCurrent: true, status: StoryboardFrameStatus.SUCCEEDED },
    });
    if (kept !== 1) {
      throw new StoryboardRequestError("选的这张开场画面刚被重做了，请刷新后再选。", "INVALID_STATE", 409);
    }
    await tx.storyboardFrame.updateMany({
      where: { storyboardRunId: run.id, isCurrent: true, id: { not: chosen.id } },
      data: { isCurrent: false },
    });
  });
  console.log(`[director-line] storyboard ${run.id}: opening candidate ${chosen.ordinal + 1} chosen`);
  return storyboardRunView((await findRun(run.id, input.userId))!);
}

const LINE_EDIT_REFUSAL = {
  LINE_TEXT_INVALID: "台词不能空着，也不能带双引号或换行。",
  LINE_TOO_LONG: "这句在这个镜头里说不完，请短一点。",
  NOT_FOUND: "要改的那句台词不在这份脚本里，请刷新后再试。",
} as const;

/**
 * 选定开场画面之前改台词：只换脚本里那几句的字，画面不重画，出片提示词、念稿和字幕跟着一起变。
 * 写的时候核对脚本还是读到的那一份、这一轮还没选定：和选画面、另一个页面的修改撞上时后到的那一个不生效，不会互相覆盖。
 */
export async function editStoryboardLines(input: {
  userId: string;
  runId: string;
  lines: readonly DirectorLineEdit[];
}): Promise<StoryboardRunView> {
  const run = await findRun(input.runId, input.userId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  if (run.status === StoryboardRunStatus.CANCELLED) {
    throw new StoryboardRequestError("这一轮故事板已取消，不能再改台词。", "STORYBOARD_CANCELLED", 409);
  }
  if (!storyboardRunView(run).canEditLines) {
    throw new StoryboardRequestError("开场画面已经选定，台词不能再改了。", "INVALID_STATE", 409);
  }
  const edited = replaceDirectorLines(run.visualReference as Record<string, unknown>, input.lines);
  if (!edited.ok) {
    const { reason, shot, line } = edited;
    throw new StoryboardRequestError(LINE_EDIT_REFUSAL[reason], "VALIDATION_FAILED", 400, { reason, shot, line });
  }
  const saved = await db.storyboardRun.updateMany({
    where: {
      id: run.id,
      userId: input.userId,
      status: { in: [StoryboardRunStatus.GENERATING, StoryboardRunStatus.AWAITING_APPROVAL] },
      approvedAt: null,
      dispatchReservationKey: null,
      videoBriefId: null,
      videoJobId: null,
      visualReference: { equals: run.visualReference as Prisma.InputJsonValue },
    },
    data: { visualReference: edited.stored as Prisma.InputJsonValue },
  });
  if (saved.count !== 1) {
    throw new StoryboardRequestError("脚本刚刚变了，请再试一次。", "STATE_CHANGED", 409);
  }
  return storyboardRunView((await findRun(run.id, input.userId))!);
}

export async function getApprovedStoryboardVideoReferences(input: {
  userId: string;
  runId: string;
}): Promise<string[]> {
  const run = await findRun(input.runId, input.userId);
  if (!run || run.status !== StoryboardRunStatus.APPROVED) {
    throw new StoryboardRequestError("请先完成并确认故事板。", "STORYBOARD_NOT_APPROVED", 409);
  }
  const refs = run.frames
    .filter((frame) =>
      frame.status === StoryboardFrameStatus.SUCCEEDED &&
      frame.outputAsset?.userId === input.userId,
    )
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((frame) => frame.outputAsset?.url)
    .filter((url): url is string => Boolean(url));
  if (refs.length !== expectedStoryboardFrameCount(run)) {
    throw new StoryboardRequestError("故事板图片不完整。", "STORYBOARD_INCOMPLETE", 409);
  }
  return refs;
}

export async function attachStoryboardToVideoBrief(input: {
  userId: string;
  runId: string;
  briefId: string;
}): Promise<void> {
  const refs = await getApprovedStoryboardVideoReferences(input);
  await db.$transaction(async (tx) => {
    const brief = await tx.videoBrief.findFirst({
      where: {
        id: input.briefId,
        contentAngle: { round: { deliveryOrder: { createdById: input.userId } } },
      },
      select: { id: true },
    });
    if (!brief) throw new StoryboardRequestError("视频项目不存在。", "NOT_FOUND", 404);
    const attached = await tx.storyboardRun.updateMany({
      where: {
        id: input.runId,
        userId: input.userId,
        status: StoryboardRunStatus.APPROVED,
        OR: [{ videoBriefId: null }, { videoBriefId: input.briefId }],
      },
      data: { videoBriefId: input.briefId },
    });
    if (attached.count !== 1) {
      throw new StoryboardRequestError("故事板已用于另一支视频。", "INVALID_STATE", 409);
    }
    await tx.videoBrief.update({
      where: { id: input.briefId },
      data: { referenceImageUrls: refs },
    });
  });
}

export async function attachStoryboardToVideoJob(input: {
  userId: string;
  runId: string;
  videoJobId: string;
}): Promise<void> {
  const attached = await db.storyboardRun.updateMany({
    where: {
      id: input.runId,
      userId: input.userId,
      // 已取消的 run 不能再挂到任务上（取消会解绑并改写幂等键，正常不会走到这里）。
      status: { not: StoryboardRunStatus.CANCELLED },
      OR: [{ videoJobId: null }, { videoJobId: input.videoJobId }],
    },
    data: { videoJobId: input.videoJobId },
  });
  if (attached.count !== 1) {
    throw new StoryboardRequestError(
      "故事板已用于另一条批量视频。",
      "INVALID_STATE",
      409,
    );
  }
}

export async function requireApprovedStoryboardForVideoJob(
  videoJobId: string,
): Promise<string[]> {
  const run = await db.storyboardRun.findUnique({
    where: { videoJobId },
    include: storyboardInclude,
  });
  if (!run || run.status !== StoryboardRunStatus.APPROVED) {
    throw new StoryboardRequestError(
      "批量视频生成前必须完成故事板。",
      "STORYBOARD_NOT_APPROVED",
      409,
    );
  }
  const refs = run.frames
    .filter(
      (frame) =>
        frame.status === StoryboardFrameStatus.SUCCEEDED &&
        frame.outputAsset?.userId === run.userId,
    )
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((frame) => frame.outputAsset?.url)
    .filter((url): url is string => Boolean(url));
  if (refs.length !== expectedStoryboardFrameCount(run)) {
    throw new StoryboardRequestError(
      "批量故事板图片不完整。",
      "STORYBOARD_INCOMPLETE",
      409,
    );
  }
  return refs;
}

async function loadApprovedStoryboardForBrief(briefId: string): Promise<{
  run: StoryboardRunRecord;
  frameUrls: string[];
}> {
  const run = await db.storyboardRun.findUnique({
    where: { videoBriefId: briefId },
    include: storyboardInclude,
  });
  if (!run || run.status !== StoryboardRunStatus.APPROVED) {
    throw new StoryboardRequestError("视频生成前必须确认故事板。", "STORYBOARD_NOT_APPROVED", 409);
  }
  const refs = run.frames
    .filter((frame) =>
      frame.status === StoryboardFrameStatus.SUCCEEDED &&
      frame.outputAsset?.userId === run.userId,
    )
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((frame) => frame.outputAsset?.url)
    .filter((url): url is string => Boolean(url));
  if (refs.length !== expectedStoryboardFrameCount(run)) {
    throw new StoryboardRequestError("故事板图片不完整。", "STORYBOARD_INCOMPLETE", 409);
  }
  return { run, frameUrls: refs };
}

export async function requireApprovedStoryboardForBrief(
  briefId: string,
): Promise<string[]> {
  return (await loadApprovedStoryboardForBrief(briefId)).frameUrls;
}

/// 单条视频随每段下发的参考图上限（线路未知 / 历史行的缺省）：Omni-Reference 最多 9 张，留 1 张余量。
export const SINGLE_VIDEO_REFERENCE_IMAGE_LIMIT = 8;

/**
 * P02-F2 · 参考图上限按线路适配器取：Shuyu（buddy）按 E1 实测的视频档 input_images_max = 9 给满
 * （适配器提交前还会按选中套餐的上限截断，从队尾的帧开始丢，实拍不受影响）；其它适配器与
 * 历史行沿用 8。首派把它写进 directorPlan.referenceLayout.limit，重试 / 重做按同一个数对齐。
 */
export function singleVideoReferenceImageLimitForAdapter(
  adapter: VideoProviderAdapterSnapshot | null | undefined,
): number {
  if (adapter === "shuyu") return SHUYU_MAX_REFERENCE_IMAGES;
  return SINGLE_VIDEO_REFERENCE_IMAGE_LIMIT;
}

/**
 * 单条视频的参考图编排：商家实拍在前、故事板帧在后（去重），按上限截断。
 *
 * 此前单条路径用故事板帧整体覆盖了原图，视频模型从头到尾看不到商家实拍，
 * 产品细节只能靠 AI 帧转述而漂移。实拍锚产品外观、故事板帧锚镜头连续性，
 * 两者都要：帧之外的位置是「上限 − 帧数」个（至少 1 张），保证在常规上限内
 * 故事板帧不被挤掉；供应商侧若再按套餐上限截断，也是从队尾（帧）开始丢。
 *
 * P02-F(s) 起按角色分组，顺序 实拍 → 切片 → 主播 → 帧（切片在 P02-E 之前恒为空）。帧之外的位置先给
 * 实拍保底 min(实拍数, 2)，再给主播 1 张（首张 = 主播，其余角度只进故事板首帧），再给切片，余下补实拍。
 * 没有切片与主播时与分组前逐张一致。
 */
export const SINGLE_VIDEO_GUARANTEED_PRODUCT_PHOTOS = 2;

export interface SingleVideoReferenceGroups {
  references: string[];
  productPhotoCount: number;
  anchorCount: number;
  personCount: number;
  frameCount: number;
}

export function composeSingleVideoReferenceGroups(input: {
  productImageUrls: readonly string[];
  anchorCutoutUrls?: readonly string[];
  personUrls?: readonly string[];
  storyboardFrameUrls: readonly string[];
  limit?: number;
}): SingleVideoReferenceGroups {
  const limit = Math.max(1, input.limit ?? SINGLE_VIDEO_REFERENCE_IMAGE_LIMIT);
  const taken = new Set<string>();
  const unique = (urls: readonly string[] | undefined) => {
    const out = [...new Set((urls ?? []).filter(Boolean))].filter((url) => !taken.has(url));
    out.forEach((url) => taken.add(url));
    return out;
  };
  const frames = unique(input.storyboardFrameUrls);
  const photos = unique(input.productImageUrls);
  const cutouts = unique(input.anchorCutoutUrls);
  const persons = unique(input.personUrls);
  let slots = Math.max(1, limit - frames.length);
  const guaranteedPhotos = photos.slice(0, Math.min(photos.length, SINGLE_VIDEO_GUARANTEED_PRODUCT_PHOTOS, slots));
  slots -= guaranteedPhotos.length;
  const person = persons.length > 0 && slots > 0 ? [persons[0]] : [];
  slots -= person.length;
  const pickedCutouts = cutouts.slice(0, Math.max(0, slots));
  slots -= pickedCutouts.length;
  const pickedPhotos = photos.slice(0, guaranteedPhotos.length + Math.max(0, slots));
  /// 只有帧数 ≥ 上限时这里才会截掉队尾的帧；张数按截断后的真实列表数。
  const references = [...pickedPhotos, ...pickedCutouts, ...person, ...frames].slice(0, limit);
  const count = (group: readonly string[]) => references.filter((url) => group.includes(url)).length;
  return {
    references,
    productPhotoCount: count(pickedPhotos),
    anchorCount: count(pickedCutouts),
    personCount: count(person),
    frameCount: count(frames),
  };
}

export function composeSingleVideoReferenceImages(
  input: Parameters<typeof composeSingleVideoReferenceGroups>[0],
): string[] {
  return composeSingleVideoReferenceGroups(input).references;
}

/**
 * 派发单条视频前取参考图：故事板必须已确认且完整；实拍取自这轮故事板的
 * 源图（就是商家上传、用来出故事板的那几张产品照片）。
 */
export async function requireApprovedStoryboardVideoReferencesForBrief(
  briefId: string,
): Promise<string[]> {
  return (await requireApprovedStoryboardVideoInputsForBrief(briefId)).references;
}

export interface StoryboardVideoInputs extends SingleVideoReferenceGroups {
  story: string;
  beats: string[];
  /// 与 beats 对齐的镜头卡正文（从帧提示词读回）；旧 run 全为 null。
  shotCards: Array<string | null>;
  totalDurationSec: number;
  aspectRatio: string;
}


/**
 * 派发视频前读回这轮故事板的视觉盘点。写它的那次合并看图调用（STORYBOARD_DIRECTION）2026-11-16 删了，
 * 新建的故事板不再有这一列的值；开关开着那几天建的旧故事板上还存着，所以读的这一头留着。
 * 只读本人的 run；没有、形状不对、读库失败都返回 null——调用方照旧现看一遍图，绝不因此挡住派发。
 */
export async function readStoryboardVisualReferenceForUser(
  userId: string,
  runId: unknown,
): Promise<VisualReferenceAnalysis | null> {
  if (typeof runId !== "string" || runId.length === 0 || runId.length > 200) return null;
  try {
    const run = await db.storyboardRun.findFirst({
      where: { id: runId, userId },
      select: { visualReference: true },
    });
    return readStoredVisualReference(run?.visualReference);
  } catch (error) {
    console.warn("[storyboard] could not read the stored visual reference (will analyze again):", (error as Error).message);
    return null;
  }
}

/**
 * 派发视频前读回这轮故事板的镜头脚本（导演线路才有）。只读本人的 run；不是导演线路、读不懂、读库失败都返回 null——
 * 调用方就按老的故事板线路出片。
 */
export async function readStoryboardDirectorScriptForUser(
  userId: string,
  runId: unknown,
): Promise<StoredDirectorScript | null> {
  if (typeof runId !== "string" || runId.length === 0 || runId.length > 200) return null;
  try {
    const run = await db.storyboardRun.findFirst({
      where: { id: runId, userId },
      select: { visualReference: true },
    });
    return readStoredDirectorScript(run?.visualReference);
  } catch (error) {
    console.warn("[storyboard] could not read the stored director script:", (error as Error).message);
    return null;
  }
}

/**
 * 派发单条视频需要的故事板全部输入：参考图（实拍 → 切片 → 主播 → 帧）+ 各组张数 + 商家原话 + 各帧节奏。
 * 视频提示词据此改写成「按已确认故事板拍」（storyboard-beats.groundSegmentPromptInStoryboard）。
 *
 * 按列切分（P02-F(s)）：实拍 = inputImageUrls，切片 = anchorCutoutUrls，主播 = personAssetIds 按本人素材解析。
 * `includeAnchorAndPersonReferences` 默认 false：不把 anchorCount / personCount 传给 grounding 的调用方
 * 打开它会让帧序号错位。单条派发（P02-F(v)）已打开并传张数。关着时两组恒为 0、不查主播素材。
 */
export async function requireApprovedStoryboardVideoInputsForBrief(
  briefId: string,
  options: {
    includeAnchorAndPersonReferences?: boolean;
    limit?: number;
    /// 首帧版（Shuyu 单段，10-29）：帧组只带开场的第一张，后面的剧情交给提示词时间线；参考图顺序约定不变
    openingFrameOnly?: boolean;
  } = {},
): Promise<StoryboardVideoInputs> {
  const { run, frameUrls } = await loadApprovedStoryboardForBrief(briefId);
  const grouped = options.includeAnchorAndPersonReferences === true;
  const personUrls = grouped
    ? (await resolveStoryboardPersonImages(run.userId, run.personAssetIds ?? [])).map((asset) => asset.url)
    : [];
  const groups = composeSingleVideoReferenceGroups({
    productImageUrls: run.inputImageUrls,
    anchorCutoutUrls: grouped ? run.anchorCutoutUrls ?? [] : [],
    personUrls,
    storyboardFrameUrls: options.openingFrameOnly ? frameUrls.slice(0, 1) : frameUrls,
    limit: options.limit,
  });
  const approvedFrames = run.frames
    .filter((frame) => frame.isCurrent !== false && frame.status === StoryboardFrameStatus.SUCCEEDED)
    .sort((a, b) => a.ordinal - b.ordinal);
  return {
    ...groups,
    /// 视频提示词全程英文（10-29）：读回建 run 时写进帧提示词的英文故事；旧 run 没有英文版就用原话
    story: readStoryContextFromFramePrompt(approvedFrames[0]?.prompt) ?? run.sourcePrompt,
    beats: approvedFrames.map((frame) => frame.beat),
    shotCards: approvedFrames.map((frame) => readShotCardFromFramePrompt(frame.prompt)),
    totalDurationSec: run.durationSec,
    aspectRatio: run.aspectRatio,
  };
}

/// 一轮轮询先捞多少条候选再按「最久没看过」排：卡住的画面 45 分钟就到期离队，积不到这么多
const STORYBOARD_POLL_CANDIDATES = 200;

export async function pollPendingStoryboardRuns(limit = 10): Promise<number> {
  const runs = await db.storyboardRun.findMany({
    where: {
      OR: [
        // 停用账号不再推进：GENERATING / FAILED 复活两路都排除停用用户；
        // 下面 CANCELLED 一路不过滤——停用时已取消的轮次仍要收回已付费的帧。
        { status: StoryboardRunStatus.GENERATING, owner: { disabledAt: null } },
        // FAILED 但存在「任务号已知的 ACK_UNKNOWN 帧」的 run 可以按真实状态
        // 复活，必须持续对账；其余 FAILED run 没有可查的事实，不进队列。
        {
          status: StoryboardRunStatus.FAILED,
          owner: { disabledAt: null },
          frames: {
            some: {
              isCurrent: true,
              status: StoryboardFrameStatus.FAILED,
              submissionState: ProviderSubmissionState.ACK_UNKNOWN,
              externalTaskId: { not: null },
            },
          },
        },
        // 已取消的一轮：不再出新帧，但已提交（可能已计费）的帧要继续对账，
        // 把付过钱的素材收回来；全部帧终态后自然退出这个队列。
        {
          status: StoryboardRunStatus.CANCELLED,
          frames: {
            some: {
              isCurrent: true,
              OR: [
                { status: StoryboardFrameStatus.PROCESSING },
                {
                  status: StoryboardFrameStatus.FAILED,
                  submissionState: ProviderSubmissionState.ACK_UNKNOWN,
                  externalTaskId: { not: null },
                },
              ],
            },
          },
        },
      ],
    },
    orderBy: { updatedAt: "asc" },
    take: STORYBOARD_POLL_CANDIDATES,
    select: {
      id: true,
      frames: {
        /// 只数还要去看的画面：已经判了没画成的那张，「上次看过」停在失败那一刻，算进来这一轮就会一直排在最前
        where: {
          isCurrent: true,
          OR: [
            { status: { in: [StoryboardFrameStatus.QUEUED, StoryboardFrameStatus.PROCESSING] } },
            { submissionState: ProviderSubmissionState.ACK_UNKNOWN, externalTaskId: { not: null } },
          ],
        },
        select: { lastCheckedAt: true, submittedAt: true, createdAt: true },
      },
    },
  });
  /// 最久没看过的先看。只按 run 的更新时间排的话，查一次动的是帧、不是 run：最老的那几轮会永远排在前面，
  /// 它们一旦卡住，后来的轮次在后台就再也轮不到。画面都好了、只差把这一轮记成画好的排最前。
  const lastSeen = (run: (typeof runs)[number]) =>
    run.frames.length === 0
      ? 0
      : Math.min(...run.frames.map((frame) => (frame.lastCheckedAt ?? frame.submittedAt ?? frame.createdAt).getTime()));
  const due = [...runs]
    .sort((left, right) => lastSeen(left) - lastSeen(right))
    .slice(0, Math.max(1, Math.min(limit, 50)));
  let polled = 0;
  for (const run of due) {
    try {
      await reconcileStoryboardRun(run.id);
      polled += 1;
    } catch (error) {
      console.error("[storyboards] reconcile failed", {
        runId: run.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  await retryAckUnknownSingleStoryboardFrames().catch((error) => {
    console.warn("[storyboards] ack-unknown auto retry failed", error instanceof Error ? error.message : String(error));
  });
  return polled;
}

/// 单条故事板里「提交确认未知、且没有任务号」的帧自动重投的上限（只重投一次）。
const SINGLE_ACK_UNKNOWN_AUTO_RETRY_BELOW_ATTEMPT = 2;
const SINGLE_ACK_UNKNOWN_AUTO_RETRY_WINDOW_MS = 30 * 60_000;
const SINGLE_ACK_UNKNOWN_AUTO_RETRY_RUN_STATUSES: StoryboardRunStatus[] = [
  StoryboardRunStatus.GENERATING,
  StoryboardRunStatus.FAILED,
];

/**
 * 单条故事板：无任务号的 ACK_UNKNOWN 帧自动按新 attempt 重投一次。
 *
 * 1025 真机验收：这类帧的文案写着「系统会自动按新尝试重新生成这一帧」，批量路径确实会
 * 重投（retryRecoverableBatchFrames），单条路径却没人重投——故事板停在 FAILED，
 * 客户只能自己发现并点「重做这一帧」。当天约 30 帧里出现 2 次，值得自动兑现。
 * 只碰本人未取消、未确认派发的单条轮次；重投仍走 regenerateStoryboardFrame 的全部闸门。
 */
export async function retryAckUnknownSingleStoryboardFrames(limit = 5, now = new Date()): Promise<number> {
  const frames = await db.storyboardFrame.findMany({
    where: {
      isCurrent: true,
      status: StoryboardFrameStatus.FAILED,
      submissionState: ProviderSubmissionState.ACK_UNKNOWN,
      externalTaskId: null,
      attempt: { lt: SINGLE_ACK_UNKNOWN_AUTO_RETRY_BELOW_ATTEMPT },
      /// 只救刚失败的（客户还在页面上）：几个月前放弃的旧轮次不去复活、不花钱（1025 首跑踩过）
      completedAt: { gte: new Date(now.getTime() - SINGLE_ACK_UNKNOWN_AUTO_RETRY_WINDOW_MS) },
      storyboardRun: {
        purpose: "single-video-storyboard",
        status: { in: SINGLE_ACK_UNKNOWN_AUTO_RETRY_RUN_STATUSES },
        videoBriefId: null,
        dispatchReservationKey: null,
        owner: { disabledAt: null },
      },
    },
    select: { id: true, storyboardRunId: true, storyboardRun: { select: { userId: true } } },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });
  let retried = 0;
  for (const frame of frames) {
    try {
      await regenerateStoryboardFrame({
        userId: frame.storyboardRun.userId,
        runId: frame.storyboardRunId,
        frameId: frame.id,
      });
      retried += 1;
    } catch (error) {
      console.warn(JSON.stringify({
        evt: "single_frame_ack_unknown_retry_failed",
        runId: frame.storyboardRunId,
        frameId: frame.id,
        error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
      }));
    }
  }
  return retried;
}

/// 取消后改写的幂等键：同一个键再提交得到全新的一轮，而不是回放已取消的这条。
function storyboardTombstoneKey(runId: string, idempotencyKey: string): string {
  return `cancelled:${runId}:${idempotencyKey}`;
}

/**
 * 真取消一条故事板（铁律 §4.7：每一轮任务都必须可取消，取消清幂等键、保留素材）。
 *
 * - 只取消 GENERATING / AWAITING_APPROVAL，且不能有派发预留或已挂 brief
 *   （那说明视频已经在提交，取消故事板会把已付费的视频任务悬空）。
 * - 还没提交的 QUEUED 帧在同一事务里落成「未提交」终态，永远不会再被提交；
 * - 已提交（SUBMITTING / ACCEPTED）与任务号已知的 ACK_UNKNOWN 帧原样保留：
 *   它们可能已经计费，pollPendingStoryboardRuns 会继续对账，把素材收回来；
 * - 幂等键改写成墓碑值，解绑 brief / 批量任务 / 派发预留；已出的分镜图不动。
 *
 * 所有写入都带源状态 CAS：与出帧、确认、重做、派发预留并发时谁先提交谁赢，
 * 不会互相覆盖。返回本次是否真的把这条 run 改成了 CANCELLED。
 */
async function cancelStoryboardRunRecord(
  run: { id: string; userId: string; idempotencyKey: string },
  reason: "user" | "batch" | "account_disabled",
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const now = new Date();
    const cancelled = await tx.storyboardRun.updateMany({
      where: {
        id: run.id,
        userId: run.userId,
        idempotencyKey: run.idempotencyKey,
        status: { in: CANCELLABLE_STORYBOARD_STATUSES },
        dispatchReservationKey: null,
        videoBriefId: null,
        // 用户取消只针对单条故事板；批量任务上的 run 只能随批次一起取消。
        ...(reason === "user" ? { videoJobId: null } : {}),
      },
      data: {
        status: StoryboardRunStatus.CANCELLED,
        idempotencyKey: storyboardTombstoneKey(run.id, run.idempotencyKey),
        videoBriefId: null,
        videoJobId: null,
        dispatchReservationKey: null,
        approvedAt: null,
        approvedById: null,
        errorCode: "RUN_CANCELLED",
        errorMessage:
          reason === "batch"
            ? "所属批量任务已取消，这一轮故事板随之停止；已生成的分镜图保留。"
            : "已取消这一轮故事板；已生成的分镜图保留，不会再提交新的分镜。",
      },
    });
    if (cancelled.count !== 1) return false;
    await tx.storyboardFrame.updateMany({
      where: {
        storyboardRunId: run.id,
        isCurrent: true,
        status: StoryboardFrameStatus.QUEUED,
        submissionState: ProviderSubmissionState.NOT_STARTED,
      },
      data: {
        status: StoryboardFrameStatus.FAILED,
        completedAt: now,
        errorCode: "RUN_CANCELLED",
        errorMessage: STORYBOARD_CANCELLED_FRAME_MESSAGE,
      },
    });
    return true;
  });
}

function assertStoryboardRunCancellable(run: {
  status: StoryboardRunStatus;
  dispatchReservationKey: string | null;
  videoBriefId: string | null;
  videoJobId: string | null;
}): void {
  if (run.dispatchReservationKey || run.videoBriefId) {
    throw new StoryboardRequestError(
      "这一轮故事板已经交给视频生成，不能再取消故事板。请到成品库查看这条视频的进度。",
      "STORYBOARD_IN_DISPATCH",
      409,
    );
  }
  if (run.videoJobId) {
    // 单独取消批量任务上的故事板，批次下一拍会按同一任务重建新故事板、重复出图。
    throw new StoryboardRequestError(
      "这是批量视频的故事板，请在批次页取消对应的视频，故事板会一起停止。",
      "STORYBOARD_IN_BATCH",
      409,
    );
  }
  if (!CANCELLABLE_STORYBOARD_STATUSES.includes(run.status)) {
    throw new StoryboardRequestError("这一轮故事板已经结束，不会再产生出图费用。", "INVALID_STATE", 409);
  }
}

/**
 * 用户取消自己的一轮故事板。重复取消幂等：已取消的直接返回当前视图。
 */
export async function cancelStoryboardRun(
  runId: string,
  userId: string,
): Promise<StoryboardRunView> {
  const run = await findRun(runId, userId);
  if (!run) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  if (run.status === StoryboardRunStatus.CANCELLED) return storyboardRunView(run);
  assertStoryboardRunCancellable(run);
  const cancelled = await cancelStoryboardRunRecord(run, "user");
  const latest = await findRun(run.id, userId);
  if (!latest) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  if (!cancelled && latest.status !== StoryboardRunStatus.CANCELLED) {
    // 读与写之间状态变了（刚出完帧被确认、刚开始派发）：按最新事实给人话。
    assertStoryboardRunCancellable(latest);
    // 仍可取消却没取消成（瞬时竞争）：明确告诉调用方「没取消」，不能当作已结束。
    throw new StoryboardRequestError("故事板状态刚刚变化，请再点一次取消。", "STATE_CHANGED", 409);
  }
  return storyboardRunView(latest);
}

/**
 * 取消一次还没拿到故事板的提交（页面手上只有那把幂等键）。脚本还在写，就在登记上记一笔，写完的那一边看到便不去画画面；
 * 刚好已经建好了，就取消那一轮。先记再看：两边同时走到这里，也总有一边看得见对方。两样都没有 → false。
 */
export async function cancelStoryboardSubmission(userId: string, idempotencyKey: string): Promise<boolean> {
  const writing = await cancelStoryboardWriting(userId, idempotencyKey);
  const run = await db.storyboardRun.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    select: { id: true },
  });
  if (run) await cancelStoryboardRun(run.id, userId);
  return writing || run !== null;
}

/**
 * 批量任务取消时，把挂在这些任务上、仍在出帧的故事板一起真取消
 * （QUEUED 帧不再提交，已提交的帧继续对账收回素材）。返回实际取消的条数。
 */
export async function cancelStoryboardRunsForVideoJobs(jobIds: string[]): Promise<number> {
  const ids = [...new Set(jobIds.filter(Boolean))];
  if (ids.length === 0) return 0;
  const runs = await db.storyboardRun.findMany({
    where: {
      videoJobId: { in: ids },
      status: { in: CANCELLABLE_STORYBOARD_STATUSES },
    },
    select: { id: true, userId: true, idempotencyKey: true },
  });
  let cancelled = 0;
  for (const run of runs) {
    if (await cancelStoryboardRunRecord(run, "batch")) cancelled += 1;
  }
  return cancelled;
}

/**
 * 账号停用时，把该用户仍在出帧的故事板（单条与批量）全部真取消。
 * 每条自带事务，所以必须在停用事务提交之后调用。返回实际取消的条数。
 */
export async function cancelActiveStoryboardRunsForUser(userId: string): Promise<number> {
  const runs = await db.storyboardRun.findMany({
    where: { userId, status: { in: CANCELLABLE_STORYBOARD_STATUSES } },
    select: { id: true, userId: true, idempotencyKey: true },
  });
  let cancelled = 0;
  for (const run of runs) {
    if (await cancelStoryboardRunRecord(run, "account_disabled")) cancelled += 1;
  }
  return cancelled;
}

export const __test__ = {
  __setRuntimeDependenciesForTests(
    override: Partial<StoryboardRuntimeDependencies> | null,
  ) {
    runtimeOverride = override;
  },
  submitStoryboardFrame,
  reconcileStoryboardFrame,
  advanceRun,
  requestHash,
};
