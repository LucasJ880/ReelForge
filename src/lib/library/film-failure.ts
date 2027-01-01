import { FRAME_QA_ERROR_PREFIX, classifyCustomerGenerationError } from "@/lib/api/customer-generation-error";
import { looksLikeContentRefusal } from "@/lib/video-generation/refund-auto-retry-policy";
import { isClipUnusable, takeNotComposed } from "@/lib/video-generation/stitch-failure";
import { isRetiredVideoProviderAdapter, isRetiredVideoRouteId } from "@/lib/video-generation/video-route-registry";

/** 这条片断在哪儿，只分到客户听得懂、而且下一步不一样的几类。 */
export const FILM_FAILURE_CAUSES = [
  "video_model",
  "timeout",
  "content_check",
  "photo_missing",
  /// 画面都拍好了，只差最后合成（配字幕、收尾）
  "finishing",
  /// 拍回来的画面本身坏了、缺了，合成多少次都不会成
  "unusable_footage",
  "never_started",
  /// 提交有没有被供应商收下还没弄清
  "unconfirmed",
] as const;
export type FilmFailureCause = (typeof FILM_FAILURE_CAUSES)[number];

/** 「照同一份脚本再试一次」为什么不能点。能点就是 null。 */
export const FILM_RETRY_BLOCKS = ["unconfirmed", "retired_route", "unusable_footage", "nothing_to_retry"] as const;
export type FilmRetryBlock = (typeof FILM_RETRY_BLOCKS)[number];

/** 判断要用到的任务字段：成品库和「需要处理」两处查询都取这一份。 */
export const FILM_FAILURE_JOB_SELECT = {
  status: true,
  submissionState: true,
  submissionErrorClass: true,
  submitAttempts: true,
  externalJobId: true,
  errorMessage: true,
  videoRouteSnapshot: true,
  videoProviderAdapterSnapshot: true,
} as const;

export interface FilmFailureJob {
  status: string;
  submissionState: string;
  submissionErrorClass: string | null;
  submitAttempts: number;
  externalJobId: string | null;
  errorMessage: string | null;
  videoRouteSnapshot: string | null;
  videoProviderAdapterSnapshot: string | null;
}

/** 供应商可能已经收下这一单：服务端不会再提交一次（retryFailedVideoJob 抛 SubmissionReconciliationRequiredError）。 */
function submissionUnconfirmed(job: FilmFailureJob): boolean {
  if (job.submissionState === "SUBMITTING" || job.submissionState === "ACK_UNKNOWN") return true;
  /// 有供应商任务号就能先去查；旧的画面质检失败是确定的结果
  if (job.externalJobId || job.errorMessage?.startsWith(FRAME_QA_ERROR_PREFIX)) return false;
  return job.submissionState !== "REJECTED" && !(job.submissionState === "NOT_STARTED" && job.submitAttempts === 0);
}

/**
 * 一条没成的片：断在哪儿、能不能照原脚本再试。判断顺序与重试接口（render-retry 的 all: true）一致：
 * 接口会拒绝、或者什么都不会发生的，页面就不摆那个按钮。jobs 只传现在这条片用的分段（不含重做候选和被换掉的旧段）。
 */
export function describeFilmFailure(film: {
  jobs: readonly FilmFailureJob[];
  finalVideo: { status: string; ffmpegError: string | null } | null;
  segmentCount: number;
}): { cause: FilmFailureCause; retryBlocked: FilmRetryBlock | null } {
  const failed = film.jobs.filter((job) => job.status === "FAILED");
  if (failed.length === 0) {
    const footageDone = film.jobs.length > 0 && film.jobs.length === film.segmentCount
      && film.jobs.every((job) => job.status === "SUCCEEDED");
    if (footageDone && film.finalVideo?.status === "FAILED") {
      return isClipUnusable(film.finalVideo.ffmpegError)
        ? { cause: "unusable_footage", retryBlocked: "unusable_footage" }
        : { cause: "finishing", retryBlocked: null };
    }
    return { cause: film.jobs.length === 0 ? "never_started" : "video_model", retryBlocked: "nothing_to_retry" };
  }
  const retryBlocked = failed.some(
    (job) => isRetiredVideoRouteId(job.videoRouteSnapshot) || isRetiredVideoProviderAdapter(job.videoProviderAdapterSnapshot),
  )
    ? "retired_route"
    : failed.some(submissionUnconfirmed)
      ? "unconfirmed"
      : null;
  return { cause: retryBlocked === "unconfirmed" ? "unconfirmed" : segmentFailureCause(failed[0]!), retryBlocked };
}

/** 没成的那一刻：失败成片 / 失败分段的 finishedAt 取较晚者；都没有时间戳是 null。 */
export function filmFailedAt(film: {
  finalVideo: { status: string; finishedAt: Date | null } | null;
  videoJobs: ReadonlyArray<{ status: string; finishedAt: Date | null }>;
}): Date | null {
  const moments = [film.finalVideo, ...film.videoJobs].flatMap((part) =>
    part?.status === "FAILED" && part.finishedAt ? [part.finishedAt.getTime()] : [],
  );
  return moments.length > 0 ? new Date(Math.max(...moments)) : null;
}

/** 原样再试多半还是一样的（没过安全检查、照片读不出来）：先请商家改，再试放后面。 */
export function needsChangeFirst(cause: FilmFailureCause): boolean {
  return cause === "content_check" || cause === "photo_missing";
}

/** 一个失败的分段为什么没成。 */
function segmentFailureCause(job: { errorMessage?: string | null }): FilmFailureCause {
  if (looksLikeContentRefusal(job.errorMessage)) return "content_check";
  const code = classifyCustomerGenerationError({ status: "FAILED", errorMessage: job.errorMessage })?.code;
  if (code === "ASSET_MISSING") return "photo_missing";
  return code === "PROVIDER_TIMEOUT" ? "timeout" : "video_model";
}

/** 重拍没成的那一段：为什么、能不能直接再试一次（供应商收没收下还没弄清的，接口不会再提交）。 */
export function describeTakeFailure(job: FilmFailureJob): { cause: FilmFailureCause; canRetry: boolean } {
  const notComposed = takeNotComposed(job.errorMessage);
  if (notComposed) return { cause: notComposed, canRetry: true };
  return submissionUnconfirmed(job)
    ? { cause: "unconfirmed", canRetry: false }
    : { cause: segmentFailureCause(job), canRetry: true };
}
