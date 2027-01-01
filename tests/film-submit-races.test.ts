import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import {
  ProviderStatusUnavailableError,
  __test__ as videoTest,
  reconcileVideoJob,
  retryFailedVideoJob,
  submitClaimedJob,
  syncBriefStatus,
} from "../src/lib/services/video-service";
import { cancelUnifiedOrderForUser } from "../src/lib/services/single-video-cancel-service";
import { rechargeRefundedBriefForSession, refundFailedBrief } from "../src/lib/services/quota-refund-service";
import { setRetryWriteDelaysForTests } from "../src/lib/services/retry-write";
import { ProviderSubmissionError } from "../src/lib/video-generation/providers/submission-error";
import { createVideoRouteSnapshot } from "../src/lib/video-generation/video-route-registry";
import { SegmentRedoRejectedError } from "../src/lib/video-generation/segment-redo";
import { chargedAmount, filmInProgress, installFilmDb, type FilmDb, type Row } from "./helpers/film-db";

/**
 * 付费提交与取消 / 重试撞在一起时谁说了算（2026-12-31，审计 reliability-ops 4、7、9）。
 * 供应商的提交和查询都是替身，库是内存的，零计费。
 */

const SUBMITTING = {
  submissionState: "SUBMITTING",
  submittedAt: new Date(),
  externalJobId: null,
  lastProviderStatus: null,
};
const FAILED = { status: "FAILED", finishedAt: new Date(), userSafeError: "视频生成失败", errorMessage: "[provider:failed]" };

function setup(t: TestContext, rows: Parameters<typeof installFilmDb>[1]): FilmDb & { job: Row; brief: Row } {
  const undoDelays = setRetryWriteDelaysForTests([0, 0, 0]);
  t.after(() => {
    undoDelays();
    videoTest.__setSubmitterForTests(null);
    videoTest.__setStatusFetcherForTests(null);
  });
  const handle = installFilmDb(t, rows);
  return {
    store: handle.store,
    get before() { return handle.before; },
    set before(hook) { handle.before = hook; },
    get job() { return handle.store.videoJob[0]; },
    get brief() { return handle.store.videoBrief[0]; },
  };
}

const submitFirst = () =>
  submitClaimedJob({
    jobId: "job-1",
    providerRequestKey: "job-1:attempt:1",
    submittedAt: new Date(),
    routeSnapshot: createVideoRouteSnapshot("buddy"),
    options: () => ({}) as never,
    label: "segment",
  });

const cancel = () => cancelUnifiedOrderForUser("owner-1", "order-1");

/** 路由交给重试的那个「补扣」：退回过才扣，没退过不扣。 */
function chargeAgain(t: TestContext) {
  const before = process.env.QUOTA_ENFORCE;
  process.env.QUOTA_ENFORCE = "true";
  t.after(() => {
    if (before === undefined) delete process.env.QUOTA_ENFORCE;
    else process.env.QUOTA_ENFORCE = before;
  });
  const session = { user: { id: "owner-1", email: "owner@example.test", role: "OPERATOR", userType: "PERSONAL" } };
  return () => rechargeRefundedBriefForSession(session as never, "brief-1");
}

test("cancel while the submit is on the wire: the cancel stands, the supplier task id is kept, the credit comes back once", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => {
    const cancelled = await cancel();
    assert.equal(cancelled.ok, true);
    return { jobId: "task-late", providerUnitPoints: 130 };
  });

  const landed = await submitFirst();

  assert.equal(landed.status, "CANCELLED");
  assert.equal(film.job.status, "CANCELLED", "受理不能把取消盖掉");
  assert.equal(film.job.externalJobId, "task-late", "钱花在哪个任务上要留着对账");
  assert.equal(film.job.submissionState, "ACCEPTED");
  assert.equal(film.job.providerUnitPoints, 130);
  assert.equal(film.brief.status, "RENDER_FAILED");

  assert.equal(await refundFailedBrief("brief-1"), "refunded", "提交落定之后清扫照常返还");
  assert.equal(await refundFailedBrief("brief-1"), "skipped");
  assert.equal(chargedAmount(film.store), 0);
});

test("cancel while the submit is on the wire and the submit fails: still cancelled, not failed", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => {
    await cancel();
    throw new Error("socket hang up");
  });
  await submitFirst();
  assert.equal(film.job.status, "CANCELLED");
  assert.equal(film.job.submissionErrorClass, "customer_cancelled");
  assert.notEqual(film.job.submissionState, "SUBMITTING", "不留在提交中，返还才走得动");
});

test("the database drops once after the supplier accepted: the task id is written on the next try", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => ({ jobId: "task-9" }));
  let drops = 1;
  film.before = ({ table, method }) => {
    if (table === "videoJob" && method === "updateMany" && drops-- > 0) throw new Error("connection reset");
  };
  const landed = await submitFirst();
  assert.equal(landed.status, "RUNNING");
  assert.equal(film.job.externalJobId, "task-9");
});

/// 2027-01-01 真断过一次连接：写进去了，读回来时又撞上池子里下一条坏连接，被当成没写成、往日志里记了一笔失败
test("the task id was saved but could not be read back at first: the film goes on and nothing is called a failure", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => ({ jobId: "task-9" }));
  const log: string[] = [];
  t.mock.method(console, "log", (line: unknown) => { log.push(String(line)); });
  let drops = 2;
  film.before = ({ table, method }) => {
    if (table === "videoJob" && method === "findUnique" && drops-- > 0) throw new Error("connection reset");
  };
  const landed = await submitFirst();
  assert.deepEqual([landed.status, landed.externalJobId], ["RUNNING", "task-9"]);
  assert.ok(!log.some((line) => line.includes('"to":"FAILED"')), log.join("\n"));
});

test("the submission could not be confirmed and the database drops right after writing that down: a person is still told", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => { throw new ProviderSubmissionError("timeout", { providerId: "shuyu", stage: "transport" }); });
  const alerts: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { alerts.push(args.join(" ")); });
  let drops = 1;
  film.before = ({ table, method, args }) => {
    if (table === "videoJob" && method === "updateMany" && args.data.status === "FAILED" && drops-- > 0) {
      Object.assign(film.job, args.data);
      throw new Error("connection reset");
    }
  };
  const landed = await submitFirst();
  assert.deepEqual([landed.status, landed.submissionState], ["FAILED", "ACK_UNKNOWN"]);
  assert.equal(alerts.filter((line) => line.includes("submit_ack_unknown") && line.includes("job-1")).length, 1, alerts.join("\n"));
});

test("accepted but the row could not be written normally: the task id is still saved, and the poller brings the film back", async (t) => {
  const film = setup(t, filmInProgress({ job: SUBMITTING }));
  videoTest.__setSubmitterForTests(async () => ({ jobId: "task-9", providerUnitPoints: 130 }));
  /// 受理那一笔一直写不进去，后面落失败的那一笔写得进去
  film.before = ({ table, method, args }) => {
    if (table === "videoJob" && method === "updateMany" && args.data.submissionState === "ACCEPTED" && args.data.startedAt) {
      throw new Error("connection reset");
    }
  };
  const landed = await submitFirst();
  assert.equal(landed.status, "FAILED");
  assert.equal(film.job.submissionState, "ACK_UNKNOWN");
  assert.equal(film.job.externalJobId, "task-9");

  film.before = () => {};
  await syncBriefStatus("brief-1");
  assert.equal(film.brief.status, "RENDER_FAILED");
  videoTest.__setStatusFetcherForTests(async (id) => {
    assert.equal(id, "task-9");
    return { jobId: id, status: "processing", rawProviderStatus: "processing" };
  });
  const { pollRunningJobs } = await import("../src/lib/services/video-service");
  await pollRunningJobs();
  assert.equal(film.job.status, "RUNNING", "按任务号找回来了");
  assert.equal(film.brief.status, "RENDERING");
});

test("two people press retry at the same moment: one paid submission", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded" }));
  let submits = 0;
  videoTest.__setSubmitterForTests(async () => ({ jobId: `task-again-${++submits}` }));

  const results = await Promise.allSettled([retryFailedVideoJob("job-1"), retryFailedVideoJob("job-1")]);

  assert.equal(submits, 1);
  const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
  assert.ok(rejected.reason instanceof SegmentRedoRejectedError);
  assert.equal(film.job.externalJobId, "task-again-1");
  assert.equal(film.job.submitAttempts, 2);
  assert.deepEqual(
    film.store.videoJobAttempt.map(({ attempt, externalJobId, rawStatus }) => ({ attempt, externalJobId, rawStatus })),
    [{ attempt: 1, externalJobId: "task-1", rawStatus: "refunded" }],
    "被顶替的那一次留底，只留一份",
  );
});

test("the answer for the first attempt arrives after a retry was sent: it does not touch the new attempt", async (t) => {
  for (const late of ["completed", "failed"] as const) {
    const film = setup(t, filmInProgress());
    videoTest.__setStatusFetcherForTests(async (id) => {
      /// 查询在路上的时候，这一行已经换成了第二次
      Object.assign(film.job, { externalJobId: "task-2", providerRequestKey: "job-1:attempt:2", submitAttempts: 2 });
      return { jobId: id, status: late, rawProviderStatus: late, videoUrl: "https://assets.example.test/old.mp4" };
    });
    await reconcileVideoJob("job-1");
    assert.equal(film.job.status, "RUNNING", late);
    assert.equal(film.job.externalJobId, "task-2");
    assert.equal(film.job.outputVideoUrl, null);
  }
});

test("while a retry is being submitted, the poller leaves the row alone", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  let lookups = 0;
  videoTest.__setStatusFetcherForTests(async (id) => {
    lookups += 1;
    return { jobId: id, status: "failed", rawProviderStatus: "refunded" };
  });
  videoTest.__setSubmitterForTests(async () => {
    const before = lookups;
    await reconcileVideoJob("job-1");
    assert.equal(lookups, before, "第二次还没受理，没有任务号可问");
    assert.equal(film.job.status, "RUNNING");
    return { jobId: "task-2" };
  });
  await retryFailedVideoJob("job-1");
  assert.equal(film.job.status, "RUNNING");
  assert.equal(film.job.externalJobId, "task-2");
});

test("retry when the supplier says the first attempt finished: the film is delivered, nothing is paid again", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  videoTest.__setSubmitterForTests(async () => assert.fail("不能再付一次"));
  videoTest.__setStatusFetcherForTests(async (id) => ({
    jobId: id, status: "completed", rawProviderStatus: "completed", videoUrl: "https://assets.example.test/film.mp4",
  }));
  await refundFailedBrief("brief-1");
  assert.equal(chargedAmount(film.store), 0);
  const after = await retryFailedVideoJob("job-1", { charge: chargeAgain(t) });
  assert.equal(after.status, "SUCCEEDED");
  assert.equal(film.job.outputVideoUrl, "https://assets.example.test/film.mp4");
  assert.equal(chargedAmount(film.store), 2, "片子要交付了，退回过的额度照常补上，只补一次");
});

/// 每分钟的清扫正好在「补扣」之后、「认领」之前把额度退了：以前那一条就白送了
for (const [reply, expected] of [
  [{ status: "failed" as const, rawProviderStatus: "refunded" }, { status: "RUNNING", task: "task-2" }],
  [{ status: "completed" as const, rawProviderStatus: "completed", videoUrl: "https://assets.example.test/film.mp4" }, { status: "SUCCEEDED", task: "task-1" }],
] as const) {
  test(`the credit comes back in the very moment of the retry (supplier says ${reply.status}): the film is still paid for once`, async (t) => {
    const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
    videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, ...reply }));
    videoTest.__setSubmitterForTests(async () => ({ jobId: "task-2" }));
    const charge = chargeAgain(t);
    let charged = false;
    film.before = async ({ table, method }) => {
      if (!charged || table === "usageLog" || !/update/i.test(method)) return;
      film.before = () => {};
      assert.equal(await refundFailedBrief("brief-1"), "refunded");
      assert.equal(chargedAmount(film.store), 0);
    };
    await retryFailedVideoJob("job-1", { charge: async () => { await charge(); charged = true; } });
    assert.deepEqual({ status: film.job.status, task: film.job.externalJobId }, expected);
    assert.equal(chargedAmount(film.store), 2);
  });
}

/// 退额度的事务还开着时补扣看不见它：片子先写回「在做」，那笔事务才会撞上、重来、不再退
test("the film is marked as being made again before the credit is charged a second time", async (t) => {
  for (const reply of [
    { status: "failed" as const, rawProviderStatus: "refunded" },
    { status: "completed" as const, rawProviderStatus: "completed", videoUrl: "https://assets.example.test/film.mp4" },
  ]) {
    const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
    videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, ...reply }));
    videoTest.__setSubmitterForTests(async () => ({ jobId: "task-2" }));
    const seen: string[] = [];
    await retryFailedVideoJob("job-1", { charge: async () => { seen.push(film.brief.status); } });
    assert.deepEqual(seen, ["RENDER_FAILED", "RENDERING"], reply.status);
  }
});

test("retry when the supplier says the first attempt is still rendering: it is followed again with a fresh deadline", async (t) => {
  const film = setup(t, filmInProgress({
    job: { ...FAILED, timeoutAt: new Date(Date.now() - 60 * 60_000) },
    brief: { status: "RENDER_FAILED" },
  }));
  videoTest.__setSubmitterForTests(async () => assert.fail("不能再付一次"));
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "processing", rawProviderStatus: "processing" }));
  await retryFailedVideoJob("job-1");
  assert.equal(film.job.status, "RUNNING");
  assert.ok(film.job.timeoutAt > new Date());
  assert.equal(film.brief.status, "RENDERING");
});

test("retry while the supplier cannot be reached: nothing changes, nothing is charged, and a later retry works", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  videoTest.__setStatusFetcherForTests(async () => { throw new Error("ETIMEDOUT"); });
  videoTest.__setSubmitterForTests(async () => ({ jobId: "task-2" }));
  const before = structuredClone(film.job);
  await assert.rejects(
    () => retryFailedVideoJob("job-1", { charge: async () => assert.fail("没重新开始就不补扣") }),
    ProviderStatusUnavailableError,
  );
  assert.deepEqual(film.job, before);

  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded" }));
  await retryFailedVideoJob("job-1");
  assert.equal(film.job.externalJobId, "task-2");
});

test("the credit cannot be charged again: the retry stops before anything is claimed", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded" }));
  videoTest.__setSubmitterForTests(async () => assert.fail("额度不够不能提交"));
  await assert.rejects(
    () => retryFailedVideoJob("job-1", { charge: async () => { throw new Error("quota"); } }),
    /quota/,
  );
  assert.equal(film.job.status, "FAILED");
  assert.equal(film.job.submitAttempts, 1);
});

test("a retry still goes through when the attempts table is not there yet", async (t) => {
  const film = setup(t, filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } }));
  film.before = ({ table }) => {
    if (table === "videoJobAttempt") throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  };
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded" }));
  videoTest.__setSubmitterForTests(async () => ({ jobId: "task-2" }));
  await retryFailedVideoJob("job-1");
  assert.equal(film.job.externalJobId, "task-2");
});

test("a film cancelled between reading its jobs and writing the summary stays cancelled", async (t) => {
  const film = setup(t, filmInProgress());
  film.before = async ({ table, method }) => {
    if (table === "videoBrief" && method === "updateMany") {
      film.before = () => {};
      await cancel();
    }
  };
  await syncBriefStatus("brief-1");
  assert.equal(film.brief.status, "RENDER_FAILED");
});

test("a retried director-line film is still asked for with its own sound", async (t) => {
  const rows = filmInProgress({ job: FAILED, brief: { status: "RENDER_FAILED" } });
  const [brief] = rows.videoBrief!;
  brief.directorPlan = { ...brief.directorPlan, directorLine: { version: 1 } };
  setup(t, rows);
  videoTest.__setStatusFetcherForTests(async (id) => ({ jobId: id, status: "failed", rawProviderStatus: "refunded" }));
  let withSound: boolean | undefined;
  videoTest.__setSubmitterForTests(async ({ generateAudio }) => {
    withSound = generateAudio;
    return { jobId: "task-2" };
  });
  await retryFailedVideoJob("job-1");
  assert.equal(withSound, true, "口播和配乐都是出片模型原生给的，漏了就是一条没声音的片");
});
