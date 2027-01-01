import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { SubmissionReconciliationRequiredError } from "../src/lib/api/customer-generation-error";
import { sweepStuckTasks } from "../src/lib/services/sweep-service";
import {
  __test__ as videoTest,
  reconcileBriefRenderStatus,
  retryFailedVideoJob,
} from "../src/lib/services/video-service";
import { ACK_RECONCILE_ERROR_CLASS } from "../src/lib/video-generation/ack-reconcile-policy";
import { AUTO_RETRY_SCHEDULED_CLASS } from "../src/lib/video-generation/refund-auto-retry-policy";
import { chargedAmount, filmInProgress, installFilmDb, type FilmDb, type FilmStore, type Row } from "./helpers/film-db";

/**
 * 每分钟的清扫替谁收口（2026-12-31，审计 reliability-ops 8、12、13、19）：提交途中进程没了、任务结束了却没汇总到片子上。
 * 状态都停在「出片中」，额度就一直退不了。库是内存的、供应商是替身，零计费。
 */

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

function setup(t: TestContext, rows: Partial<FilmStore>): FilmDb & { alerts: string[]; lookups: string[] } {
  const alerts: string[] = [];
  const lookups: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    const line = args.join(" ");
    if (line.startsWith("[ops-alert]")) alerts.push(line);
  });
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "log", () => {});
  /// 清扫末尾的返还只在有库时跑；地址是假的，这份测试里没有一次真的连接
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://nobody@127.0.0.1:1/none";
  videoTest.__setSubmitterForTests(async () => assert.fail("清扫绝不能提交付费任务"));
  videoTest.__setStatusFetcherForTests(async (jobId) => {
    lookups.push(jobId);
    return { jobId, status: "processing", rawProviderStatus: "processing" };
  });
  t.after(() => {
    videoTest.__setSubmitterForTests(null);
    videoTest.__setStatusFetcherForTests(null);
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
  return Object.assign(installFilmDb(t, rows), { alerts, lookups });
}

const submittingSince = (minutes: number): Row => ({
  submissionState: "SUBMITTING", externalJobId: null, submittedAt: minutesAgo(minutes), startedAt: minutesAgo(minutes),
});

test("the server died while a film was being sent: after 15 minutes it says so, someone is told, and the credit is back once", async (t) => {
  const film = setup(t, filmInProgress({ job: submittingSince(16) }));
  const [first, second] = await Promise.all([sweepStuckTasks(), sweepStuckTasks()]);

  assert.deepEqual([...first.lostSubmissions!, ...second.lostSubmissions!], ["job-1"], "两台机器同时清扫，只收一次");
  const job = film.store.videoJob[0];
  assert.equal(job.status, "FAILED");
  assert.equal(job.submissionState, "ACK_UNKNOWN", "供应商建没建单没人知道：不能说成普通超时、请商家再付一次");
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  assert.equal(film.alerts.length, 1);
  assert.equal(chargedAmount(film.store), 0);

  await sweepStuckTasks();
  assert.equal(chargedAmount(film.store), 0);
  await assert.rejects(retryFailedVideoJob("job-1"), SubmissionReconciliationRequiredError);
  assert.notEqual(job.submissionErrorClass, ACK_RECONCILE_ERROR_CLASS, "同键对账只认传输层超时，不来碰它");
});

test("a film still being sent is left alone", async (t) => {
  const film = setup(t, filmInProgress({ job: submittingSince(14) }));
  assert.deepEqual((await sweepStuckTasks()).lostSubmissions, []);
  assert.equal(film.store.videoJob[0].status, "RUNNING");
  assert.equal(chargedAmount(film.store), 2);
});

test("the film's jobs are over but the film still says it is being made: settled, and the credit is back", async (t) => {
  const film = setup(t, filmInProgress({
    job: { status: "FAILED", finishedAt: minutesAgo(10), userSafeError: "视频生成失败" },
    brief: { updatedAt: minutesAgo(10) },
  }));
  assert.deepEqual((await sweepStuckTasks()).resettledBriefs, ["brief-1"]);
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  assert.equal(chargedAmount(film.store), 0);
  assert.deepEqual((await sweepStuckTasks()).resettledBriefs, []);
});

test("a cancelled film that a late answer put back to being made is closed again", async (t) => {
  const film = setup(t, filmInProgress({
    job: { status: "CANCELLED", submissionErrorClass: "customer_cancelled", finishedAt: minutesAgo(10) },
    brief: { updatedAt: minutesAgo(10) },
  }));
  await sweepStuckTasks();
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  assert.match(film.store.videoBrief[0].errorMessage, /取消/);
  assert.equal(chargedAmount(film.store), 0);
});

test("films that are running, just finished, or waiting for a redo are not touched", async (t) => {
  for (const rows of [
    filmInProgress({ brief: { updatedAt: minutesAgo(10) } }),
    filmInProgress({ job: { status: "FAILED", finishedAt: new Date() }, brief: { updatedAt: minutesAgo(1) } }),
    /// 还没换上的重做失败了：成片那一段好好的
    filmInProgress({ job: { status: "FAILED", replacesJobId: "job-0", finalVideoId: null, finishedAt: minutesAgo(10) }, brief: { updatedAt: minutesAgo(10) } }),
  ]) {
    await t.test("left alone", async (inner) => {
      const film = setup(inner, rows);
      assert.deepEqual((await sweepStuckTasks()).resettledBriefs, []);
      assert.equal(film.store.videoBrief[0].status, "RENDERING");
    });
  }
});

test("a second attempt that was scheduled and never sent ends as a failure the merchant can retry", async (t) => {
  const film = setup(t, filmInProgress({
    job: {
      submissionState: "NOT_STARTED", submissionErrorClass: AUTO_RETRY_SCHEDULED_CLASS, externalJobId: null, retryCount: 1,
      timeoutAt: minutesAgo(30),
    },
  }));
  assert.deepEqual((await sweepStuckTasks()).timedOutJobs, ["job-1"]);
  const job = film.store.videoJob[0];
  assert.equal(job.status, "FAILED");
  assert.notEqual(job.submissionErrorClass, AUTO_RETRY_SCHEDULED_CLASS);
  assert.notEqual(job.submissionState, "ACK_UNKNOWN");
  assert.equal(chargedAmount(film.store), 0);
});

test("a film past its time limit that was asked about a moment ago is not asked about twice in the same minute", async (t) => {
  const film = setup(t, filmInProgress({ job: { timeoutAt: minutesAgo(10), lastCheckedAt: minutesAgo(1) } }));
  await sweepStuckTasks();
  assert.deepEqual(film.lookups, []);
  film.store.videoJob[0].lastCheckedAt = minutesAgo(4);
  await sweepStuckTasks();
  assert.deepEqual(film.lookups, ["task-1"]);
  assert.equal(film.store.videoJob[0].status, "RUNNING");
});

test("opening a film's page never changes how it ended", async (t) => {
  const done = { status: "SUCCEEDED", finishedAt: minutesAgo(10), outputVideoUrl: "https://blob.example.test/film.mp4" };
  for (const [name, rows, status] of [
    ["ready", filmInProgress({ job: done, brief: { status: "QA_PENDING", finalVideoUrl: "https://blob.example.test/final.mp4" }, finalVideo: { status: "READY", segmentCount: 1 } }), "QA_PENDING"],
    ["joining failed", filmInProgress({ job: done, brief: { status: "RENDER_FAILED" }, finalVideo: { status: "FAILED", segmentCount: 1 } }), "RENDER_FAILED"],
  ] as const) {
    await t.test(name, async (inner) => {
      const film = setup(inner, rows);
      await reconcileBriefRenderStatus("brief-1");
      assert.equal(film.store.videoBrief[0].status, status);
    });
  }
});
