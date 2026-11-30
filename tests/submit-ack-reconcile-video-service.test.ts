/**
 * 提交确认未知的同键对账 · video-service 这一侧（2026-11-30）：
 * 首派真的走一遍 dispatchMultiSegmentGeneration → Shuyu 适配器（提交超时 / 断连 → ACK_UNKNOWN），
 * 再认领、重投，核对供应商两次收到的是**同一个 Idempotency-Key、逐字节相同的请求体**；以及每种结局落成什么状态。
 * 库是内存里的假行（替换 db.* 方法），供应商是替换的 fetch；不连库、不调真接口。
 */

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import {
  __test__ as videoServiceTest,
  claimAckUnknownForSameKeyResubmit,
  dispatchMultiSegmentGeneration,
  rejectAckUnknownByBalanceVerdict,
  resubmitClaimedAckUnknownJob,
  BALANCE_VERDICT_REJECTED_CLASS,
  type AckReconcileJobRow,
} from "../src/lib/services/video-service";
import { createVideoRouteSnapshot } from "../src/lib/video-generation/video-route-registry";
import { __resetShuyuRuntimeProbeForTests } from "../src/lib/video-generation/shuyu-runtime";
import { __testVideoPlans__ } from "../src/lib/providers/shuyu";
import { ProviderSubmissionError } from "../src/lib/video-generation/providers/submission-error";
import { classifyCustomerGenerationError } from "../src/lib/api/customer-generation-error";
import { ackReconcileIneligibility } from "../src/lib/video-generation/ack-reconcile-policy";

type Row = Record<string, unknown>;

function installEnv(t: TestContext) {
  const keys = ["SHUYU_API_KEY", "shuyu_api_key", "VIDEO_PROVIDER", "VIDEO_ENGINE_MOCK", "VERCEL_ENV", "SHUYU_DEFAULT_VIDEO_LANE"] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.SHUYU_API_KEY = "ack-reconcile-secret";
  delete process.env.shuyu_api_key;
  process.env.VIDEO_PROVIDER = "shuyu";
  process.env.VIDEO_ENGINE_MOCK = "false";
  process.env.VERCEL_ENV = "preview";
  __resetShuyuRuntimeProbeForTests();
  __testVideoPlans__.resetVideoPlanCache();
  t.after(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    __resetShuyuRuntimeProbeForTests();
    __testVideoPlans__.resetVideoPlanCache();
  });
}

/** where 的最小匹配：相等、{ not: null }、{ in: [...] }、null */
function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (key === "OR" || key === "AND" || key === "NOT") continue;
    const value = row[key] ?? null;
    if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
      const c = condition as Record<string, unknown>;
      if ("in" in c && !(c.in as unknown[]).includes(value)) return false;
      if ("not" in c && c.not === null && value === null) return false;
      continue;
    }
    if ((condition ?? null) !== value) return false;
  }
  return true;
}

interface FakeDb {
  jobs: Row[];
  brief: Row;
  finalVideos: Row[];
}

function installDb(t: TestContext, brief: Row): FakeDb {
  const state: FakeDb = { jobs: [], brief, finalVideos: [] };
  const restore: Array<() => void> = [];
  const patch = (model: Record<string, unknown>, name: string, fn: unknown) => {
    const original = model[name];
    model[name] = fn;
    restore.push(() => {
      model[name] = original;
    });
  };
  const job = db.videoJob as unknown as Record<string, unknown>;
  patch(job, "create", async ({ data }: { data: Row }) => {
    const row = { createdAt: new Date(), pollErrors: 0, retryCount: 0, dispatchQuarantineDecision: null, externalJobId: null, replacesJobId: null, supersededAt: null, batchJobId: null, providerPlanId: null, ...data };
    state.jobs.push(row);
    return { ...row };
  });
  patch(job, "updateMany", async ({ where, data }: { where: Row; data: Row }) => {
    let count = 0;
    for (const row of state.jobs) {
      if (!matches(row, where)) continue;
      Object.assign(row, data);
      count += 1;
    }
    return { count };
  });
  patch(job, "update", async ({ where, data }: { where: Row; data: Row }) => {
    const row = state.jobs.find((candidate) => candidate.id === where.id);
    if (!row) throw new Error("missing job");
    Object.assign(row, data);
    return { ...row };
  });
  patch(job, "findUnique", async ({ where }: { where: Row }) => {
    const row = state.jobs.find((candidate) => candidate.id === where.id);
    return row ? { ...row } : null;
  });
  patch(job, "findMany", async ({ where }: { where: Row }) =>
    state.jobs.filter((row) => matches(row, where) && (!where?.OR || row.status === "QUEUED" || row.status === "RUNNING" || row.submissionState === "SUBMITTING" || row.submissionState === "ACK_UNKNOWN")).map((row) => ({ ...row })),
  );
  const videoBrief = db.videoBrief as unknown as Record<string, unknown>;
  patch(videoBrief, "findUnique", async () => ({ ...state.brief }));
  patch(videoBrief, "update", async ({ data }: { data: Row }) => {
    Object.assign(state.brief, data);
    return { ...state.brief };
  });
  patch(videoBrief, "updateMany", async ({ where, data }: { where: Row; data: Row }) => {
    if (!matches(state.brief, where)) return { count: 0 };
    Object.assign(state.brief, data);
    return { count: 1 };
  });
  const finalVideo = db.finalVideo as unknown as Record<string, unknown>;
  patch(finalVideo, "create", async ({ data }: { data: Row }) => {
    const row = { id: "fv_1", ...data };
    state.finalVideos.push(row);
    return { ...row };
  });
  patch(finalVideo, "update", async ({ data }: { data: Row }) => ({ id: "fv_1", ...data }));
  patch(finalVideo, "updateMany", async ({ where, data }: { where: Row; data: Row }) => {
    let count = 0;
    for (const row of state.finalVideos) {
      if (!matches(row, where)) continue;
      Object.assign(row, data);
      count += 1;
    }
    return { count };
  });
  patch(finalVideo, "findUnique", async () => null);
  t.after(() => restore.reverse().forEach((undo) => undo()));
  return state;
}

const PLAN = {
  version: undefined,
  language: "zh",
  targetDurationSec: 15,
  platform: "douyin",
  strategySummary: {
    targetAudience: "新手妈妈",
    corePainPoint: "口水巾不吸水",
    emotionalAngle: "安心",
    keySellingPoints: ["六层纱布"],
  },
  timelineScript: [{ fromSec: 0, toSec: 15, visual: "宝宝戴着口水巾" }],
  segmentPlan: [
    {
      segmentIndex: 0,
      durationSec: 15,
      fromSec: 0,
      toSec: 15,
      role: "hook",
      seedancePrompt: "A baby wearing a six-layer muslin bib, soft morning light. image 1 is the real product.",
      negativePrompt: "no text overlays",
    },
  ],
  editingPlan: {},
  referenceLayout: { productPhotoCount: 2, anchorCount: 0, personCount: 0, frameCount: 1, limit: 3 },
};

function briefRow(): Row {
  return {
    id: "brief_1",
    status: "STORYBOARD_APPROVED",
    targetDurationSec: 15,
    aspectRatio: "9:16",
    directorPlan: JSON.parse(JSON.stringify({ ...PLAN, version: undefined })),
    referenceImageUrls: [
      "https://blob.example/product-1.jpg",
      "https://blob.example/product-2.jpg",
      "https://blob.example/opening-frame.png",
      "https://blob.example/extra-beyond-limit.jpg",
    ],
    videoGenerationPlan: { postProduction: null },
    finalVideoId: null,
    takedownAt: null,
    errorMessage: null,
    ...createVideoRouteSnapshot("buddy"),
  };
}

const PRICES = {
  object: "list",
  data: [
    {
      plan_id: "video-plan-02",
      kind: "video",
      model: "studio-video",
      unit: "generation",
      resolution: "720P",
      sale_points: 900,
      display_name: "Seedance 2.0 · 720P",
      capabilities: {
        aspect_ratios: ["9:16", "16:9", "1:1"],
        input_images_max: 9,
        modes: ["frames2video", "image2video", "text2video"],
        durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        quality: "720P",
      },
      status: "available",
    },
  ],
};

interface Submission {
  key: string | null;
  body: string;
}

function installFetch(t: TestContext, generations: () => Promise<Response>): Submission[] {
  const submissions: Submission[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/health")) {
      return new Response(JSON.stringify({ object: "service_health", status: "operational", capabilities: { image: "available", video: "available" }, checked_at: "2026-11-30T02:00:00.000Z" }), { status: 200 });
    }
    if (url.endsWith("/prices")) return new Response(JSON.stringify(PRICES), { status: 200 });
    if (url.endsWith("/account/balance")) {
      return new Response(JSON.stringify({ object: "balance", available_points: 100_000, unit: "points" }), { status: 200 });
    }
    if (url.endsWith("/videos/generations")) {
      submissions.push({ key: new Headers(init?.headers).get("idempotency-key"), body: String(init?.body) });
      return generations();
    }
    throw new Error(`unexpected URL ${url}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return submissions;
}

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  console.log = () => undefined;
  console.warn = () => undefined;
  console.error = () => undefined;
  console.info = () => undefined;
  try {
    return await fn();
  } finally {
    Object.assign(console, original);
  }
}

/** 首派：提交在传输层断掉 → 落成 FAILED + ACK_UNKNOWN（与 11-30 那条同一类） */
async function firstDispatchTimesOut(t: TestContext) {
  installEnv(t);
  const state = installDb(t, briefRow());
  const sampled: string[] = [];
  videoServiceTest.__setBalanceSamplerForTests(async (jobId) => {
    sampled.push(jobId);
  });
  t.after(() => videoServiceTest.__setBalanceSamplerForTests(null));
  let mode: "fail" | "accept" | "reject400" | "conflict409" = "fail";
  const submissions = installFetch(t, async () => {
    if (mode === "fail") throw new TypeError("fetch failed");
    if (mode === "reject400") {
      return new Response(JSON.stringify({ error: { type: "invalid_request", message: "bad request" } }), { status: 400 });
    }
    if (mode === "conflict409") {
      return new Response(JSON.stringify({ error: { type: "idempotency_conflict", message: "conflict" } }), { status: 409 });
    }
    return new Response(JSON.stringify({ task_id: "shuyu-task-adopted" }), { status: 201 });
  });
  /// 与 dispatchVideoForBrief 的导演线路分支同参：参考图上限 = referenceLayout.limit
  await quiet(() => dispatchMultiSegmentGeneration("brief_1", { referenceImageLimit: 3 }));
  assert.equal(state.jobs.length, 1);
  const row = state.jobs[0];
  return {
    state,
    row,
    sampled,
    submissions,
    setMode(next: typeof mode) {
      mode = next;
    },
  };
}

test("首派超时：落 FAILED + ACK_UNKNOWN（传输层），记下当时发出去的套餐与点数；提交前采过一次余额", async (t) => {
  const { row, sampled, submissions, state } = await firstDispatchTimesOut(t);
  assert.equal(row.status, "FAILED");
  assert.equal(row.submissionState, "ACK_UNKNOWN");
  assert.equal(row.submissionErrorClass, "acknowledgement_unknown:transport");
  assert.equal(row.submitAttempts, 1);
  assert.equal(row.providerRequestKey, `${row.id}:attempt:1`);
  assert.equal(row.providerPlanId, "video-plan-02");
  assert.equal(row.providerUnitPoints, 900);
  assert.deepEqual(sampled, [row.id]);
  assert.equal(submissions.length, 1);
  assert.equal(state.brief.status, "RENDER_FAILED");
  const body = JSON.parse(submissions[0].body);
  assert.deepEqual(body.input_images, [
    "https://blob.example/product-1.jpg",
    "https://blob.example/product-2.jpg",
    "https://blob.example/opening-frame.png",
  ]);
  /// 这一行正是对账的候选（只差满 3 分钟）
  assert.equal(
    ackReconcileIneligibility(row as never, null, new Date((row.finishedAt as Date).getTime() + 4 * 60_000)),
    null,
  );
});

test("认领 → 同键重投：供应商收到同一个 Idempotency-Key、逐字节相同的请求体；受理后任务在跑、brief 回到在途", async (t) => {
  const run = await firstDispatchTimesOut(t);
  const now = new Date();
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), false, "第二个认领者落空");
  assert.equal(run.row.submissionState, "SUBMITTING");
  assert.equal(run.row.submitAttempts, 2);
  assert.equal(run.row.status, "RUNNING");

  run.setMode("accept");
  const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
  assert.deepEqual(result, { outcome: "adopted" });
  assert.equal(run.submissions.length, 2);
  const [first, second] = run.submissions;
  assert.equal(second.key, first.key);
  assert.equal(second.key, `${run.row.id}:attempt:1`, "不铸 :attempt:2");
  assert.equal(second.body, first.body, "请求体逐字节相同");
  assert.equal(run.sampled.length, 1, "重投不是首派：不再记 pre_submit");

  assert.equal(run.row.status, "RUNNING");
  assert.equal(run.row.submissionState, "ACCEPTED");
  assert.equal(run.row.externalJobId, "shuyu-task-adopted");
  assert.equal(run.row.submitAttempts, 2);
  assert.equal(run.row.userSafeError, null);
  assert.equal(run.state.brief.status, "RENDERING");
  assert.equal(run.state.brief.errorMessage, null);
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), false);
});

test("同键重投被供应商对这份请求明确拒绝（400）→ FAILED + REJECTED，商家看到的是可重试的失败", async (t) => {
  const run = await firstDispatchTimesOut(t);
  const now = new Date();
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
  run.setMode("reject400");
  const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
  assert.equal(result.outcome, "rejected");
  assert.equal(run.row.status, "FAILED");
  assert.equal(run.row.submissionState, "REJECTED");
  assert.equal(run.row.submitAttempts, 2);
  const customer = classifyCustomerGenerationError(run.row as never);
  assert.notEqual(customer?.code, "SUBMISSION_ACK_UNKNOWN");
  assert.equal(run.state.brief.status, "RENDER_FAILED");
});

test("同键重投又超时 / 409 → 回到 FAILED + ACK_UNKNOWN（第 2 次，永不再对账）", async (t) => {
  for (const mode of ["fail", "conflict409"] as const) {
    await t.test(mode, async (st) => {
      const run = await firstDispatchTimesOut(st);
      const now = new Date();
      assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
      run.setMode(mode);
      const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
      assert.equal(result.outcome, "still_unknown");
      assert.equal(run.row.status, "FAILED");
      assert.equal(run.row.submissionState, "ACK_UNKNOWN");
      assert.equal(run.row.submitAttempts, 2);
      assert.match(String(run.row.submissionErrorClass), /^acknowledgement_unknown:/);
      assert.equal(classifyCustomerGenerationError(run.row as never)?.code, "SUBMISSION_ACK_UNKNOWN");
      assert.notEqual(ackReconcileIneligibility(run.row as never, null, new Date(), { ignoreMinAge: true }), null);
      assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), false);
    });
  }
});

test("认领之后任何异常都不让行卡在 SUBMITTING：重建请求失败 / 预检拒绝（没发出去）都落回 ACK_UNKNOWN", async (t) => {
  await t.test("brief 读不到", async (st) => {
    const run = await firstDispatchTimesOut(st);
    const now = new Date();
    assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
    (db.videoBrief as unknown as Record<string, unknown>).findUnique = async () => {
      throw new Error("db down");
    };
    const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
    assert.equal(result.outcome, "still_unknown");
    assert.equal(run.row.submissionState, "ACK_UNKNOWN");
    assert.equal(run.row.status, "FAILED");
    assert.equal(run.submissions.length, 1, "没有发出第二次");
  });
  await t.test("预检拒绝（确定没发出去）也不算确认未建单", async (st) => {
    const run = await firstDispatchTimesOut(st);
    const now = new Date();
    assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
    videoServiceTest.__setSubmitterForTests(async () => {
      throw new ProviderSubmissionError("plan gone", { providerId: "shuyu", stage: "preflight" });
    });
    st.after(() => videoServiceTest.__setSubmitterForTests(null));
    const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
    assert.equal(result.outcome, "still_unknown");
    assert.equal(run.row.submissionState, "ACK_UNKNOWN");
    assert.equal(run.row.submissionErrorClass, "acknowledgement_unknown:preflight");
  });
});

test("对账途中商家取消了（行变 CANCELLED）：受理结果不把它救活，也不改回 FAILED", async (t) => {
  const run = await firstDispatchTimesOut(t);
  const now = new Date();
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), true);
  videoServiceTest.__setSubmitterForTests(async () => {
    run.row.status = "CANCELLED";
    return { jobId: "shuyu-task-late" };
  });
  t.after(() => videoServiceTest.__setSubmitterForTests(null));
  const result = await quiet(() => resubmitClaimedAckUnknownJob({ ...run.row } as unknown as AckReconcileJobRow, now));
  assert.equal(result.outcome, "still_unknown");
  assert.equal(run.row.status, "CANCELLED");
  assert.equal(run.row.externalJobId, null);
});

test("余额判定没扣点 → 改判 FAILED + REJECTED（不调供应商），只改一次；已经对账过的行不改", async (t) => {
  const run = await firstDispatchTimesOut(t);
  const now = new Date();
  assert.equal(await rejectAckUnknownByBalanceVerdict(run.row as unknown as AckReconcileJobRow, now), true);
  assert.equal(run.row.submissionState, "REJECTED");
  assert.equal(run.row.submissionErrorClass, BALANCE_VERDICT_REJECTED_CLASS);
  assert.equal(run.row.status, "FAILED");
  assert.equal(run.submissions.length, 1);
  const customer = classifyCustomerGenerationError(run.row as never);
  assert.notEqual(customer?.code, "SUBMISSION_ACK_UNKNOWN");
  assert.equal(await rejectAckUnknownByBalanceVerdict(run.row as unknown as AckReconcileJobRow, now), false);
  assert.equal(await claimAckUnknownForSameKeyResubmit(run.row as unknown as AckReconcileJobRow, now), false);
});

test("提交前采样：mock 线路不采；采样抛错不影响提交", async (t) => {
  installEnv(t);
  installDb(t, briefRow());
  const sampled: string[] = [];
  videoServiceTest.__setSubmitterForTests(async () => ({ jobId: "task-ok" }));
  t.after(() => videoServiceTest.__setSubmitterForTests(null));
  videoServiceTest.__setBalanceSamplerForTests(async (jobId) => {
    sampled.push(jobId);
    throw new Error("balance down");
  });
  t.after(() => videoServiceTest.__setBalanceSamplerForTests(null));
  const segment = { segmentIndex: 0, fromSec: 0, toSec: 5, durationSec: 5, role: "hook", seedancePrompt: "Show it", negativePrompt: "" };
  const buddy = await quiet(() => videoServiceTest.submitSegmentJob({
    briefId: "brief_1", finalVideoId: "fv_1", aspectRatio: "9:16", segment, segmentCount: 1,
    referenceImageUrls: [], generateAudio: false, routeSnapshot: createVideoRouteSnapshot("buddy"),
  } as never));
  assert.equal(buddy.externalJobId, "task-ok");
  assert.equal(sampled.length, 1);
  const mock = await quiet(() => videoServiceTest.submitSegmentJob({
    briefId: "brief_2", finalVideoId: "fv_2", aspectRatio: "9:16", segment, segmentCount: 1,
    referenceImageUrls: [], generateAudio: false, routeSnapshot: createVideoRouteSnapshot("mock"),
  } as never));
  assert.equal(mock.externalJobId, "task-ok");
  assert.equal(sampled.length, 1, "mock 线路不采样");
});
