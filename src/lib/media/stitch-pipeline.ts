/**
 * 成片合成管线（C3：生产与开发只有这一套合成实现）。
 *
 * 输入：已下载到本地的片段（AI 段 / 客户上传片段 / 尾卡 / b-roll 素材 + 配音）+ 后期快照。
 * 输出：本地成片 MP4（+ 可选 SRT、缩略图），上传与落库由调用方负责。
 * 不读写数据库、不碰对象存储——/api/health/media 直接调用 composeTimeline，
 * 探针测的就是拼接器真正跑的那条路径（同一个函数、同一套滤镜与编码参数）。
 *
 * 单遍合成（2026-10-25 起）：一次 ffmpeg 调用、只编码一次画面——
 *   1. 逐段（滤镜内）：lanczos 缩放 + pad + setsar=1 + 统一帧率；按帧数精确截断
 *      （trimToFit / AI 段语音安全裁尾 / b-roll 口播时长）。音轨按实测：有声音就重采样成
 *      48k 立体声并补静音到段长，没有就补静音轨；b-roll 用配音文件替换素材原声。
 *   2. concat 滤镜把各段接起来（不落中间文件）。
 *   3. 后期：字幕 ass 烧录 + 原生音轨 / BGM 闪避混音 + 响度归一（没有口播的片先量响度，再整体抬 / 压）。
 *   4. 编码一次（CRF 18，与改造前的成片画质目标一致），再从成片抽缩略图。
 * 改造前是「逐段 ultrafast → concat 再编码 → 字幕再编码」三代转码；且 ffmpeg 6.x 不认
 * 旧滤镜里的 `[0:a?]`，主路径必然失败、回退分支把片段原生音轨（口播）换成了静音。
 *
 * 时间预算：每步超时随片长放大，但封顶在调用方给的 deadline 之内（专用函数 maxDuration
 * 300s）。预算不够开始下一步 → StitchBudgetExceededError，由调用方把任务放回 PENDING。
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PostProductionPlan } from "@/types/video-generation";
import {
  ambientLoudnessFilter,
  BGM_TRACKS,
  buildAudioFilterPlan,
  clearCaptionsForSignoff,
  isSilentTrack,
  planCaptionCues,
  renderAssCaptions,
  renderSrtCaptions,
  type CaptionTimingSource,
  type SpokenWord,
} from "@/lib/video-generation/audio-post-production";
import { measureSpeechSafeTailTrim } from "@/lib/video-generation/tail-trim";
import { aiBadgeGeometry, aiBadgeText, renderAiBadgeAss, shouldBurnAiBadge } from "@/lib/compliance/ai-generated-badge";
import {
  buildSignoffLogoFilter,
  renderSignoffAss,
  signoffActive,
  signoffAfterSpeech,
  signoffGeometry,
  signoffLogoGeometry,
  signoffLogoPlate,
  signoffWindow,
  spokenCtaForSignoff,
  type SignoffLogoGeometry,
  type SignoffLogoPlate,
} from "@/lib/video-generation/brand-signoff";
import { cornerLogoGeometry } from "@/lib/video-generation/director-plan";
import { probeMedia, runFfmpeg, type MediaProbe } from "./ffmpeg-bin";
import { pickStitchFrameRate } from "./frame-rate";
import { ensureMediaFonts } from "./media-fonts";

// ---------------------------------------------------------------------------
// 编码参数
// ---------------------------------------------------------------------------

/// 画质目标与改造前的成片一致：CRF 18。preset 用 veryfast——只编码一次之后，
/// 同 CRF 下主观画质持平、编码时间可控（本地实测见 C3 交付报告）。
export const STITCH_VIDEO_CRF = "18";
export const STITCH_X264_PRESET = "veryfast";
export const STITCH_AUDIO_RATE = 48000;
export const STITCH_AUDIO_BITRATE = "192k";

/** 关键帧最多隔两秒：拖进度条、平台二次编码都好切（x264 缺省是 250 帧，24fps 的片隔十秒）。 */
export function stitchKeyframeArgs(fps: string): string[] {
  return ["-g", String(Math.round(frameRateValue(fps) * 2))];
}

/// 片段没写颜色标准时按 BT.709 读（高清视频的惯例），成片就带上标记，平台不用猜；片段自己写了的以它为准
const ASSUME_BT709 = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"];

interface AspectDimensions {
  width: number;
  height: number;
}

const ASPECT_RESOLUTION: Record<string, AspectDimensions> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};

export function resolveAspectResolution(aspectRatio: string): AspectDimensions {
  return ASPECT_RESOLUTION[aspectRatio] ?? ASPECT_RESOLUTION["9:16"];
}

// ---------------------------------------------------------------------------
// 错误
// ---------------------------------------------------------------------------

export const STITCH_TIME_BUDGET_EXCEEDED = "STITCH_TIME_BUDGET_EXCEEDED";

/** 剩余预算不够安全地跑完下一步（或某步被预算封顶的超时杀掉）。调用方应放回 PENDING。 */
export class StitchBudgetExceededError extends Error {
  readonly code = STITCH_TIME_BUDGET_EXCEEDED;
  constructor(readonly step: string) {
    super(`${STITCH_TIME_BUDGET_EXCEEDED}: not enough function time left for ${step}`);
    this.name = "StitchBudgetExceededError";
  }
}

/** 合成输入或环境不满足、重跑也不会好的失败；code 是稳定的机器码，message 给运维看。 */
export class StitchCompositionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "StitchCompositionError";
  }
}

// ---------------------------------------------------------------------------
// 时间预算
// ---------------------------------------------------------------------------

export interface MediaBudget {
  /** epoch ms；null = 没有截止时间（只用随片长放大的单步超时兜住卡死） */
  deadlineAt: number | null;
  /** 最后一步 ffmpeg 之后要留给上传 + 落库的时间 */
  reserveMs: number;
  now: () => number;
}

export function createMediaBudget(
  opts: { deadlineAt?: number | null; reserveMs?: number; now?: () => number } = {},
): MediaBudget {
  return {
    deadlineAt: opts.deadlineAt ?? null,
    reserveMs: opts.reserveMs ?? 20_000,
    now: opts.now ?? Date.now,
  };
}

const MIN_STEP_MS = 3_000;

export type StitchStep =
  | "probe"
  | "silence"
  | "encode"
  | "thumbnail"
  | "download"
  | "broll_compose"
  | "speech_audio"
  | "loudness";

/**
 * 随片长放大的单步超时（防 ffmpeg 卡死），按 1 vCPU 函数上的最慢情况留余量。
 * 真正的上限由 deadline 封顶，见 stepTimeout。
 */
export function scaledStepTimeoutMs(step: StitchStep, mediaSec: number): number {
  const sec = Math.max(1, Number.isFinite(mediaSec) ? mediaSec : 1);
  switch (step) {
    case "probe":
      return 30_000;
    case "silence":
    case "speech_audio":
    case "loudness":
      return 15_000 + Math.round(500 * sec);
    case "encode":
    case "broll_compose":
      return 45_000 + Math.round(6_000 * sec);
    case "thumbnail":
      return 20_000;
    case "download":
      return 60_000;
  }
}

/**
 * 本步实际超时 = min(放大后的超时, deadline - now - reserve)。
 * 剩余不足 MIN_STEP_MS 直接抛预算异常（不开始注定被杀的一步）。
 */
export function stepTimeout(
  budget: MediaBudget | undefined,
  step: StitchStep,
  mediaSec: number,
): { timeoutMs: number; capped: boolean } {
  const scaled = scaledStepTimeoutMs(step, mediaSec);
  if (!budget || budget.deadlineAt === null) return { timeoutMs: scaled, capped: false };
  const available = budget.deadlineAt - budget.now() - budget.reserveMs;
  if (available < MIN_STEP_MS) throw new StitchBudgetExceededError(step);
  return available < scaled
    ? { timeoutMs: available, capped: true }
    : { timeoutMs: scaled, capped: false };
}

type ExecFailure = Error & { killed?: boolean; signal?: string | null; stderr?: string };

function stderrTail(err: unknown): string {
  const failure = err as ExecFailure;
  const source =
    typeof failure?.stderr === "string" && failure.stderr.trim()
      ? failure.stderr
      : failure instanceof Error
        ? failure.message
        : String(err);
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(" | ")
    .slice(0, 400);
}

/** 跑一步 ffmpeg：超时被预算封顶时转成 StitchBudgetExceededError（放回 PENDING 而不是判失败）。 */
export async function runStitchStep(
  args: string[],
  opts: {
    step: StitchStep;
    label: string;
    mediaSec: number;
    budget?: MediaBudget;
    maxBuffer?: number;
  },
) {
  const { timeoutMs, capped } = stepTimeout(opts.budget, opts.step, opts.mediaSec);
  try {
    return await runFfmpeg(args, {
      timeoutMs,
      maxBuffer: opts.maxBuffer ?? 1024 * 1024 * 50,
    });
  } catch (err) {
    const failure = err as ExecFailure;
    if (failure?.killed || failure?.signal === "SIGKILL" || failure?.signal === "SIGTERM") {
      if (capped) throw new StitchBudgetExceededError(opts.step);
      throw new Error(
        `ffmpeg ${opts.label} timed out after ${Math.round(timeoutMs / 1000)}s`,
      );
    }
    throw new Error(`ffmpeg ${opts.label} failed: ${stderrTail(err)}`);
  }
}

// ---------------------------------------------------------------------------
// 片段
// ---------------------------------------------------------------------------

export type TimelineClipRole =
  | "ai_generated"
  | "uploaded"
  | "end_card"
  | "broll"
  | "other";

export interface TimelineClip {
  /** 本地文件路径（已下载） */
  path: string;
  /** 期望在成片里的时长；配合 trimToFit 决定是否截断 */
  intendedDurationSec: number | null;
  trimToFit: boolean;
  role?: TimelineClipRole;
  /**
   * 请求的语音安全裁尾秒数（只给 AI 生成段：Seedance/Shuyu 常在最后一秒幻觉出
   * 假名片 / 乱码电话）。b-roll、客户上传片段、尾卡一律不传。
   */
  tailTrimSec?: number;
  /** 必须带真实音轨（b-roll 配音）；探测不到音轨直接失败，绝不交付哑片 */
  requireAudio?: boolean;
  /** 不背字幕（尾卡 / CTA 卡）：字幕窗口按实际时长自动扣掉这些片段 */
  excludeFromCaptions?: boolean;
  /** 音轨取自这个文件（b-roll 的 TTS 配音），片段自身原声丢弃 */
  audioPath?: string;
  /** 画面循环补长（b-roll 素材短于口播） */
  loopVideo?: boolean;
  /** 显式输出时长（秒）：给了就不按源时长 / 裁尾推算（b-roll 由配音时长驱动） */
  targetDurationSec?: number;
  /**
   * 计划时长（秒；legacy 段 = VideoJob.segmentDurationSec）。只给字幕用：旧数据没有持久化台词时按它
   * 切，不按裁尾后的实测。不影响裁剪（裁剪只看 intendedDurationSec + trimToFit / 裁尾）。
   */
  plannedDurationSec?: number | null;
}

export interface TimelineClipReport {
  index: number;
  role: TimelineClipRole;
  sourceDurationSec: number | null;
  durationSec: number;
  frames: number;
  hasAudio: boolean;
  tailTrimmedSec: number;
  speechLimited: boolean;
}

export async function probeClip(
  filePath: string,
  budget?: MediaBudget,
): Promise<MediaProbe> {
  const { timeoutMs } = stepTimeout(budget, "probe", 1);
  return probeMedia(filePath, { timeoutMs });
}

/** 落款上的品牌 Logo：第几路输入、摆在哪、底下垫深色还是白色、从第几秒出来。 */
interface SignoffLogoLayer {
  inputIndex: number;
  geometry: SignoffLogoGeometry;
  plate?: SignoffLogoPlate;
  startSec: number;
}

/** 看一眼 Logo 是深是浅，好挑底板。看不成就照老样子垫白色：这一步不能让成片失败。 */
async function readLogoPlate(logoPath: string, workDir: string, budget?: MediaBudget): Promise<SignoffLogoPlate> {
  const pixels = path.join(workDir, "signoff-logo.rgba");
  try {
    await runStitchStep(
      [
        "-y", "-loglevel", "error", "-i", logoPath,
        "-vf", "format=rgba,scale=256:256:force_original_aspect_ratio=decrease:flags=area",
        "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", pixels,
      ],
      { step: "probe", label: "sign-off logo", mediaSec: 1, budget },
    );
    return signoffLogoPlate(await readFile(pixels));
  } catch (error) {
    if (error instanceof StitchBudgetExceededError) throw error;
    console.warn("[stitch] sign-off logo not readable; using the light plate", error instanceof Error ? error.message : error);
    return "light";
  }
}

/**
 * 纯函数：保留时长。null = 用原长。
 *   - trimToFit：截到期望时长（下限 1s，与改造前一致）
 *   - AI 段语音安全裁尾：截到 tailKeepSec
 */
export function resolveClipKeepSec(args: {
  sourceDurationSec: number | null;
  intendedDurationSec: number | null;
  trimToFit: boolean;
  tailKeepSec: number | null;
}): number | null {
  const candidates: number[] = [];
  if (args.trimToFit && args.intendedDurationSec) {
    candidates.push(Math.max(1, args.intendedDurationSec));
  }
  if (args.tailKeepSec !== null && args.tailKeepSec > 0) {
    candidates.push(args.tailKeepSec);
  }
  if (candidates.length === 0) return null;
  const keep = Math.min(...candidates);
  if (args.sourceDurationSec !== null && keep >= args.sourceDurationSec - 0.001) {
    return null;
  }
  return Math.round(keep * 1000) / 1000;
}

/** "24" / "30000/1001" / "23.976" → 数值帧率 */
export function frameRateValue(fps: string): number {
  const fraction = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(fps.trim());
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  const value = Number(fps);
  return Number.isFinite(value) && value > 0 ? value : 30;
}

/** 纯函数：时长量化到整帧（视频按帧截断、音频按同一时长截采样，段内音画严格等长）。 */
export function quantizeToFrames(
  durationSec: number,
  fps: string,
): { frames: number; durationSec: number; samples: number } {
  const rate = frameRateValue(fps);
  const frames = Math.max(1, Math.round(durationSec * rate));
  const quantized = frames / rate;
  return {
    frames,
    durationSec: Math.round(quantized * 1_000_000) / 1_000_000,
    samples: Math.max(1, Math.round(quantized * STITCH_AUDIO_RATE)),
  };
}

// ---------------------------------------------------------------------------
// 单遍滤镜图（纯函数，可测）
// ---------------------------------------------------------------------------

export interface PlannedTimelineClip {
  /** 画面输入序号 */
  videoInput: number;
  /** 音频输入序号（null = 没有音轨，补静音） */
  audioInput: number | null;
  frames: number;
  samples: number;
}

function escapeFfmpegFilterPath(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(":", "\\:")
    .replaceAll("'", "\\'");
}

/** 把画面放进成片的画幅：等比缩放，不够的边补黑。 */
function fitFrame(width: number, height: number): string {
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`
  );
}

/**
 * 一段的音轨：统一格式 → 补静音 → 按采样数截断（没有音轨就是静音）。
 * first_pts=0：声音比画面晚开始的，前面补静音；不补的话整条声音会提前、对不上口型。
 */
function clipAudioChain(clip: PlannedTimelineClip, label: string): string {
  const cut = `atrim=end_sample=${clip.samples},asetpts=PTS-STARTPTS${label}`;
  return clip.audioInput === null
    ? `anullsrc=channel_layout=stereo:sample_rate=${STITCH_AUDIO_RATE},${cut}`
    : `[${clip.audioInput}:a:0]aresample=${STITCH_AUDIO_RATE}:async=1:first_pts=0,` +
        `aformat=sample_fmts=fltp:channel_layouts=stereo,apad,${cut}`;
}

/**
 * 纯函数：单遍合成的 filter_complex。
 *   [v_i] = 缩放/pad/setsar/帧率 → 末帧克隆兜底 → 按帧数截断
 *   [a_i] = clipAudioChain
 *   concat → [vcat][acat] → 字幕（ass）→「AI生成」角标（ass，可开关）→ 混音计划（BGM 闪避 + 响度归一）
 * 没开角标时滤镜串与之前逐字节一致。
 */
export function buildTimelineFilterGraph(args: {
  clips: PlannedTimelineClip[];
  width: number;
  height: number;
  fps: string;
  ass: { path: string; fontsDir: string } | null;
  /** 常驻「AI生成」角标（叠在字幕之后，整条成片含尾卡都有）；null / 不传 = 不烧 */
  badgeAss?: { path: string; fontsDir: string } | null;
  /** 片尾落款（品牌名 + 行动指引，只在主片段最后两秒）；null / 不传 = 不烧，滤镜串与之前逐字节一致 */
  signoffAss?: { path: string; fontsDir: string } | null;
  /** 落款上方的品牌 Logo（一路循环静帧输入）；null / 不传 = 不叠 */
  signoffLogo?: SignoffLogoLayer | null;
  /** buildAudioFilterPlan / ambientLoudnessFilter 的滤镜串（以 [acat] 为原生音轨）；null = 直接用 [acat] */
  audioPlanFilter: string | null;
  audioPlanOutput: string | null;
}): { filterComplex: string; videoLabel: string; audioLabel: string } {
  const { width, height, fps } = args;
  const parts: string[] = [];
  args.clips.forEach((clip, i) => {
    parts.push(
      `[${clip.videoInput}:v:0]${fitFrame(width, height)},fps=${fps},format=yuv420p,` +
        `tpad=stop_mode=clone:stop_duration=2,trim=end_frame=${clip.frames},setpts=PTS-STARTPTS[v${i}]`,
    );
    parts.push(clipAudioChain(clip, `[a${i}]`));
  });
  const concatInputs = args.clips.map((_, i) => `[v${i}][a${i}]`).join("");
  parts.push(`${concatInputs}concat=n=${args.clips.length}:v=1:a=1[vcat][acat]`);
  let videoLabel = "[vcat]";
  if (args.ass) {
    parts.push(
      `[vcat]ass=filename='${escapeFfmpegFilterPath(args.ass.path)}':fontsdir='${escapeFfmpegFilterPath(args.ass.fontsDir)}'[vout]`,
    );
    videoLabel = "[vout]";
  }
  if (args.badgeAss) {
    parts.push(
      `${videoLabel}ass=filename='${escapeFfmpegFilterPath(args.badgeAss.path)}':fontsdir='${escapeFfmpegFilterPath(args.badgeAss.fontsDir)}'[vbadge]`,
    );
    videoLabel = "[vbadge]";
  }
  if (args.signoffAss) {
    parts.push(
      `${videoLabel}ass=filename='${escapeFfmpegFilterPath(args.signoffAss.path)}':fontsdir='${escapeFfmpegFilterPath(args.signoffAss.fontsDir)}'[vsign]`,
    );
    videoLabel = "[vsign]";
  }
  if (args.signoffLogo) {
    parts.push(
      buildSignoffLogoFilter({
        inputIndex: args.signoffLogo.inputIndex,
        sourceLabel: videoLabel,
        outputLabel: "[vsignlogo]",
        geometry: args.signoffLogo.geometry,
        plate: args.signoffLogo.plate,
        startSec: args.signoffLogo.startSec,
      }),
    );
    videoLabel = "[vsignlogo]";
  }
  let audioLabel = "[acat]";
  if (args.audioPlanFilter && args.audioPlanOutput) {
    parts.push(args.audioPlanFilter);
    audioLabel = args.audioPlanOutput;
  }
  return { filterComplex: parts.join(";"), videoLabel, audioLabel };
}

// ---------------------------------------------------------------------------
// 缩略图（与 scripts/stitch-runner.ts 同一规则）
// ---------------------------------------------------------------------------

/** 纯函数：开场过渡之后的一帧；短片也有合法候选，长片不深 seek。 */
export function thumbnailSeekSeconds(durationSec: number | null): number {
  const safe = durationSec !== null && Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;
  return Math.min(2, Math.max(0.25, safe * 0.1));
}

/// 导演线路的片以停住的商品收尾（最后一个镜头至少两秒）：封面取离结尾这么久的一帧，落在这个镜头中间
const COVER_BEFORE_END_SEC = 1.2;

export async function extractFinalThumbnail(args: {
  videoPath: string;
  seekSec: number;
  width: number;
  height: number;
  outputPath: string;
  budget?: MediaBudget;
}): Promise<void> {
  const frame = `${fitFrame(args.width, args.height)},scale=480:-2`;
  try {
    await runStitchStep(
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        args.videoPath,
        "-ss",
        args.seekSec.toFixed(3),
        "-frames:v",
        "1",
        "-vf",
        frame,
        "-q:v",
        "2",
        args.outputPath,
      ],
      { step: "thumbnail", label: "thumbnail", mediaSec: 1, budget: args.budget },
    );
  } catch (err) {
    if (err instanceof StitchBudgetExceededError) throw err;
    /// 元数据时长不准时退到代表帧选择器，绝不在没有预览图的情况下完成
    await runStitchStep(
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        args.videoPath,
        "-vf",
        `thumbnail=30,${frame}`,
        "-frames:v",
        "1",
        "-q:v",
        "2",
        args.outputPath,
      ],
      { step: "thumbnail", label: "thumbnail fallback", mediaSec: 1, budget: args.budget },
    );
  }
}

// ---------------------------------------------------------------------------
// 整条时间线
// ---------------------------------------------------------------------------

export interface ComposeTimelineInput {
  clips: TimelineClip[];
  aspectRatio: string;
  postProduction: PostProductionPlan | null;
  /**
   * 字幕窗口（秒）。显式传入优先（品牌封装：主片时长）；不传时若有 excludeFromCaptions
   * 片段，按量化后的实际时长 = 总长 - 被排除片段时长。
   */
  captionWindowSec?: number | null;
  /**
   * P04-C：派发时持久化的各 AI 段台词（DirectorPlan.segmentPlan[].voiceoverChunk，按段序）。
   * 字幕按段窗口逐段对齐时直接用它；没有（旧计划）按各段计划时长重切。
   */
  voiceoverChunks?: ReadonlyArray<string> | null;
  /**
   * 语音识别（2026-11-10 字幕对齐）：给了，就在排字幕前把每个 AI 口播段的音轨抽出来交给它，拿每个字实际说出的时间，
   * 字幕跟着人声走（planCaptionCues 的 speechWords）。返回 null、抛错、超时都当「没拿到」，字幕照旧按字数摊——
   * 这一步永远不让合成失败。管线不认识任何供应商：识别谁来做由调用方定（生产：OpenAI，见 stitch-service）。
   */
  transcribeSpeech?: SpeechTranscriber | null;
  /** 导演线路：镜头脚本里每句台词计划的时间。没开识别、识别不到、识别的和台词对不上时，字幕按它排。 */
  scriptSpeechWords?: ReadonlyArray<SpokenWord> | null;
  /**
   * 目标平台（DeliveryOrder.targetPlatform）。竖版的字幕、落款与角标按它让开界面；抖音另外默认烧入「AI生成」角标。
   */
  platform?: string | null;
  /**
   * 片尾落款要带的品牌 Logo 的本地文件（已下载的图片）。只有落款开着、且快照里 signoff.logo 为 true 才会用；
   * 不传 / 落款没开 = 不叠。图片由调用方按成片主人取（见 stitch-composer），这里只管叠。
   */
  signoffLogoPath?: string | null;
  /** 合成之后右上角会再挂一个 Logo：它的宽高比（宽 ÷ 高）。顶部字幕从它下面排起；没有就不留地方。 */
  cornerLogoAspect?: number | null;
  /**
   * 常驻「AI生成」角标的显式开关：true / false 以它为准；不传 = 按平台与部署开关决定
   *（见 compliance/ai-generated-badge 的 shouldBurnAiBadge）。快照里 aiLabel 开着（商家自己勾的）一定烧。
   */
  aiBadge?: boolean;
  workDir: string;
  /** 强制帧率（b-roll：30）；不传 = 主片（第一段）源帧率 */
  frameRate?: string;
  budget?: MediaBudget;
  /** 每个重步骤之前调用（任务被取消 / 被清扫器收回时抛错中止） */
  checkpoint?: () => Promise<void>;
  extractThumbnail?: boolean;
  /** 健康探针用 info 拿 libass 选字体日志；拼接器默认 error */
  logLevel?: "error" | "info";
  outputName?: string;
}

/** 一段音频 → 逐字 / 逐词时间（毫秒，相对这段音频开头）；拿不到返回 null。 */
export type SpeechTranscriber = (args: {
  audioPath: string;
  language: string | null;
  durationSec: number;
}) => Promise<SpokenWord[] | null>;

export interface ComposeTimelineOutput {
  videoPath: string;
  srtPath: string | null;
  thumbnailPath: string | null;
  durationSec: number;
  captionWindowSec: number | null;
  /** 字幕时间是怎么定的（见 CaptionTimingSource）；没烧字幕为 null。 */
  captionSource: CaptionTimingSource | null;
  applied: { captions: boolean; audioMix: boolean; bgm: boolean; aiBadge: boolean; /** 片尾落款有没有烧上去 */ signoff?: boolean; /** 落款上的 Logo 有没有叠上去 */ signoffLogo?: boolean };
  clips: TimelineClipReport[];
  timings: Record<string, number>;
  /** 主编码的 ffmpeg stderr（logLevel=info 时含 libass 日志） */
  stderr: string;
}

/** 纯函数：字幕窗口 = 显式值，或「总长 - 尾卡类片段时长」（无尾卡类片段 → null = 铺满）。 */
export function resolveCaptionWindowSec(args: {
  explicit: number | null | undefined;
  clips: Array<{ durationSec: number; excludeFromCaptions?: boolean }>;
}): number | null {
  if (args.explicit && args.explicit > 0) return args.explicit;
  const excluded = args.clips
    .filter((clip) => clip.excludeFromCaptions)
    .reduce((sum, clip) => sum + clip.durationSec, 0);
  if (excluded <= 0) return null;
  const total = args.clips.reduce((sum, clip) => sum + clip.durationSec, 0);
  const main = total - excluded;
  return main > 0 ? Math.round(main * 1000) / 1000 : null;
}

/** 纯函数：后期快照里哪些处理会生效（与改造前 applyLocalPostProduction 的判定一致）。 */
export function resolvePostProductionEffects(snapshot: PostProductionPlan | null): {
  active: boolean;
  captions: boolean;
  bgmPath: string | null;
  bgmVolume: number;
  script: string;
} {
  if (!snapshot) {
    return { active: false, captions: false, bgmPath: null, bgmVolume: 0, script: "" };
  }
  const script = snapshot.audio.voiceover.script.trim();
  const captions = snapshot.captions.enabled && Boolean(script);
  const bgm = BGM_TRACKS.find((track) => track.id === snapshot.audio.bgm.trackId);
  if (!bgm) throw new StitchCompositionError("BGM_TRACK_UNKNOWN", "Unknown licensed BGM track");
  const bgmEnabled = bgm.path !== null && snapshot.audio.bgm.volume > 0;
  return {
    active: captions || bgmEnabled || snapshot.audio.voiceover.enabled,
    captions,
    bgmPath: bgmEnabled ? bgm.path : null,
    bgmVolume: bgmEnabled ? snapshot.audio.bgm.volume : 0,
    script,
  };
}

interface PlannedClipState {
  clip: TimelineClip;
  role: TimelineClipRole;
  probe: MediaProbe;
  hasAudio: boolean;
  frames: number;
  samples: number;
  durationSec: number;
  tailTrimmedSec: number;
  speechLimited: boolean;
}

/**
 * 把每个 AI 口播段的音轨抽成 16k 单声道 wav 交给识别器，逐字时间按各段在成片里的起点平移后合在一起。
 * 全有或全无：任何一段没抽出来 / 没识别出来就整体返回 null（一半对齐一半按字数摊，比都不对齐更乱）。
 * 这里的一切失败——包括时间预算不够——都只是「不对齐」，不往外抛。
 */
async function collectSpeechWords(args: {
  states: ReadonlyArray<PlannedClipState>;
  transcribe: SpeechTranscriber;
  language: string | null;
  workDir: string;
  budget?: MediaBudget;
}): Promise<SpokenWord[] | null> {
  try {
    const jobs: Array<Promise<SpokenWord[] | null>> = [];
    let offsetSec = 0;
    for (const [index, state] of args.states.entries()) {
      const startMs = Math.round(offsetSec * 1_000);
      const spanMs = Math.round(state.durationSec * 1_000);
      offsetSec += state.durationSec;
      if (state.role !== "ai_generated" || !state.hasAudio || spanMs <= 0) continue;
      const audioPath = path.join(args.workDir, `speech-${index}.wav`);
      jobs.push(
        (async () => {
          await runStitchStep(
            [
              "-y", "-loglevel", "error",
              "-i", state.clip.audioPath ?? state.clip.path,
              "-t", state.durationSec.toFixed(3),
              "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
              audioPath,
            ],
            { step: "speech_audio", label: `speech audio #${index}`, mediaSec: state.durationSec, budget: args.budget },
          );
          const words = await args.transcribe({ audioPath, language: args.language, durationSec: state.durationSec });
          if (!words || words.length === 0) return null;
          /// 只留这一段保留下来的部分（裁尾之后的词不算），再平移到成片时间
          return words
            .filter((word) => word.startMs < spanMs)
            .map((word) => ({
              text: word.text,
              startMs: startMs + word.startMs,
              endMs: startMs + Math.min(word.endMs, spanMs),
            }));
        })(),
      );
    }
    if (jobs.length === 0) return null;
    const perSegment = await Promise.all(jobs);
    if (perSegment.some((words) => words === null)) return null;
    return (perSegment as SpokenWord[][]).flat();
  } catch (error) {
    console.warn("[captions] speech alignment skipped:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** 左上的「AI 生成」角标、右上的 Logo 占到画面多高的地方：顶部字幕从它们下面排起。 */
function topCornersBottom(args: {
  badge: Parameters<typeof aiBadgeGeometry>[0] | null;
  cornerLogoAspect: number | null | undefined;
  width: number;
  height: number;
}): number {
  const bottoms: number[] = [];
  if (args.badge) {
    const { y, fontSize, padding } = aiBadgeGeometry(args.badge);
    bottoms.push(y + fontSize + padding);
  }
  if (args.cornerLogoAspect) {
    const { y, logoHeight } = cornerLogoGeometry(args.width, args.height, "top-right", args.cornerLogoAspect);
    bottoms.push(y + logoHeight);
  }
  return bottoms.length > 0 ? Math.max(...bottoms) + Math.round(args.height * 0.01) : 0;
}

/** 编码之前先听一遍有多响（LUFS；只解码音轨，很快）。量不出来返回 null：响度不对总比不出片好，照常往下做。 */
async function measureLoudness(args: {
  clips: PlannedTimelineClip[];
  inputArgs: string[];
  totalSec: number;
  budget?: MediaBudget;
}): Promise<number | null> {
  const filterComplex = [
    ...args.clips.map((clip, i) => clipAudioChain(clip, `[a${i}]`)),
    `${args.clips.map((_, i) => `[a${i}]`).join("")}concat=n=${args.clips.length}:v=0:a=1,ebur128=framelog=quiet[heard]`,
  ].join(";");
  try {
    const { stderr } = await runStitchStep(
      [
        "-hide_banner", "-nostdin", "-nostats", "-loglevel", "info",
        ...args.inputArgs,
        "-filter_complex", filterComplex,
        "-map", "[heard]", "-f", "null", "-",
      ],
      { step: "loudness", label: "loudness", mediaSec: args.totalSec, budget: args.budget },
    );
    const integrated = /\bI:\s+(-?\d+(?:\.\d+)?) LUFS/u.exec(stderr);
    return integrated ? Number(integrated[1]) : null;
  } catch (error) {
    if (error instanceof StitchBudgetExceededError) throw error;
    console.warn("[stitch] loudness could not be measured:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

export async function composeTimeline(
  input: ComposeTimelineInput,
): Promise<ComposeTimelineOutput> {
  if (input.clips.length === 0) {
    throw new StitchCompositionError("NO_CLIPS", "no clips to compose");
  }
  const timings: Record<string, number> = {};
  const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const started = Date.now();
    try {
      return await fn();
    } finally {
      timings[name] = (timings[name] ?? 0) + (Date.now() - started);
    }
  };
  const { width, height } = resolveAspectResolution(input.aspectRatio);
  await mkdir(input.workDir, { recursive: true });
  const { postProduction } = input;
  const effects = resolvePostProductionEffects(postProduction);

  // ---- 第一遍：探测 + 定每段时长（不编码） ----
  const states: PlannedClipState[] = [];
  let targetFps: string | null = input.frameRate ?? null;
  for (const [index, clip] of input.clips.entries()) {
    await input.checkpoint?.();
    const role = clip.role ?? "other";
    const probe = await timed("probe", () => probeClip(clip.path, input.budget)).catch(
      (err: unknown) => {
        if (err instanceof StitchBudgetExceededError) throw err;
        throw new StitchCompositionError(
          "CLIP_UNREADABLE",
          `clip #${index} could not be probed: ${(err as Error).message}`,
        );
      },
    );
    if (!probe.hasVideo) {
      throw new StitchCompositionError("CLIP_HAS_NO_VIDEO", `clip #${index} has no video stream`);
    }
    let hasAudio = probe.hasAudio;
    if (clip.audioPath) {
      const audioProbe = await timed("probe", () =>
        probeClip(clip.audioPath as string, input.budget),
      ).catch((err: unknown) => {
        if (err instanceof StitchBudgetExceededError) throw err;
        throw new StitchCompositionError(
          "CLIP_AUDIO_UNREADABLE",
          `clip #${index} audio could not be probed: ${(err as Error).message}`,
        );
      });
      hasAudio = audioProbe.hasAudio;
    }
    if (clip.requireAudio && !hasAudio) {
      throw new StitchCompositionError(
        "BROLL_VOICE_TRACK_MISSING",
        `clip #${index} must carry its voice track but has no audio stream`,
      );
    }
    /// 保留主片（第一段）的源帧率，不强转 30fps（Shuyu 原片 24fps）；其余片段归一到同一帧率。
    if (targetFps === null) targetFps = pickStitchFrameRate([probe.fps]);

    let tailTrimmedSec = 0;
    let speechLimited = false;
    let durationSec: number;
    if (clip.targetDurationSec && clip.targetDurationSec > 0) {
      durationSec = clip.targetDurationSec;
    } else {
      if (!probe.durationSec || !Number.isFinite(probe.durationSec)) {
        throw new StitchCompositionError(
          "CLIP_DURATION_UNKNOWN",
          `clip #${index} has no readable duration`,
        );
      }
      let tailKeepSec: number | null = null;
      if ((clip.tailTrimSec ?? 0) > 0 && !clip.audioPath) {
        const plan = await timed("silence", async () =>
          measureSpeechSafeTailTrim(clip.path, {
            requestedTailSec: clip.tailTrimSec ?? 0,
            durationSec: probe.durationSec ?? undefined,
            hasAudio: probe.hasAudio,
            timeoutMs: stepTimeout(input.budget, "silence", probe.durationSec ?? 15).timeoutMs,
          }),
        );
        speechLimited = plan.speechLimited;
        if (plan.trimSec > 0) {
          tailTrimmedSec = plan.trimSec;
          tailKeepSec = plan.keepSec;
        }
      }
      durationSec =
        resolveClipKeepSec({
          sourceDurationSec: probe.durationSec,
          intendedDurationSec: clip.intendedDurationSec,
          trimToFit: clip.trimToFit,
          tailKeepSec,
        }) ?? probe.durationSec;
    }
    states.push({
      clip,
      role,
      probe,
      hasAudio,
      frames: 0,
      samples: 0,
      durationSec,
      tailTrimmedSec,
      speechLimited,
    });
  }
  const fps = targetFps ?? "30";
  for (const state of states) {
    const quantized = quantizeToFrames(state.durationSec, fps);
    state.frames = quantized.frames;
    state.samples = quantized.samples;
    state.durationSec = quantized.durationSec;
  }

  /// 要口播的成片：AI 段一条音轨都没有 = 供应商把口播弄丢了。改造前生产 runner 在这里
  /// 会因为引用不存在的音轨而失败；补静音后要显式守住，不能静默交付哑片。
  const aiStates = states.filter((state) => state.role === "ai_generated");
  if (
    postProduction?.audio.voiceover.enabled &&
    aiStates.length > 0 &&
    !aiStates.some((state) => state.hasAudio)
  ) {
    throw new StitchCompositionError(
      "VOICEOVER_TRACK_MISSING",
      "voiceover was requested but none of the AI-generated segments carries an audio track",
    );
  }

  const totalSec =
    Math.round(states.reduce((sum, state) => sum + state.durationSec, 0) * 1000) / 1000;
  const captionWindowSec = resolveCaptionWindowSec({
    explicit: input.captionWindowSec,
    clips: states.map((state) => ({
      durationSec: state.durationSec,
      excludeFromCaptions: state.clip.excludeFromCaptions,
    })),
  });

  const signoff = postProduction?.signoff;
  /// 落款平时占的时间；最后一句台词还没说完就往后让（字幕排好了才知道）
  const signoffSlot = signoffActive(signoff) ? signoffWindow(totalSec, captionWindowSec) : null;
  let signoffSpan = signoffSlot;
  let signoffCta = signoff?.cta;

  const burnBadge =
    postProduction?.aiLabel === true || shouldBurnAiBadge({ platform: input.platform, explicit: input.aiBadge });
  const badge = {
    width,
    height,
    platform: input.platform,
    text: aiBadgeText({ platform: input.platform, language: postProduction?.captions.language }),
  };

  // ---- 字幕（时长在编码前就已确定：按帧量化后的总长 / 字幕窗口） ----
  let ass: { path: string; fontsDir: string } | null = null;
  let srtPath: string | null = null;
  let captionSource: ComposeTimelineOutput["captionSource"] = null;
  if (effects.captions && postProduction) {
    /// 函数运行时没有系统字体：fontsdir 让 libass 直接加载打包的 Noto Sans SC，
    /// FONTCONFIG_FILE（runFfmpeg 注入）兜住 fontconfig 回退。缺字体 = fail closed。
    const { fontDir } = ensureMediaFonts();
    if (!fontDir) {
      throw new StitchCompositionError(
        "CAPTION_FONT_MISSING",
        "bundled CJK caption font is missing in this runtime; refusing to burn tofu captions",
      );
    }
    /// 台词只属于口播所在的主片段：窗口外（尾卡/静帧英雄镜头）不背字幕。
    const captionSpanSec =
      captionWindowSec && captionWindowSec > 0 ? Math.min(totalSec, captionWindowSec) : totalSec;
    /// P04-B：按 AI 段窗口铺字幕（窗口位置 = 量化后的实测段时长；台词 = 派发时持久化的 chunk，
    /// 没有就按计划时长重切）；没有 AI 段（b-roll / 全上传）才整片均分
    /// 2026-11-10：给了识别器就先听一遍 AI 段的人声；拿到逐字时间，字幕跟着人声走，拿不到照旧
    const speechWords = input.transcribeSpeech
      ? await timed("transcribe", () =>
          collectSpeechWords({
            states,
            transcribe: input.transcribeSpeech as SpeechTranscriber,
            language: postProduction.captions.language,
            workDir: input.workDir,
            budget: input.budget,
          }),
        )
      : null;
    const { cues, source, speechEndMs } = planCaptionCues({
      script: effects.script,
      language: postProduction.captions.language,
      segments: states.map((state) => ({
        durationSec: state.durationSec,
        plannedDurationSec: state.clip.plannedDurationSec ?? state.clip.intendedDurationSec,
        captioned: state.role === "ai_generated",
      })),
      captionSpanSec,
      signoffStartSec: signoffSlot?.startSec,
      voiceoverChunks: input.voiceoverChunks,
      speechWords,
      scriptWords: input.scriptSpeechWords,
    });
    captionSource = source;
    let burnedCues = cues;
    if (signoffSlot) {
      signoffSpan = signoffAfterSpeech(signoffSlot, (speechEndMs ?? 0) / 1_000);
      /// 字幕在画面顶上时和落款不挨着，照常放完；别的位置落款一出来就收掉
      if (postProduction.captions.position !== "top") {
        const signoffStartMs = Math.round(signoffSpan.startSec * 1_000);
        const lastLine = signoffCta?.trim() ? null : spokenCtaForSignoff(cues.at(-1), signoffStartMs);
        signoffCta = lastLine ?? signoffCta;
        burnedCues = clearCaptionsForSignoff(cues, signoffStartMs, lastLine !== null);
      }
    }
    if (input.transcribeSpeech) {
      console.log(`[captions] timing source=${source}${speechWords ? ` (${speechWords.length} spoken words)` : " (no usable speech timing)"}`);
    }
    const assPath = path.join(input.workDir, "captions.ass");
    const aspectRatio =
      input.aspectRatio === "16:9" || input.aspectRatio === "1:1" ? input.aspectRatio : "9:16";
    await writeFile(
      assPath,
      renderAssCaptions(burnedCues, {
        aspectRatio,
        position: postProduction.captions.position,
        style: postProduction.captions.style,
        language: postProduction.captions.language,
        platform: input.platform ?? null,
        topInset: topCornersBottom({ badge: burnBadge ? badge : null, cornerLogoAspect: input.cornerLogoAspect, width, height }),
      }),
      "utf8",
    );
    ass = { path: assPath, fontsDir: fontDir };
    /// 字幕文件是给平台 / 播放器用的，不受画面上的落款影响：时间不截，引号也保留原样
    if (postProduction.captions.exportSrt) {
      srtPath = path.join(input.workDir, "captions.srt");
      await writeFile(srtPath, renderSrtCaptions(cues), "utf8");
    }
  }

  // ---- 「AI生成」角标（常驻，整条成片含尾卡；与字幕同一次编码） ----
  let badgeAss: { path: string; fontsDir: string } | null = null;
  if (burnBadge) {
    const { fontDir } = ensureMediaFonts();
    if (!fontDir) {
      /// 标识是合规要求：没字体就烧不出来，宁可失败也不交付一条没有标识的成片
      throw new StitchCompositionError(
        "AI_BADGE_FONT_MISSING",
        "bundled CJK font is missing in this runtime; refusing to deliver without the AI-generated badge",
      );
    }
    const badgePath = path.join(input.workDir, "ai-badge.ass");
    await writeFile(badgePath, renderAiBadgeAss(badge), "utf8");
    badgeAss = { path: badgePath, fontsDir: fontDir };
  }

  // ---- 片尾落款（品牌名 + 行动指引；与字幕同一次编码，只压在口播主片段的最后两秒） ----
  let signoffAss: { path: string; fontsDir: string } | null = null;
  let signoffLogoBox: SignoffLogoGeometry | null = null;
  if (signoffActive(signoff) && signoffSpan) {
    const { fontDir } = ensureMediaFonts();
    if (!fontDir) {
      /// 落款是商家要的品牌露出：没字体就烧成方块，宁可失败（只重拼会自动回到旧成片）
      throw new StitchCompositionError(
        "SIGNOFF_FONT_MISSING",
        "bundled CJK font is missing in this runtime; refusing to burn a tofu brand sign-off",
      );
    }
    const signoffPath = path.join(input.workDir, "brand-signoff.ass");
    const geometry = signoffGeometry({
      width,
      height,
      platform: input.platform,
      brandName: signoff.brandName,
      cta: signoffCta,
    });
    await writeFile(signoffPath, renderSignoffAss({ width, height, geometry, ...signoffSpan }), "utf8");
    signoffAss = { path: signoffPath, fontsDir: fontDir };
    signoffLogoBox = signoffLogoGeometry({ width, height, text: geometry });
  }

  // ---- 输入 ----
  const inputArgs: string[] = [];
  let nextInput = 0;
  const planned: PlannedTimelineClip[] = states.map((state) => {
    if (state.clip.loopVideo) inputArgs.push("-stream_loop", "-1");
    inputArgs.push(...ASSUME_BT709, "-i", state.clip.path);
    const videoInput = nextInput++;
    let audioInput: number | null = null;
    if (state.clip.audioPath) {
      inputArgs.push("-i", state.clip.audioPath);
      const index = nextInput++;
      audioInput = state.hasAudio ? index : null;
    } else if (state.hasAudio) {
      audioInput = videoInput;
    }
    return { videoInput, audioInput, frames: state.frames, samples: state.samples };
  });

  /// 落款 Logo：一张静帧循环成与成片等长的一路输入（必须排在 BGM 之前——BGM 约定是最后一个输入）
  let signoffLogo: SignoffLogoLayer | null = null;
  if (signoffLogoBox && signoffSpan && signoff?.logo && input.signoffLogoPath) {
    inputArgs.push("-loop", "1", "-framerate", fps, "-t", totalSec.toFixed(3), "-i", input.signoffLogoPath);
    signoffLogo = {
      inputIndex: nextInput++,
      geometry: signoffLogoBox,
      plate: await readLogoPlate(input.signoffLogoPath, input.workDir, input.budget),
      startSec: signoffSpan.startSec,
    };
  }

  const loudnessOf = (clips: PlannedTimelineClip[]) =>
    timed("loudness", () => measureLoudness({ clips, inputArgs, totalSec, budget: input.budget }));
  /// 有台词、AI 段也带着音轨，里面却没有声音：和没有音轨一样，没人说话的片不能当成片交出去
  if (postProduction?.audio.voiceover.enabled && effects.script && aiStates.length > 0) {
    const loudness = await loudnessOf(planned.filter((_, index) => states[index].role === "ai_generated"));
    if (loudness !== null && isSilentTrack(loudness)) {
      throw new StitchCompositionError(
        "VOICEOVER_TRACK_MISSING",
        `voiceover was requested but the AI-generated segments are silent (${loudness} LUFS)`,
      );
    }
  }

  /// Shuyu 口播属于生成模型的原生音轨（b-roll 是烘进去的配音），拼接只负责保留 / 标准化
  /// 并与 BGM 闪避混音，绝不叠另一家 TTS。concat 之后每段都有音轨（真实或补的静音），
  /// 原生音轨恒存在，不会再出现「判成无口播 → 人声被换成纯音乐」。
  let audioPlanFilter: string | null = null;
  let audioPlanOutput: string | null = null;
  if (effects.active) {
    /// BGM 是最后一个输入（序号 = 当前 nextInput）
    const plan = buildAudioFilterPlan({
      bgmVolume: effects.bgmVolume,
      hasNativeAudio: true,
      durationSec: totalSec,
      sourceAudioLabel: "[acat]",
      bgmInputIndex: effects.bgmPath ? nextInput : undefined,
    });
    if (effects.bgmPath) {
      inputArgs.push(
        ...plan.bgmInputArgs,
        "-i",
        /// turbopackIgnore：动态路径会让文件追踪把整个项目打进每个引用本模块的函数
        /// （4.7 体积核算实测 ~180MB）；BGM 由 next.config.ts 按路由精确打包。
        path.resolve(/*turbopackIgnore: true*/ process.cwd(), effects.bgmPath),
      );
      nextInput += 1;
    }
    audioPlanFilter = plan.filterComplex || null;
    audioPlanOutput = plan.outputLabel;
  } else if (states.some((state) => state.hasAudio)) {
    const loudness = await loudnessOf(planned);
    const plan = loudness === null ? null : ambientLoudnessFilter(loudness, "[acat]");
    audioPlanFilter = plan?.filterComplex ?? null;
    audioPlanOutput = plan?.outputLabel ?? null;
  }

  const graph = buildTimelineFilterGraph({
    clips: planned,
    width,
    height,
    fps,
    ass,
    badgeAss,
    signoffAss,
    signoffLogo,
    audioPlanFilter,
    audioPlanOutput,
  });

  // ---- 唯一一次编码 ----
  await input.checkpoint?.();
  const outputPath = path.join(input.workDir, input.outputName ?? "composed.mp4");
  const ffmpegArgs = [
    "-y",
    "-hide_banner",
    "-nostdin",
    "-nostats",
    /// 写了多少帧从这里读（编完要和计划对一遍）
    "-progress",
    "pipe:1",
    "-loglevel",
    input.logLevel ?? "error",
    ...inputArgs,
    "-filter_complex",
    graph.filterComplex,
    "-map",
    graph.videoLabel,
    "-map",
    graph.audioLabel,
    "-c:v",
    "libx264",
    "-preset",
    STITCH_X264_PRESET,
    "-crf",
    STITCH_VIDEO_CRF,
    ...stitchKeyframeArgs(fps),
    "-pix_fmt",
    "yuv420p",
    /// 输出帧率必须写明：线上随包的 ffmpeg 7.0 过了 setpts 就丢掉帧率信息，编码器回落到默认 25fps，
    /// 24fps 的片子每秒被补一帧重复画面（30/60fps 的素材则被丢帧）。Mac 上的 ffmpeg 6 没有这个问题，本机测不出来。
    "-r",
    fps,
    "-c:a",
    "aac",
    "-b:a",
    STITCH_AUDIO_BITRATE,
    "-ar",
    String(STITCH_AUDIO_RATE),
    "-ac",
    "2",
    /// 所有流本身都是有限的（按帧 / 采样截断）；-t 只是防无限流卡死的保险丝
    "-t",
    (totalSec + 1).toFixed(3),
    "-movflags",
    "+faststart",
    outputPath,
  ];
  const { stdout, stderr } = await timed("encode", () =>
    runStitchStep(ffmpegArgs, {
      step: "encode",
      label: "timeline encode",
      mediaSec: totalSec,
      budget: input.budget,
    }),
  );
  /// 片段的文件不完整：画面停在断掉的地方，声音照样放完，不能当成片交出去。末帧补帧能盖住头两秒的缺口，
  /// 所以除了数帧，还要看 ffmpeg 有没有报「partial file」
  const plannedFrames = states.reduce((sum, state) => sum + state.frames, 0);
  const encodedFrames = Number([...stdout.matchAll(/^frame=\s*(\d+)/gmu)].at(-1)?.[1] ?? 0);
  const fileCutShort = stderr.includes("partial file");
  if (encodedFrames < plannedFrames - 2 || fileCutShort) {
    throw new StitchCompositionError(
      "CLIP_UNREADABLE",
      `a source clip is incomplete: ${encodedFrames} of ${plannedFrames} frames${fileCutShort ? ", file cut short" : ""}`,
    );
  }

  /// 成片已经编好：收尾的探测 / 抽缩略图可以动用一部分「上传预留」，
  /// 不能因为编码刚好贴着预算结束就把做完的成片放回 PENDING。
  const tailBudget: MediaBudget | undefined = input.budget
    ? { ...input.budget, reserveMs: Math.min(input.budget.reserveMs, 5_000) }
    : undefined;
  const finalProbe = await probeClip(outputPath, tailBudget);
  const durationSec = finalProbe.durationSec ?? totalSec;

  let thumbnailPath: string | null = null;
  if (input.extractThumbnail) {
    thumbnailPath = path.join(input.workDir, "thumbnail.jpg");
    /// 导演线路的片开头是「遇到麻烦」的镜头，认不出是哪个商品：封面取原片结尾停住的商品，上面没有字幕和落款
    const original = postProduction?.audio.nativeMusic ? aiStates.at(-1) : undefined;
    await timed("thumbnail", () =>
      extractFinalThumbnail({
        videoPath: original?.clip.path ?? outputPath,
        seekSec: original ? Math.max(0, original.durationSec - COVER_BEFORE_END_SEC) : thumbnailSeekSeconds(durationSec),
        width,
        height,
        outputPath: thumbnailPath as string,
        budget: tailBudget,
      }),
    );
  }

  return {
    videoPath: outputPath,
    srtPath,
    thumbnailPath,
    durationSec,
    captionWindowSec,
    captionSource,
    applied: {
      captions: Boolean(ass),
      audioMix: Boolean(audioPlanOutput),
      bgm: Boolean(effects.bgmPath),
      aiBadge: Boolean(badgeAss),
      signoff: Boolean(signoffAss),
      signoffLogo: Boolean(signoffLogo),
    },
    clips: states.map((state, index) => ({
      index,
      role: state.role,
      sourceDurationSec: state.probe.durationSec,
      durationSec: state.durationSec,
      frames: state.frames,
      hasAudio: state.hasAudio,
      tailTrimmedSec: state.tailTrimmedSec,
      speechLimited: state.speechLimited,
    })),
    timings,
    stderr,
  };
}
