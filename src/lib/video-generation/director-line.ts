/**
 * 线上创作台的导演线路（2026-11-17，线上对齐第 2 步）：让线上出的片和 Claude 这边 `npm run director` 出的片
 * 用同一套规则、同一个提示词拼法。
 *
 *   建故事板：导演写手（director-writer）看图写一份镜头脚本 → 出开场画面（buildFramePrompt）
 *   出片：    整条片一次生成，提示词就是 buildVideoPrompt(job)，参考图 = 实拍图在前、开场帧最后
 *   合成：    字幕按脚本里每句台词所在镜头的时间烧（scriptSpeechWords）；口播与配乐由出片模型原生给
 *
 * 脚本存在 StoryboardRun.visualReference 这一列里（JSON，不加列）：它本来放的就是「建故事板时那次看图调用的产出」，
 * 旧的视觉盘点靠 photoCount 认，脚本靠 kind 认，两种形状互不误读。派发时再抄一份进 brief.directorPlan.directorLine，
 * 合成与重试都只读 brief，不回头找故事板。
 *
 * 只能在服务端引（director-plan 用了 node:crypto）。客户端要的判断与类型在 director-line-policy.ts。
 */
import { z } from "zod";
import { detectHookAngle, stripHookAngle, type HookAngleId } from "@/lib/create/hook-angles";
import {
  buildFramePrompt,
  buildVideoPrompt,
  DIRECTOR_SHOT_ITEM_MAX,
  DIRECTOR_VIDEO_PROMPT_MAX,
  directorSpokenLanguage,
  directorSpokenLines,
  parseDirectorJob,
  partScript,
  quotedLines,
  scriptSpeechWords,
  speechUnits,
  spokenLineSeconds,
  videoReferenceOrder,
  type DirectorJob,
} from "@/lib/video-generation/director-plan";
import {
  compactDirectorJob,
  writeDirectorJob,
  type DirectorWriterCompleter,
  type DirectorWriterInput,
  type DirectorWriterScenario,
} from "@/lib/video-generation/director-writer";
import { directorStyle, type DirectorLineEdit, type DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import { DIRECTOR_OPENING_BRIEFS, directorStyleBrief } from "@/lib/video-generation/director-style-briefs";
import {
  guessSpokenLanguage,
  normalizeSpokenLanguage,
  spokenLineFit,
  type SpokenLanguage,
} from "@/lib/video-generation/spoken-language";

export const DIRECTOR_SCRIPT_KIND = "director_script";

/** 存在 StoryboardRun.visualReference / brief.directorPlan.directorLine 里的样子。 */
export interface StoredDirectorScript {
  kind: typeof DIRECTOR_SCRIPT_KIND;
  version: 1;
  job: DirectorJob;
  scenario: DirectorWriterScenario | null;
  model: string;
  attempts: number;
  /// 交付时还留着的提醒（不拦的那些），给运维看
  warnings: string[];
  /// 每个镜头给商家看的一句话（商家的语言），与 job.video.shots 一一对应；旧脚本 / 模型没写 = null
  shotNotes: Array<string | null>;
  /// 台词用哪种语言念。2026-12-31 之前的脚本没存这一项：读的时候按台词的字猜
  spokenLanguage: SpokenLanguage;
}

/** 故事板出图一次最多带几张参考图（Shuyu 图像档的硬顶是 6）。实拍图超过这个数只用前几张。 */
export const DIRECTOR_LINE_MAX_PHOTOS = 6;
/** 整个「写脚本」最多用多久；超过就不再改下一稿。建故事板的接口上限 300 秒，要给出图和兜底留余量。 */
export const DIRECTOR_LINE_WRITER_BUDGET_MS = 200_000;
/** 一次模型调用最多等多久。 */
export const DIRECTOR_LINE_WRITER_CALL_TIMEOUT_MS = 120_000;
/** 剩下的时间不够再写一稿（一稿实测几十秒）就收手。 */
const DIRECTOR_LINE_MIN_ROOM_FOR_NEXT_DRAFT_MS = 70_000;

/**
 * 语言只存在记录这一层，不写进 job：job 的解析是严格的，里面多一个字段，回滚到旧版本之后
 * 所有新建的故事板就都读不出来了。读回来时 readStoredDirectorScript 再补进 job。
 */
export function packDirectorScript(result: {
  job: DirectorJob;
  scenario: DirectorWriterScenario | null;
  model: string;
  attempts: number;
  warnings: string[];
  shotNotes?: ReadonlyArray<string | null>;
}): Record<string, unknown> {
  const { spokenLanguage, ...job } = result.job;
  return {
    kind: DIRECTOR_SCRIPT_KIND,
    version: 1,
    job: compactDirectorJob(job),
    scenario: result.scenario,
    model: result.model,
    attempts: result.attempts,
    warnings: result.warnings.slice(0, 20),
    shotNotes: result.job.video.shots.map((_, index) => result.shotNotes?.[index] ?? null),
    spokenLanguage: spokenLanguage ?? directorSpokenLanguage(result.job),
  };
}

/**
 * 开场画面一次出几张候选让商家挑（2026-11-17 定）：同一份提示词出两张，商家选一张开拍。
 * 一张约 48 点，多出的一张换来的是「画得和脚本不一致」时不用整张重做；任一张好了就能选它开拍，另一张不用等。
 * AUTO 批准的轮次（接口建的、没人挑）只出一张。
 */
export const DIRECTOR_OPENING_CANDIDATES = 2;

/**
 * 这一轮的开场画面有几张候选。数字存在脚本记录的 `openingCandidates` 里：11-17 之前的轮次没有这一项 = 1；
 * 商家选定之后改回 1（没选的那张退出当前帧），所以确认之后的所有读取都和单张时一样。
 */
export function directorOpeningCandidateCount(value: unknown): number {
  if (!isStoredDirectorScript(value)) return 1;
  const count = (value as Record<string, unknown>).openingCandidates;
  return typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= DIRECTOR_OPENING_CANDIDATES
    ? count
    : 1;
}

/** 这一轮是按哪种风格写的（存在脚本记录的 `styleTemplateId` 里；由写手定的或旧记录 = null）。 */
export function directorScriptStyleId(value: unknown): string | null {
  if (!isStoredDirectorScript(value)) return null;
  const id = (value as Record<string, unknown>).styleTemplateId;
  return typeof id === "string" && directorStyle(id) ? id : null;
}

/** 商家自己写的口播稿原文（存在脚本记录的 `merchantScript` 里；没写的或 2027-01 之前的记录 = ""）。 */
export function directorScriptOwnLines(value: unknown): string {
  if (!isStoredDirectorScript(value)) return "";
  const lines = (value as Record<string, unknown>).merchantScript;
  return typeof lines === "string" ? lines : "";
}

/** 只看是不是脚本（不解析）：判「这一轮该有几帧」这类每次读 run 都要问的地方用。 */
export function isStoredDirectorScript(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.kind === DIRECTOR_SCRIPT_KIND && record.version === 1;
}

/** 读回存下来的脚本；不是脚本、读不懂、版本不认识 → null（调用方当普通故事板处理）。 */
export function readStoredDirectorScript(value: unknown): StoredDirectorScript | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind !== DIRECTOR_SCRIPT_KIND || record.version !== 1) return null;
  try {
    const parsed = parseDirectorJob(record.job);
    const spokenLanguage = normalizeSpokenLanguage(record.spokenLanguage) ?? directorSpokenLanguage(parsed);
    const job: DirectorJob = { ...parsed, spokenLanguage };
    const scenario =
      record.scenario && typeof record.scenario === "object" && !Array.isArray(record.scenario)
        ? (record.scenario as DirectorWriterScenario)
        : null;
    return {
      kind: DIRECTOR_SCRIPT_KIND,
      version: 1,
      job,
      scenario,
      model: typeof record.model === "string" ? record.model : "unknown",
      attempts: typeof record.attempts === "number" ? record.attempts : 1,
      warnings: Array.isArray(record.warnings) ? record.warnings.map(String) : [],
      shotNotes: job.video.shots.map((_, index) => {
        const note = Array.isArray(record.shotNotes) ? record.shotNotes[index] : null;
        return typeof note === "string" && note.trim() ? note.trim() : null;
      }),
      spokenLanguage,
    };
  } catch {
    return null;
  }
}

/** 给故事板面板看的摘要。 */
export function directorScriptView(script: StoredDirectorScript): DirectorScriptView {
  const lines = directorSpokenLines(script.job);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    logline: script.job.video.logline,
    genre: script.job.genre ?? "fmcg",
    productType: script.job.productType ?? "",
    scenario: script.scenario
      ? {
          who: text(script.scenario.who),
          where: text(script.scenario.where),
          moment: text(script.scenario.moment),
          trouble: text(script.scenario.trouble),
          after: text(script.scenario.after),
          emotion: text(script.scenario.emotion),
        }
      : null,
    shots: script.job.video.shots.map((shot, index) => {
      const spoken = lines.filter((line) => line.shot === index + 1).map((line) => line.text);
      return {
        index: index + 1,
        fromSec: shot.fromSec,
        toSec: shot.toSec,
        action: shot.action.replace(/^Hard cut\.\s*/u, ""),
        note: script.shotNotes[index] ?? null,
        line: spoken.length > 0 ? spoken.join(" ") : null,
        lines: lines
          .filter((line) => line.shot === index + 1)
          .map((line, position) => ({ line: position, text: line.text, seconds: spokenLineSeconds(script.job, line) })),
      };
    }),
    spokenLanguage: script.spokenLanguage,
  };
}

/** 改台词的请求体。这里只挡形状不对的；字行不行由 replaceDirectorLines 一句一句说。 */
export const directorLineEditsSchema = z
  .object({
    lines: z
      .array(
        z
          .object({ shot: z.number().int().min(1).max(30), line: z.number().int().min(0).max(20), text: z.string().max(2_000) })
          .strict(),
      )
      .min(1)
      .max(60),
  })
  .strict();

export type DirectorLineReplacement =
  | { ok: true; stored: Record<string, unknown> }
  | { ok: false; reason: "LINE_TEXT_INVALID" | "LINE_TOO_LONG" | "NOT_FOUND"; shot: number; line: number };

/**
 * 把商家改的台词换进存着的脚本：只动那一句引号里的字，其余一个字都不碰。出片提示词、念稿和字幕都从引号里的字来，
 * 所以改这一处，三样一起变。有一句不行就整批不收，并说明是哪一句。
 */
export function replaceDirectorLines(
  stored: Record<string, unknown>,
  edits: readonly DirectorLineEdit[],
): DirectorLineReplacement {
  const next = structuredClone(stored) as { job: { video: { shots: Array<{ sound: string }> } } };
  const refuse = (reason: "LINE_TEXT_INVALID" | "LINE_TOO_LONG" | "NOT_FOUND", { shot, line }: DirectorLineEdit) =>
    ({ ok: false, reason, shot, line }) as const;
  for (const edit of edits) {
    const text = edit.text.trim();
    /// 引号会把这一句截断，换行会把出片提示词的格式撑坏；只有标点的一句念不出来
    if (/["\r\n\u2028\u2029]/u.test(text) || speechUnits(text).length === 0) return refuse("LINE_TEXT_INVALID", edit);
    const shot = next.job.video.shots[edit.shot - 1];
    const quote = shot && quotedLines(shot.sound)[edit.line];
    if (!quote) return refuse("NOT_FOUND", edit);
    shot.sound = shot.sound.slice(0, quote.start) + text + shot.sound.slice(quote.end);
    if (shot.sound.length > DIRECTOR_SHOT_ITEM_MAX) return refuse("LINE_TOO_LONG", edit);
  }
  /// 全部换完再量：同一个镜头里有两句时，一句长了另一句能用的时间就短
  const script = readStoredDirectorScript(next);
  if (!script) throw new Error("the edited director script no longer reads back");
  const lines = directorSpokenLines(script.job);
  for (const edit of edits) {
    const spoken = lines.filter((candidate) => candidate.shot === edit.shot)[edit.line]!;
    if (spokenLineFit(spoken.text, script.spokenLanguage, spokenLineSeconds(script.job, spoken)) === "too_long") {
      return refuse("LINE_TOO_LONG", edit);
    }
  }
  if (directorVideoPrompt(script.job).length > DIRECTOR_VIDEO_PROMPT_MAX) return refuse("LINE_TOO_LONG", edits.at(-1)!);
  return { ok: true, stored: next };
}

function referenceUrl(job: DirectorJob, id: string): string | null {
  const reference = job.references.find((candidate) => candidate.id === id);
  return reference && /^https:\/\//iu.test(reference.source) ? reference.source : null;
}

/** 开场帧的出图提示词与入参（实拍图，顺序 = 提示词里的 image N）。 */
export function directorOpeningFrame(job: DirectorJob): { prompt: string; inputImageUrls: string[] } {
  const frame = job.frames.find((candidate) => candidate.id === job.video.openingFrame) ?? job.frames[0]!;
  return {
    prompt: buildFramePrompt(job, frame),
    inputImageUrls: frame.references.map((id) => referenceUrl(job, id)).filter((url): url is string => Boolean(url)),
  };
}

/**
 * 出片的参考图地址，顺序与提示词里的 image N 一一对应：实拍图在前，开场帧最后。
 * 线上不用关键帧和分镜总览图（写手不产出它们）；万一脚本里有，这里对不上号 → null，调用方按「脚本不可用」处理。
 */
export function directorVideoReferenceUrls(job: DirectorJob, openingFrameUrl: string): string[] | null {
  const urls: string[] = [];
  for (const entry of videoReferenceOrder(job)) {
    if (entry.openingFrame) urls.push(openingFrameUrl);
    else if (entry.frame) return null;
    else {
      const url = referenceUrl(job, entry.id);
      if (!url) return null;
      urls.push(url);
    }
  }
  return urls;
}

/** 整条片的出片提示词（和 `npm run director -- check` 打出来的是同一个）。 */
export function directorVideoPrompt(job: DirectorJob): string {
  return buildVideoPrompt(job);
}

/** 字幕用的口播稿：脚本里的台词按先后连起来。没有台词是空串。 */
export function directorCaptionScript(job: DirectorJob): string {
  return partScript(directorSpokenLines(job), { fromSec: 0, toSec: job.durationSec });
}

/** 没有语音识别时的字幕时间：按脚本里每句台词所在的镜头推（形状与语音识别的逐字时间相同）。 */
export function directorScriptSpeechWords(job: DirectorJob): Array<{ text: string; startMs: number; endMs: number }> {
  return scriptSpeechWords(directorSpokenLines(job), { fromSec: 0, toSec: job.durationSec });
}

export interface DirectorLineWriteInput {
  /// 商家的原话
  description: string;
  /// 商家选的台词语言；没给（旧客户端、机器接口）就看要念的那份稿子，没有稿子看描述
  spokenLanguage?: SpokenLanguage | null;
  /// 商家界面的语言：场景卡和每镜说明用它写
  interfaceLocale?: string | null;
  /// 商家选的开场；没给就看描述末尾有没有带着「换个开头」加的那一句
  openingAngle?: HookAngleId | null;
  brandName?: string | null;
  callToAction?: string | null;
  durationSec: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  /// 商家实拍图（公开 https 地址），按上传顺序
  photos: Array<{ id: string; url: string }>;
  styleTemplateId?: string | null;
  /// 商家自己写好的口播稿（有就让写手照着排，不另编）
  voiceoverScript?: string | null;
  /// 脚本 id（小写字母、数字、连字符）
  jobId: string;
}

export type DirectorLineWriteResult =
  | { ok: true; script: StoredDirectorScript; stored: Record<string, unknown> }
  | { ok: false; cause: string };

export interface DirectorLineWriteDeps {
  complete: DirectorWriterCompleter;
  now?: () => number;
  budgetMs?: number;
  callTimeoutMs?: number;
}

class WriterCallTimeout extends Error {}

/** 到点就不等了，并且把请求真的停掉：只是不再等它的话，模型那头照样写完、照样计费。 */
function callWithin<T>(call: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new WriterCallTimeout(`director writer call timed out after ${Math.round(ms / 1000)}s`));
      controller.abort();
    }, ms);
  });
  return Promise.race([call(controller.signal), timeout]).finally(() => clearTimeout(timer));
}

/**
 * 给一轮故事板写镜头脚本。任何失败（模型不可用、输出不合格、超出时间、输入不合格）都返回 ok: false + 原因，
 * 绝不抛：调用方据此明说没写成、把名额还回去，并记一条降级。
 */
export async function writeDirectorScriptForStoryboard(
  input: DirectorLineWriteInput,
  deps: DirectorLineWriteDeps,
): Promise<DirectorLineWriteResult> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const budgetMs = deps.budgetMs ?? DIRECTOR_LINE_WRITER_BUDGET_MS;
  const callTimeoutMs = deps.callTimeoutMs ?? DIRECTOR_LINE_WRITER_CALL_TIMEOUT_MS;
  const remaining = () => budgetMs - (now() - startedAt);
  const narration = input.voiceoverScript?.trim();
  /// 「换个开头」以前是在描述后面补一句话：认出来、从描述里拿掉，按单独一栏交给写手
  const description = stripHookAngle(input.description);
  const opening = input.openingAngle ?? detectHookAngle(input.description);
  const style = directorStyle(input.styleTemplateId);
  const writerInput: DirectorWriterInput = {
    description: description.slice(0, 4_000),
    photos: input.photos.slice(0, DIRECTOR_LINE_MAX_PHOTOS),
    durationSec: input.durationSec === 30 ? 30 : 15,
    aspectRatio: input.aspectRatio,
    spokenLanguage: input.spokenLanguage ?? guessSpokenLanguage(narration || description, "en-CA"),
    cardLanguage: normalizeSpokenLanguage(input.interfaceLocale) ?? undefined,
    merchantScript: narration?.slice(0, 4_000),
    openingBrief: opening ? DIRECTOR_OPENING_BRIEFS[opening] : undefined,
    brandName: input.brandName?.trim().slice(0, 80),
    cta: input.callToAction?.trim().slice(0, 120),
    /// 选了风格：片种和拍法要求都照风格卡；没选就两样都不给，由写手按商品定
    ...(style ? { genre: style.genre, styleBrief: directorStyleBrief(style.id) ?? undefined } : {}),
  };
  const call = async (args: Parameters<DirectorWriterCompleter>[0]) => {
    const room = remaining();
    if (room <= 5_000) throw new Error("director writer ran out of its time budget");
    const result = await callWithin((signal) => deps.complete({ ...args, signal }), Math.min(callTimeoutMs, room));
    complete.model = deps.complete.model;
    return result;
  };
  let firstCall = true;
  const complete: DirectorWriterCompleter = async (args) => {
    /// 第一稿就没等到：手上还什么都没有，剩下的时间够再写一稿就再试一次。后面的稿子不重来——前一稿多半已经能用
    const mayRetry = firstCall;
    firstCall = false;
    try {
      return await call(args);
    } catch (error) {
      if (!mayRetry || !(error instanceof WriterCallTimeout) || remaining() < DIRECTOR_LINE_MIN_ROOM_FOR_NEXT_DRAFT_MS) throw error;
      console.warn(`[director-line] first draft: ${error.message}, trying once more`);
      return call(args);
    }
  };
  try {
    const result = await writeDirectorJob(writerInput, {
      complete,
      jobId: input.jobId,
      /// 开场帧带的是同一组图：出图一次最多 6 张，所以带给出片模型的实拍图也不超过 6 张（加开场帧 7 张）
      maxVideoPhotos: DIRECTOR_LINE_MAX_PHOTOS,
      outOfTime: () => remaining() < DIRECTOR_LINE_MIN_ROOM_FOR_NEXT_DRAFT_MS,
      onAttempt: (event) => {
        console.log(
          `[director-line] draft ${event.attempt}: ${event.outcome}${event.problems.length > 0 ? ` (${event.problems.length} to fix)` : ""}`,
        );
      },
    });
    if (!result.ok) {
      return { ok: false, cause: `director writer ${result.reason} after ${result.attempts} draft(s): ${result.lastErrors.slice(0, 3).join(" | ")}` };
    }
    /// 出片要的每张图都得是公开的 https 地址，而且提示词在供应商上限之内——这里不满足就别往下走
    const frame = directorOpeningFrame(result.job);
    if (frame.inputImageUrls.length !== (result.job.frames[0]?.references.length ?? 0)) {
      return { ok: false, cause: "director script references a photo without a public https address" };
    }
    const packed = {
      job: result.job,
      scenario: result.scenario,
      model: result.model,
      attempts: result.attempts,
      warnings: result.lint.warnings,
      shotNotes: result.shotNotes,
    };
    const stored = packDirectorScript(packed);
    const script = readStoredDirectorScript(stored);
    if (!script) return { ok: false, cause: "director script did not survive a store round-trip" };
    return { ok: true, script, stored };
  } catch (error) {
    return { ok: false, cause: error instanceof Error ? error.message : String(error) };
  }
}
