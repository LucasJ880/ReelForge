/**
 * 合成没成之后还能不能再合成——纯规则，页面和服务端共用，不带 ffmpeg 也不碰库。
 *
 * FinalVideo.ffmpegError 以稳定的机器码开头（stitch-pipeline 的 StitchCompositionError、下载器的
 * CLIP_SOURCE_GONE）。断线、存储抖动这类过一会儿就好，系统自己会再来；下面几种是拍好的片段本身不能用，
 * 合成多少次都一样，只能用同样的素材再做一条。
 */
export const CLIP_SOURCE_GONE = "CLIP_SOURCE_GONE";

const UNUSABLE_CLIP_CODES: ReadonlySet<string> = new Set([
  /// 该有人说话的片段没有声音
  "VOICEOVER_TRACK_MISSING",
  "CLIP_UNREADABLE",
  "CLIP_HAS_NO_VIDEO",
  "CLIP_DURATION_UNKNOWN",
  CLIP_SOURCE_GONE,
]);

/** 片段本身不能用：页面不摆「再试一次」，接口也拒绝。 */
export function isClipUnusable(ffmpegError: string | null | undefined): boolean {
  return UNUSABLE_CLIP_CODES.has((ffmpegError ?? "").split(":", 1)[0]);
}

const TAKE_NOT_COMPOSED = "[take-not-composed] ";

/** 重拍的那一段拍好了、却没能合成进成片：写在那一段的 errorMessage 上，后面跟着合成的报错。 */
export const takeNotComposedError = (ffmpegError: string): string => `${TAKE_NOT_COMPOSED}${ffmpegError}`.slice(0, 500);

/** 是不是这样退回来的一段；是的话，画面还能不能用（能用的再试一次只要重新合成，不能用的要重新拍）。 */
export function takeNotComposed(errorMessage: string | null | undefined): "finishing" | "unusable_footage" | null {
  if (!errorMessage?.startsWith(TAKE_NOT_COMPOSED)) return null;
  return isClipUnusable(errorMessage.slice(TAKE_NOT_COMPOSED.length)) ? "unusable_footage" : "finishing";
}

/** 画面都拍好了、只差合成却没合成：记在 VideoBrief.errorMessage 上，给查库的人看。 */
export const BRIEF_STITCH_FAILED_MESSAGE =
  "视频片段已生成，但最终合成未完成。点击「重试」可从已有片段继续，不会重新生成。";
