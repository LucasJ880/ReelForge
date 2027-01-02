import type { DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import { STORYBOARD_FRAME_MAX_REGENERATIONS } from "@/lib/video-generation/storyboard-frame-inputs";

/** 服务端给的一张开场画面。 */
export interface StoryboardFrameView {
  id: string;
  ordinal: number;
  attempt: number;
  prompt: string;
  status: string;
  imageUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  /** 供应商那边的账还没对清时是 false */
  canRegenerate?: boolean;
  /** 这一张还能重画几次（服务端算好的） */
  redrawsLeft?: number;
  /** 上一次重画没画成，现在摆着的是之前那一张 */
  redrawFailed?: boolean;
  /** 这一张还没好的话已经等了多少秒（服务端按服务器时间算好的） */
  waitedSec?: number | null;
}

/** 服务端给的一份脚本和它的开场画面。 */
export interface StoryboardRunView {
  id: string;
  status: string;
  durationSec: number;
  aspectRatio: string;
  errorCode: string | null;
  errorMessage: string | null;
  canApprove: boolean;
  /** 选定开场画面之前，脚本里的台词还能改字 */
  canEditLines?: boolean;
  /** 2026-11-17 之前的老故事板没有脚本：现在已经拍不了 */
  director?: DirectorScriptView | null;
  /** 现在有几张开场画面：选定之前是候选张数，选定之后是 1 */
  openingCandidates?: number;
  frames: StoryboardFrameView[];
}

/** 出图等了这么久还没好，就算「比平时慢」（平时一两分钟）。 */
export const FRAMES_SLOW_AFTER_SEC = 4 * 60;

export const frameDone = (frame: StoryboardFrameView | undefined) => frame?.status === "SUCCEEDED";

/** 这一轮该有几张开场画面。 */
export function expectedFrames(run: StoryboardRunView): number {
  return Math.max(1, run.openingCandidates ?? 1);
}

/** 还没选定、要从几张开场画面里挑一张。 */
export function choosingOpeningFrame(run: StoryboardRunView): boolean {
  return expectedFrames(run) > 1 && run.status !== "APPROVED";
}

/**
 * 第几张位置上的那一张。只剩一张时（选定之后，或者只出一张的轮次）直接取它：
 * 选中的可能是第 2 张候选，序号不是 0，按序号去找会找不到。
 */
export function frameAt(run: StoryboardRunView, ordinal: number): StoryboardFrameView | undefined {
  return expectedFrames(run) === 1 ? run.frames[0] : run.frames.find((frame) => frame.ordinal === ordinal);
}

/** 还在画的几张里等得最久的那一张等了几分钟；没有在画的 → null。 */
export function slowestPendingFrameMinutes(frames: readonly StoryboardFrameView[]): number | null {
  const waits = frames
    .map((frame) => frame.waitedSec)
    .filter((sec): sec is number => typeof sec === "number" && Number.isFinite(sec) && sec >= 0);
  return waits.length === 0 ? null : Math.floor(Math.max(...waits) / 60);
}

/** 这一张还能重画几次：服务端说了算；还没带这一项的答复，照重画过几次来算。 */
export function redrawsLeft(frame: Pick<StoryboardFrameView, "attempt" | "redrawsLeft">): number {
  return frame.redrawsLeft ?? Math.max(0, STORYBOARD_FRAME_MAX_REGENERATIONS - (frame.attempt - 1));
}
