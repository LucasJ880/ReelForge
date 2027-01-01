import { isCurrentSegmentJob, type SegmentRowShape } from "./segment-redo";

/**
 * 整条取消的判据：成品库的按钮和取消接口用同一份（纯函数，不引服务端模块）。
 * 从排队到成片做好之前都能取消；成片出来以后只能停掉重拍或重新合成，那是另外两种取消。
 */

/** 还没结束的片段：取消就是停掉它。 */
export const CANCELLABLE_JOB_STATUSES = ["QUEUED", "PAUSED", "RUNNING"] as const;

/** 成片还没合成好：排队等着，或者正在合成。 */
export const COMPOSING_STATUSES = ["PENDING", "STITCHING"] as const;

interface CancellableFilm {
  jobs: ReadonlyArray<SegmentRowShape & { status: string }>;
  finalVideo?: { status: string; previousStitchedVideoUrl?: string | null } | null;
}

const has = (statuses: readonly string[], status: string) => statuses.includes(status);

/** 片段都拍好了，第一版成片还在合成。旧片还在的（换字幕、换一段）不算。 */
export function isComposingFirstCut({ jobs, finalVideo }: CancellableFilm): boolean {
  const current = jobs.filter(isCurrentSegmentJob);
  return (
    finalVideo != null &&
    has(COMPOSING_STATUSES, finalVideo.status) &&
    !finalVideo.previousStitchedVideoUrl &&
    current.length > 0 &&
    current.every((job) => job.status === "SUCCEEDED")
  );
}

export function canCancelFilm(film: CancellableFilm): boolean {
  return film.jobs.some((job) => isCurrentSegmentJob(job) && has(CANCELLABLE_JOB_STATUSES, job.status)) || isComposingFirstCut(film);
}
