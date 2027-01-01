import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import { SubmissionReconciliationRequiredError } from "../src/lib/api/customer-generation-error";
import { describeFilmFailure, filmFailedAt, type FilmFailureJob } from "../src/lib/library/film-failure";
import { retryFailedVideoJob, __test__ as videoTest } from "../src/lib/services/video-service";
import { SegmentRedoRejectedError } from "../src/lib/video-generation/segment-redo";

/**
 * 没成的片（reliability-ops 11 · creation-ux 7）：页面只摆服务端真会接受的动作。
 * 之前「再生成一次」在提交确认未知、线路已下线的片上照样出现，点了只得到一句「不能重试」。
 */
const job = (overrides: Partial<FilmFailureJob> = {}): FilmFailureJob => ({
  status: "FAILED",
  submissionState: "ACCEPTED",
  submissionErrorClass: null,
  submitAttempts: 1,
  externalJobId: "task-1",
  errorMessage: "[provider:failed] internal error",
  videoRouteSnapshot: "buddy",
  videoProviderAdapterSnapshot: "shuyu",
  ...overrides,
});
const film = (jobs: FilmFailureJob[], finalVideoStatus: string | null = "PENDING", segmentCount = 1, ffmpegError: string | null = null) =>
  describeFilmFailure({ jobs, finalVideo: finalVideoStatus ? { status: finalVideoStatus, ffmpegError } : null, segmentCount });

test("断在哪儿：拍摄失败、超时、内容检查、素材读不了、只差合成、根本没开始，各说各的", () => {
  assert.deepEqual(film([job()]), { cause: "video_model", retryBlocked: null });
  assert.equal(film([job({ errorMessage: "[watchdog:timeout] 超过全局 deadline" })]).cause, "timeout");
  assert.equal(film([job({ errorMessage: "[provider:failed] output blocked by safety policy" })]).cause, "content_check");
  assert.equal(film([job({ errorMessage: "[provider:failed] 内容审核未通过" })]).cause, "content_check");
  assert.equal(film([job({ errorMessage: "[provider:failed] reference image not found" })]).cause, "photo_missing");
  assert.deepEqual(film([job({ status: "SUCCEEDED", errorMessage: null })], "FAILED"), { cause: "finishing", retryBlocked: null });
  /// 拍回来的画面本身用不了：接口会拒绝再合成（retryStitch），页面只能给「再做一条」
  const footage = [job({ status: "SUCCEEDED", errorMessage: null })];
  for (const code of ["VOICEOVER_TRACK_MISSING: no audio stream", "CLIP_UNREADABLE: clip #0", "CLIP_HAS_NO_VIDEO", "CLIP_SOURCE_GONE: 403"]) {
    assert.deepEqual(film(footage, "FAILED", 1, code), { cause: "unusable_footage", retryBlocked: "unusable_footage" }, code);
  }
  assert.equal(film(footage, "FAILED", 1, "ffmpeg exited with code 1").retryBlocked, null, "一时的问题，从最后一步接着做就行");
  /// 一个分段任务都没建出来：重试接口什么都不会做，不能摆「再试一次」
  assert.deepEqual(film([], null), { cause: "never_started", retryBlocked: "nothing_to_retry" });
  assert.equal(film([job({ status: "SUCCEEDED" })], "READY").retryBlocked, "nothing_to_retry", "被驳回的旧记录没有失败环节可续跑");
  assert.equal(film([job({ status: "SUCCEEDED" })], "FAILED", 2).retryBlocked, "nothing_to_retry", "段数不齐，合成也续不了");
});

test("没成是哪一刻：看失败的成片和分段，取最晚的；没有时间戳就说不知道", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 31, 12, minute));
  const failedAt = filmFailedAt({
    finalVideo: { status: "FAILED", finishedAt: at(9) },
    videoJobs: [{ status: "FAILED", finishedAt: at(5) }, { status: "SUCCEEDED", finishedAt: at(20) }],
  });
  assert.equal(failedAt?.toISOString(), at(9).toISOString(), "拍成的那一段多晚都不算");
  assert.equal(filmFailedAt({ finalVideo: null, videoJobs: [{ status: "FAILED", finishedAt: null }] }), null);
});

/** 照着真的重试函数走一遍：供应商说「失败了」，能走到重新提交就算服务端接受。 */
async function serverAccepts(t: TestContext, row: FilmFailureJob): Promise<boolean> {
  const resubmitting = new Error("走到重新提交了");
  const patch = (target: unknown, values: Record<string, unknown>) => {
    const model = target as Record<string, unknown>;
    for (const [key, value] of Object.entries(values)) {
      const original = model[key];
      model[key] = value;
      t.after(() => { model[key] = original; });
    }
  };
  const stop = async () => { throw resubmitting; };
  patch(db.videoJob, {
    findUnique: async () => ({
      id: "job-1", videoBriefId: "brief-1", batchJobId: null, provider: "SEEDANCE_T2V", videoModelSnapshot: "studio-video",
      segmentIndex: 0, finalVideoId: "final-1", replacesJobId: null, supersededAt: null, dispatchQuarantineDecision: null,
      createdAt: new Date("2026-12-01T00:00:00.000Z"), videoBrief: {}, ...row,
    }),
    updateMany: async ({ data }: { data: Record<string, unknown> }) => ("lastProviderStatus" in data ? { count: 1 } : stop()),
    update: stop,
  });
  patch(db.videoBrief, { findUnique: stop });
  patch(db.finalVideo, { update: stop, findUnique: stop });
  videoTest.__setStatusFetcherForTests(async () => ({ jobId: "task-1", status: "failed", rawProviderStatus: "failed" }));
  t.after(() => videoTest.__setStatusFetcherForTests(null));
  try {
    await retryFailedVideoJob("job-1");
  } catch (error) {
    if (error === resubmitting) return true;
    if (error instanceof SubmissionReconciliationRequiredError || error instanceof SegmentRedoRejectedError) return false;
    throw error;
  }
  return true;
}

test("按钮和服务端是同一套判断：页面说能重试的，重试函数真的会走到重新提交；说不能的，真的会被拒绝", async (t) => {
  const matrix: Array<[string, FilmFailureJob, ReturnType<typeof film>["retryBlocked"]]> = [
    ["供应商确认失败", job(), null],
    ["提交被拒", job({ submissionState: "REJECTED", externalJobId: null }), null],
    ["从没提交过", job({ submissionState: "NOT_STARTED", submitAttempts: 0, externalJobId: null }), null],
    ["旧的画面质检失败", job({ externalJobId: null, errorMessage: "[frame-qa] 检测到异常文字" }), null],
    ["提交确认未知", job({ submissionState: "ACK_UNKNOWN", externalJobId: null }), "unconfirmed"],
    ["查状态没查到，标成确认未知", job({ submissionState: "ACK_UNKNOWN" }), "unconfirmed"],
    ["提交卡在半路", job({ submissionState: "SUBMITTING", externalJobId: null }), "unconfirmed"],
    ["提交过但没有任务号", job({ submissionState: "NOT_STARTED", submitAttempts: 1, externalJobId: null }), "unconfirmed"],
    ["Runway 线路已下线", job({ videoRouteSnapshot: "runway", videoProviderAdapterSnapshot: "runway" }), "retired_route"],
    ["直连线路已下线", job({ videoProviderAdapterSnapshot: "byteplus" }), "retired_route"],
  ];
  for (const [name, row, expected] of matrix) {
    assert.equal(film([row]).retryBlocked, expected, name);
    assert.equal(await serverAccepts(t, row), expected === null, `${name}：页面与服务端要一致`);
  }
  assert.equal(film([job({ submissionState: "ACK_UNKNOWN" })]).cause, "unconfirmed");
});
