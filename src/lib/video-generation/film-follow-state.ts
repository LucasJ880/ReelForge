import {
  AUTO_RETRY_SCHEDULED_CLASS,
  AUTO_RETRY_SUBMITTED_CLASS,
  isUnconfirmedFailureClass,
} from "./refund-auto-retry-policy";

/**
 * 片子还在做、但有件事要照实告诉商家（2026-12-31）。纯函数，客户端可用；怎么说在 film-page-copy.ts。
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
