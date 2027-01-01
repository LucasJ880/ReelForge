import { pickLocale, type Locale, type Localized } from "@/i18n/config";
import {
  AUTO_RETRY_SCHEDULED_CLASS,
  AUTO_RETRY_SUBMITTED_CLASS,
  isUnconfirmedFailureClass,
} from "./refund-auto-retry-policy";

/**
 * 片子还在做、但有件事要照实告诉商家（2026-12-31）。纯函数，客户端可用。
 *
 * 以前这三种情况页面上都只有一条照常往前走的进度条：查不到进度、模型已经报了失败在等确认、
 * 第一次没成系统已经重新开始。商家看到的是「生成中」，实际上等的是别的事。
 */
export type FilmFollowState = "progress_unreachable" | "failure_unconfirmed" | "restarted";

/// 连续这么多次查不到进度才说：偶尔一次下一分钟就好了，不拿来吓人
export const PROGRESS_UNREACHABLE_MIN_ERRORS = 3;

export function filmFollowState(job: {
  status: string;
  pollErrors: number;
  submissionErrorClass: string | null;
}): FilmFollowState | null {
  if (job.status !== "RUNNING" && job.status !== "QUEUED") return null;
  if (isUnconfirmedFailureClass(job.submissionErrorClass)) return "failure_unconfirmed";
  if (job.pollErrors >= PROGRESS_UNREACHABLE_MIN_ERRORS) return "progress_unreachable";
  if (
    job.submissionErrorClass === AUTO_RETRY_SCHEDULED_CLASS ||
    job.submissionErrorClass === AUTO_RETRY_SUBMITTED_CLASS
  ) {
    return "restarted";
  }
  return null;
}

const FILM_FOLLOW_TEXT: Localized<Record<FilmFollowState, string>> = {
  "zh-CN": {
    progress_unreachable: "暂时查不到视频模型那边的进度。你的片子还在排队，我们每分钟都会再查一次。",
    failure_unconfirmed: "视频模型报告出了问题。我们正在确认，之后会退回额度，或者重新开始这条片。",
    restarted: "第一次生成在视频模型那边失败了，我们已自动重新开始，不额外扣额度，通常还需 10–20 分钟。",
  },
  "en-US": {
    progress_unreachable:
      "We can't reach the video model for progress right now. Your video is still in the queue and we check every minute.",
    failure_unconfirmed:
      "The video model reported a problem. We're confirming it now and will return your credit or restart the video.",
    restarted:
      "The first attempt failed on the video model's side. We've restarted it automatically at no extra cost. This usually takes another 10 to 20 minutes.",
  },
};

export function filmFollowText(state: FilmFollowState, locale: Locale): string {
  return pickLocale(FILM_FOLLOW_TEXT, locale)[state];
}
