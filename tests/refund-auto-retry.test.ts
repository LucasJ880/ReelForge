import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { reconcileVideoJob, __test__ as videoTest } from "../src/lib/services/video-service";
import { submitScheduledRefundRetries } from "../src/lib/services/refund-auto-retry-service";
import { cancelUnifiedOrderForUser } from "../src/lib/services/single-video-cancel-service";
import { reconcileUndeliveredQuotaRefunds } from "../src/lib/services/quota-refund-service";
import {
  AUTO_RETRY_REFUNDED_FAILURE_ENV,
  autoRetryRefundedFailureEnabled,
  looksLikeContentRefusal,
  refundAutoRetryBlocker,
  type RefundAutoRetryInput,
} from "../src/lib/video-generation/refund-auto-retry-policy";
import { chargedAmount, filmInProgress, filmsInProgress, installFilmDb, type FilmDb, type FilmStore } from "./helpers/film-db";

/**
 * 供应商判失败且已退点 → 系统自动再来一次（2026-12-31，审计 reliability-ops 1）。
 * 供应商是替身，库是内存的，零计费。
 */

const NOW = new Date("2027-01-10T12:00:00.000Z");
const minutesAgo = (minutes: number, from = new Date()) => new Date(from.getTime() - minutes * 60_000);

const ready = (): RefundAutoRetryInput => ({
  rawStatus: "refunded",
  failureReason: "generation failed",
  job: {
    externalJobId: "task-1", submissionState: "ACCEPTED", submitAttempts: 1, retryCount: 0, finalVideoId: "final-1", segmentIndex: 0,
    replacesJobId: null, supersededAt: null, batchJobId: null, videoRouteSnapshot: "buddy", videoProviderAdapterSnapshot: "shuyu",
    submittedAt: minutesAgo(30, NOW),
  },
  order: { takenDown: false, cancelled: false, ownerUsable: true },
});

test("the switch is off unless it says exactly on", () => {
  for (const value of [undefined, "", "off", "true", "1"]) {
    assert.equal(autoRetryRefundedFailureEnabled({ [AUTO_RETRY_REFUNDED_FAILURE_ENV]: value }), false, String(value));
  }
  assert.equal(autoRetryRefundedFailureEnabled({ [AUTO_RETRY_REFUNDED_FAILURE_ENV]: " ON " }), true);
});

test("only a confirmed refund of a first attempt on today's line is sent again", () => {
  assert.equal(refundAutoRetryBlocker(ready(), NOW), null);
  const blocked: Array<[string, (input: RefundAutoRetryInput) => void]> = [
    ["refund_not_confirmed", (input) => { input.rawStatus = "failed"; }],
    ["refund_not_confirmed", (input) => { input.rawStatus = "refund_pending"; }],
    ["content_refusal", (input) => { input.failureReason = "Input image violates our safety policy"; }],
    ["not_accepted", (input) => { input.job.submissionState = "ACK_UNKNOWN"; }],
    ["already_retried", (input) => { input.job.submitAttempts = 2; }],
    ["already_retried", (input) => { input.job.retryCount = 1; }],
    ["not_current_segment", (input) => { input.job.replacesJobId = "job-0"; }],
    ["batch", (input) => { input.job.batchJobId = "batch-1"; }],
    ["route", (input) => { input.job.videoRouteSnapshot = "runway"; }],
    ["too_old", (input) => { input.job.submittedAt = minutesAgo(200, NOW); }],
    ["order_closed", (input) => { input.order!.cancelled = true; }],
    ["order_closed", (input) => { input.order = null; }],
    ["owner", (input) => { input.order!.ownerUsable = false; }],
  ];
  for (const [reason, change] of blocked) {
    const input = ready();
    change(input);
    assert.equal(refundAutoRetryBlocker(input, NOW), reason);
  }
});

test("only clear wording counts as a content refusal", () => {
  for (const reason of [
    "content policy violation", "NSFW", "内容违规", "copyrighted material",
    "error: content_policy_violation", "OutputVideoSensitiveContentDetected", "InputTextSensitiveContentDetected.PolicyViolation",
  ]) assert.ok(looksLikeContentRefusal(reason), reason);
  for (const reason of ["internal error", "generation failed", "upstream timeout", "InternalServiceError", null]) assert.ok(!looksLikeContentRefusal(reason), String(reason));
});

interface Harness extends FilmDb {
  submits: Array<{ key: string; taskId: string }>;
  run: (overrides?: Parameters<typeof submitScheduledRefundRetries>[1]) => ReturnType<typeof submitScheduledRefundRetries>;
}

function setup(t: TestContext, rows: Partial<FilmStore> = filmInProgress(), supplier: (key: string) => Promise<void> | void = () => {}): Harness {
  const previous = process.env[AUTO_RETRY_REFUNDED_FAILURE_ENV];
  process.env[AUTO_RETRY_REFUNDED_FAILURE_ENV] = "on";
  const submits: Harness["submits"] = [];
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded", errorMessage: "generation failed" }));
  videoTest.__setSubmitterForTests(async ({ providerRequestKey = "" }) => {
    await supplier(providerRequestKey);
    const taskId = `again-${submits.length + 1}`;
    submits.push({ key: providerRequestKey, taskId });
    return { jobId: taskId };
  });
  t.after(() => {
    videoTest.__setStatusFetcherForTests(null);
    videoTest.__setSubmitterForTests(null);
    if (previous === undefined) delete process.env[AUTO_RETRY_REFUNDED_FAILURE_ENV];
    else process.env[AUTO_RETRY_REFUNDED_FAILURE_ENV] = previous;
  });
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  return Object.assign(installFilmDb(t, rows), {
    submits,
    run: (overrides: Parameters<typeof submitScheduledRefundRetries>[1] = {}) =>
      submitScheduledRefundRetries(
        { deadlineMs: Date.now() + 60_000 },
        { blockedBecause: async () => null, takeSlot: async () => true, ...overrides },
      ),
  });
}

test("refunded failure: the film keeps running for the merchant and is sent again once, with a new key", async (t) => {
  const film = setup(t);
  const [job] = film.store.videoJob;
  await reconcileVideoJob("job-1");
  assert.equal(job.status, "RUNNING");
  assert.equal(job.submissionErrorClass, "auto_retry_scheduled:refunded");
  assert.equal(job.externalJobId, null);
  assert.deepEqual(film.submits, [], "查进度的那一刻不提交：页面刷新也会走到这里");
  assert.deepEqual(film.store.videoJobAttempt.map(({ attempt, externalJobId, rawStatus }) => [attempt, externalJobId, rawStatus]), [[1, "task-1", "refunded"]]);

  assert.deepEqual(await film.run(), { submitted: 1, gaveUp: 0, waiting: 0 });
  assert.deepEqual(film.submits, [{ key: "job-1:attempt:2", taskId: "again-1" }]);
  assert.deepEqual([job.status, job.externalJobId, job.submitAttempts, job.submissionErrorClass], ["RUNNING", "again-1", 2, "auto_retry_submitted"]);
  assert.equal(film.store.videoBrief[0].status, "RENDERING");
  assert.equal(chargedAmount(film.store), 2, "不再扣，也不退");

  assert.deepEqual(await film.run(), { submitted: 0, gaveUp: 0, waiting: 0 });
});

test("the second attempt fails too: an ordinary failure, no third one, the credit comes back exactly once", async (t) => {
  const film = setup(t);
  await reconcileVideoJob("job-1");
  await film.run();
  await reconcileVideoJob("job-1");
  const [job] = film.store.videoJob;
  assert.equal(job.status, "FAILED");
  const { syncBriefStatus } = await import("../src/lib/services/video-service");
  await syncBriefStatus("brief-1");
  await film.run();
  assert.equal(film.submits.length, 1);
  await Promise.all([reconcileUndeliveredQuotaRefunds(), reconcileUndeliveredQuotaRefunds()]);
  await reconcileUndeliveredQuotaRefunds();
  assert.equal(chargedAmount(film.store), 0);
  assert.equal(film.store.usageLog.filter((log) => log.amount < 0).length, 2, "1 条 + 1 段，各退一次");
});

test("two workers pick up the same scheduled film: one paid submission", async (t) => {
  const film = setup(t, filmInProgress(), () => new Promise((resolve) => setTimeout(resolve, 5)));
  await reconcileVideoJob("job-1");
  const tallies = await Promise.all([film.run(), film.run()]);
  assert.equal(film.submits.length, 1);
  assert.equal(tallies[0].submitted + tallies[1].submitted, 1);
  assert.equal(film.store.videoJob[0].submitAttempts, 2);
});

test("two polls see the refund at the same moment: scheduled once, recorded once", async (t) => {
  const film = setup(t);
  await Promise.all([reconcileVideoJob("job-1"), reconcileVideoJob("job-1")]);
  assert.equal(film.store.videoJob[0].submissionErrorClass, "auto_retry_scheduled:refunded");
  assert.equal(film.store.videoJobAttempt.length, 1);
});

test("cancelled after it was scheduled: nothing is sent, and the credit is back at once", async (t) => {
  const film = setup(t);
  await reconcileVideoJob("job-1");
  const cancelled = await cancelUnifiedOrderForUser("owner-1", "order-1");
  assert.deepEqual(cancelled, { ok: true, cancelledJobs: 1, refundedBriefs: 1 });
  await film.run();
  assert.deepEqual(film.submits, []);
  assert.equal(film.store.videoJob[0].status, "CANCELLED");
  assert.equal(chargedAmount(film.store), 0);
});

test("cancelled between the last check and the claim: nothing is sent", async (t) => {
  const film = setup(t);
  await reconcileVideoJob("job-1");
  await film.run({
    takeSlot: async () => {
      await cancelUnifiedOrderForUser("owner-1", "order-1");
      return true;
    },
  });
  assert.deepEqual(film.submits, []);
  assert.equal(film.store.videoJob[0].status, "CANCELLED");
});

test("cancelled while the second attempt is on the wire: the cancel stands and the credit comes back once", async (t) => {
  const film = setup(t, filmInProgress(), async () => {
    await cancelUnifiedOrderForUser("owner-1", "order-1");
  });
  await reconcileVideoJob("job-1");
  await film.run();
  const [job] = film.store.videoJob;
  assert.deepEqual([job.status, job.externalJobId], ["CANCELLED", "again-1"]);
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  await reconcileUndeliveredQuotaRefunds();
  await reconcileUndeliveredQuotaRefunds();
  assert.equal(chargedAmount(film.store), 0);
});

test("switched off after a film was scheduled: it is not sent, it fails as usual and can be retried by hand", async (t) => {
  const film = setup(t);
  await reconcileVideoJob("job-1");
  delete process.env[AUTO_RETRY_REFUNDED_FAILURE_ENV];
  assert.deepEqual(await film.run(), { submitted: 0, gaveUp: 1, waiting: 0 });
  assert.deepEqual(film.submits, []);
  const [job] = film.store.videoJob;
  assert.equal(job.status, "FAILED");
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  const { retryFailedVideoJob } = await import("../src/lib/services/video-service");
  await retryFailedVideoJob("job-1");
  assert.equal(job.externalJobId, "again-1", "第一次已退点、第二次没发出去：商家随时可以自己再来一次");
});

test("the supplier cannot take it now: it waits, and after 20 minutes it is given up", async (t) => {
  const film = setup(t);
  await reconcileVideoJob("job-1");
  const blocked = { blockedBecause: async () => "insufficient_balance" };
  assert.deepEqual(await film.run(blocked), { submitted: 0, gaveUp: 0, waiting: 1 });
  assert.equal(film.store.videoJob[0].status, "RUNNING");
  assert.deepEqual(await film.run({ ...blocked, now: () => new Date(Date.now() + 21 * 60_000) }), { submitted: 0, gaveUp: 1, waiting: 0 });
  assert.equal(film.store.videoJob[0].status, "FAILED");
});

test("at most two per minute, none past the deadline, none over the hourly cap", async (t) => {
  const film = setup(t, filmsInProgress([{}, {}, {}]));
  for (const id of ["job-1", "job-2", "job-3"]) await reconcileVideoJob(id);
  assert.deepEqual(await film.run({ takeSlot: async () => false }), { submitted: 0, gaveUp: 0, waiting: 3 });
  assert.deepEqual(await film.run({ now: () => new Date(Date.now() + 61_000) }), { submitted: 0, gaveUp: 0, waiting: 3 });
  assert.deepEqual(await film.run(), { submitted: 2, gaveUp: 0, waiting: 1 });
  assert.deepEqual(await film.run(), { submitted: 1, gaveUp: 0, waiting: 0 });
});

test("the hourly cap is one counter for everybody: the 20th submission goes out, the 21st waits", async (t) => {
  setup(t, filmsInProgress([{}, {}]));
  for (const id of ["job-1", "job-2"]) await reconcileVideoJob(id);
  let count = 19;
  const buckets = new Set<string>();
  const table = db.rateLimitBucket as unknown as Record<string, unknown>;
  const original = table.upsert;
  table.upsert = async ({ where }: { where: { bucketKey_windowKey: { bucketKey: string } } }) => {
    buckets.add(where.bucketKey_windowKey.bucketKey);
    return { count: (count += 1) };
  };
  t.after(() => { table.upsert = original; });
  const tick = await submitScheduledRefundRetries({ deadlineMs: Date.now() + 60_000 }, { blockedBecause: async () => null });
  assert.deepEqual(tick, { submitted: 1, gaveUp: 0, waiting: 1 });
  assert.deepEqual([...buckets], ["auto-retry:global"]);
});

test("one film that cannot be prepared does not stop the next", async (t) => {
  const film = setup(t, filmsInProgress([{}, {}]));
  await reconcileVideoJob("job-1");
  await reconcileVideoJob("job-2");
  film.store.videoBrief[0].directorPlan = { broken: true };
  assert.deepEqual(await film.run(), { submitted: 1, gaveUp: 0, waiting: 1 });
  assert.equal(film.store.videoJob[1].externalJobId, "again-1");
});

test("the attempts table does not exist yet: the feature is off", async (t) => {
  const film = setup(t);
  film.before = ({ table }) => {
    if (table === "videoJobAttempt") throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  };
  await reconcileVideoJob("job-1");
  assert.equal(film.store.videoJob[0].status, "FAILED");
  await film.run();
  assert.deepEqual(film.submits, []);
});
