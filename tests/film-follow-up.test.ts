import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  __test__ as videoTest,
  pollRunningJobs,
  reconcileVideoJob,
} from "../src/lib/services/video-service";
import { evaluateDispatchBreaker } from "../src/lib/services/dispatch-breaker";
import { CUSTOMER_CANCELLED_CLASS } from "../src/lib/services/single-video-cancel-service";
import { filmFollowState } from "../src/lib/video-generation/film-follow-state";
import { LOCALES } from "../src/i18n/config";
import { getFilmPageCopy } from "../src/i18n/film-page-copy";
import { filmInProgress, filmsInProgress, installFilmDb, type FilmDb, type FilmStore } from "./helpers/film-db";

/**
 * 提交之后怎么跟进一条付费的片（2026-12-31，审计 reliability-ops 1、3、8、18）：
 * 查不到进度不等于失败；放弃了也还会去找；供应商报了失败要照实说、有期限地等。
 */

type Lookup = Awaited<ReturnType<NonNullable<Parameters<typeof videoTest.__setStatusFetcherForTests>[0]>>>;
const answer = (rawProviderStatus: string, status: Lookup["status"], extra: Partial<Lookup> = {}) =>
  async (jobId: string): Promise<Lookup> => ({ jobId, status, rawProviderStatus, ...extra });
const unreachable = async (): Promise<never> => { throw new Error("ETIMEDOUT"); };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

function setup(t: TestContext, rows: Partial<FilmStore>): FilmDb & { alerts: string[] } {
  const alerts: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    const line = args.join(" ");
    if (line.startsWith("[ops-alert]")) alerts.push(line);
  });
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "log", () => {});
  t.after(() => {
    videoTest.__setStatusFetcherForTests(null);
    videoTest.__setSubmitterForTests(null);
  });
  videoTest.__setSubmitterForTests(async () => assert.fail("跟进进度时绝不能提交付费任务"));
  return Object.assign(installFilmDb(t, rows), { alerts });
}

test("the supplier's status page is down for an hour: every film keeps running, and someone is told", async (t) => {
  const db = setup(t, filmsInProgress([{}, {}, {}]));
  videoTest.__setStatusFetcherForTests(unreachable);
  for (let minute = 0; minute < 60; minute += 1) await pollRunningJobs();
  assert.deepEqual(db.store.videoJob.map((job) => [job.status, job.pollErrors]), [["RUNNING", 60], ["RUNNING", 60], ["RUNNING", 60]]);
  assert.ok(db.store.videoBrief.every((brief) => brief.status === "RENDERING"));
  assert.ok(db.alerts.some((line) => line.includes("provider_status_unreachable")), db.alerts.join("\n"));

  videoTest.__setStatusFetcherForTests(answer("completed", "completed", { videoUrl: "https://assets.example.test/film.mp4" }));
  await pollRunningJobs();
  assert.ok(db.store.videoJob.every((job) => job.status === "SUCCEEDED" && job.pollErrors === 0));
});

test("unreachable for hours past the deadline: the film is given up, and still delivered when the supplier is back", async (t) => {
  const db = setup(t, filmInProgress({ job: { pollErrors: 200, timeoutAt: minutesAgo(160) } }));
  const [job] = db.store.videoJob;
  const [brief] = db.store.videoBrief;
  videoTest.__setStatusFetcherForTests(unreachable);
  await pollRunningJobs();
  assert.equal(job.status, "FAILED");
  assert.match(job.errorMessage, /^\[watchdog:timeout\]/);
  assert.equal(brief.status, "RENDER_FAILED");
  assert.equal(db.alerts.filter((line) => line.includes(job.id)).length, 1);

  job.lastCheckedAt = minutesAgo(6);
  videoTest.__setStatusFetcherForTests(answer("completed", "completed", { videoUrl: "https://assets.example.test/film.mp4" }));
  await pollRunningJobs();
  assert.equal(job.status, "SUCCEEDED");
  assert.equal(job.outputVideoUrl, "https://assets.example.test/film.mp4");
  assert.equal(brief.status, "RENDERING");
});

test("a film we gave up on turns out to be refunded: it becomes an ordinary failure and is not asked about again", async (t) => {
  const db = setup(t, filmInProgress({
    job: { status: "FAILED", errorMessage: "[watchdog:timeout] x", finishedAt: minutesAgo(30), lastCheckedAt: minutesAgo(6) },
    brief: { status: "RENDER_FAILED" },
  }));
  let lookups = 0;
  videoTest.__setStatusFetcherForTests(async (id) => {
    lookups += 1;
    return { jobId: id, status: "failed", rawProviderStatus: "refunded" };
  });
  await pollRunningJobs();
  db.store.videoJob[0].lastCheckedAt = minutesAgo(6);
  await pollRunningJobs();
  assert.equal(lookups, 1);
  assert.match(db.store.videoJob[0].errorMessage, /^\[provider:failed\]/);
});

test("films the merchant cancelled, or orders that were closed, are never looked for again", async (t) => {
  const givenUp = { status: "FAILED", errorMessage: "[watchdog:timeout] x", finishedAt: minutesAgo(30), lastCheckedAt: minutesAgo(6) };
  const look = async (overrides: NonNullable<Parameters<typeof filmInProgress>[0]>, otherSegment?: object) => {
    const rows = filmInProgress({ ...overrides, job: { ...givenUp, ...overrides.job } });
    if (otherSegment) rows.videoJob!.push({ ...rows.videoJob![0], id: "job-2", logicalJobKey: "segment-2", providerRequestKey: "segment-2", ...otherSegment });
    setup(t, rows);
    /// 只数次数：查的时候出错只记日志，在这里抛错拦不住
    let lookups = 0;
    videoTest.__setStatusFetcherForTests(async (jobId) => {
      lookups += 1;
      return { jobId, status: "processing", rawProviderStatus: "processing" };
    });
    await pollRunningJobs();
    return lookups;
  };
  assert.equal(await look({}), 1, "没人撤掉的照样去找");
  assert.equal(await look({}, { status: "CANCELLED", submissionErrorClass: CUSTOMER_CANCELLED_CLASS }), 0, "商家取消的");
  assert.equal(await look({ order: { status: "CANCELLED" } }), 0, "订单关了");
  assert.equal(await look({ brief: { takedownAt: new Date() } }), 0, "下架了");
  assert.equal(await look({ job: { finishedAt: minutesAgo(73 * 60) } }), 0, "超过三天");
});

test("one film that throws does not stop the others", async (t) => {
  const db = setup(t, filmsInProgress([{}, {}, {}]));
  videoTest.__setStatusFetcherForTests(answer("completed", "completed"));
  db.before = ({ table, method, args }) => {
    if (table === "videoJob" && method === "updateMany" && args.where.id === "job-1") throw new Error("connection reset");
  };
  const result = await pollRunningJobs();
  assert.deepEqual(result, { polled: 3, updated: 2 });
  assert.deepEqual(db.store.videoJob.map((job) => job.status), ["RUNNING", "SUCCEEDED", "SUCCEEDED"]);
});

test("the supplier reports a failure but the points are not back: the merchant is told, and it ends after 15 minutes", async (t) => {
  const db = setup(t, filmInProgress());
  const [job] = db.store.videoJob;
  videoTest.__setStatusFetcherForTests(answer("refund_pending", "processing"));
  await pollRunningJobs();
  assert.equal(job.status, "RUNNING");
  assert.equal(filmFollowState(job as never), "failure_unconfirmed");
  assert.equal(db.alerts.length, 0, "正常退点几分钟就好，不叫人");

  await pollRunningJobs();
  assert.equal(job.status, "RUNNING", "没满 15 分钟不判");

  job.submissionErrorClass = `provider_failure_unconfirmed@${minutesAgo(16).toISOString()}`;
  await pollRunningJobs();
  assert.equal(job.status, "FAILED");
  assert.equal(db.store.videoBrief[0].status, "RENDER_FAILED");
  assert.ok(db.alerts.some((line) => line.includes("provider_refund_stuck")));
});

test("refund_error needs a person at once; a film that recovers loses the failure note", async (t) => {
  const db = setup(t, filmInProgress());
  const [job] = db.store.videoJob;
  videoTest.__setStatusFetcherForTests(answer("refund_error", "processing"));
  await pollRunningJobs();
  await pollRunningJobs();
  assert.equal(db.alerts.filter((line) => line.includes("provider_refund_stuck")).length, 1);

  videoTest.__setStatusFetcherForTests(answer("processing", "processing", { progress: 40 }));
  await pollRunningJobs();
  assert.equal(job.submissionErrorClass, null);
  assert.equal(job.lastProgress, 40);
  assert.equal(filmFollowState(job as never), null);
});

test("with the switch off, a refunded failure ends the film as before", async (t) => {
  const db = setup(t, filmInProgress());
  videoTest.__setStatusFetcherForTests(answer("refunded", "failed"));
  await reconcileVideoJob("job-1");
  assert.equal(db.store.videoJob[0].status, "FAILED");
  assert.equal(db.store.videoJobAttempt.length, 0);
});

test("what the merchant is told while waiting exists in every language", () => {
  const running = { status: "RUNNING", pollErrors: 0, submissionErrorClass: null };
  assert.equal(filmFollowState(running), null);
  assert.equal(filmFollowState({ ...running, pollErrors: 2 }), null, "偶尔一两次查不到不说");
  const states = [
    filmFollowState({ ...running, pollErrors: 3 }),
    filmFollowState({ ...running, submissionErrorClass: "auto_retry_submitted" }),
    filmFollowState({ ...running, submissionErrorClass: "provider_failure_unconfirmed@2026-12-31T00:00:00.000Z" }),
  ];
  assert.deepEqual(states, ["progress_unreachable", "restarted", "failure_unconfirmed"]);
  assert.equal(filmFollowState({ ...running, status: "FAILED", pollErrors: 9 }), null);
  /// 2027-01-01：这三句搬进成片页的文案表，页面读的就是这里（以前那份只有中英文，法语界面会看到英文）
  for (const locale of LOCALES) for (const state of states) assert.ok(getFilmPageCopy(locale).waiting.follow[state!].length > 10);
});

test("the breaker counts failures that a newer attempt has already replaced", async (t) => {
  const db = setup(t, filmsInProgress([{ submittedAt: minutesAgo(5) }]));
  assert.equal((await evaluateDispatchBreaker()).state, "closed");
  for (const attempt of [1, 2, 3]) {
    db.store.videoJobAttempt.push({
      videoJobId: `job-${attempt}`, attempt: 1, provider: "shuyu", rawStatus: "refunded",
      submittedAt: minutesAgo(30), endedAt: minutesAgo(10),
    });
  }
  const decision = await evaluateDispatchBreaker();
  assert.equal(decision.sample.providerFailed, 3);
  assert.equal(decision.allowed, false);
});
