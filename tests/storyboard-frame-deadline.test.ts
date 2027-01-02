import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import {
  __test__ as storyboardTest,
  pollPendingStoryboardRuns,
  reconcileStoryboardRun,
  storyboardRunView,
} from "../src/lib/video-generation/storyboard-service";

/**
 * 开场画面的期限与后台的排队（2026-12-31）。以前供应商一直说「还在画」、或者画好了取不回来，这张画面就永远停在
 * 「正在画」，商家既不能重画也看不到原因；而后台一轮只看最老的几轮，几轮卡住之后，后来的轮次再也没人看。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const MINUTE = 60_000;

function patch(t: TestContext, model: unknown, patches: Row) {
  const target = model as Row;
  const originals = Object.fromEntries(Object.keys(patches).map((key) => [key, target[key]]));
  Object.assign(target, patches);
  t.after(() => Object.assign(target, originals));
}

function frame(id: string, overrides: Row = {}): Row {
  return {
    id, storyboardRunId: "run-1", ordinal: Number(id.slice(1)), attempt: 1, isCurrent: true, beat: "opening", prompt: "p",
    status: "PROCESSING", submissionState: "ACCEPTED", lastProviderStatus: "processing", externalTaskId: `task-${id}`,
    submittedAt: new Date(), createdAt: new Date(), lastCheckedAt: null, completedAt: null, availableAt: null,
    leaseOwner: null, leaseExpiresAt: null, pollErrors: 0, outputUrl: null, outputAsset: null, planId: "image-plan",
    errorCode: null, errorMessage: null, ...overrides,
  };
}

const drawn = (id: string, overrides: Row = {}) =>
  frame(id, { status: "SUCCEEDED", lastProviderStatus: "succeeded", outputUrl: `https://blob.example/${id}.png`, ...overrides });

const SCRIPT = { kind: "director_script", version: 1, openingCandidates: 2 };

function run(frames: Row[], overrides: Row = {}): Row {
  return {
    id: "run-1", userId: "owner-1", status: "GENERATING", approvalPolicy: "MANUAL", durationSec: 15, aspectRatio: "9:16",
    approvedAt: null, errorCode: null, errorMessage: null, dispatchReservationKey: null, videoBriefId: null, videoJobId: null,
    planningDegradations: [], visualReference: SCRIPT, frames, ...overrides,
  };
}

/** 一轮故事板的库：画面的条件更新按 id、状态和租约真的判。 */
function oneRun(t: TestContext, row: Row) {
  const updateFrame = async ({ where, data }: { where: Row; data: Row }) => {
    const target = row.frames.find((item: Row) => item.id === where.id);
    if (!target) return { count: 0 };
    if (where.status && target.status !== where.status) return { count: 0 };
    if (where.leaseOwner && target.leaseOwner !== where.leaseOwner) return { count: 0 };
    for (const [key, value] of Object.entries(data)) target[key] = value && typeof value === "object" && "increment" in value ? target[key] + value.increment : value;
    return { count: 1 };
  };
  patch(t, db.storyboardFrame, {
    updateMany: updateFrame,
    findUnique: async () => null,
    findFirst: async ({ where }: { where: Row }) => {
      const target = row.frames.find((item: Row) => item.id === where.id && item.leaseOwner === where.leaseOwner);
      return target ? { ...target, storyboardRun: { ...row } } : null;
    },
  });
  patch(t, db.storyboardRun, {
    findFirst: async () => ({ ...row, frames: row.frames.map((item: Row) => ({ ...item })) }),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (where.status?.in ? !where.status.in.includes(row.status) : where.status && where.status !== row.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  });
  patch(t, db.mediaAsset, { deleteMany: async () => ({ count: 1 }) });
  patch(t, db, { $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ storyboardFrame: { updateMany: updateFrame } }) });
  patch(t, console, { warn: () => undefined, error: () => undefined });
  return row;
}

/** 出图服务怎么答；存储默认是好的。 */
function provider(t: TestContext, answer: () => Row | Promise<Row>, upload: () => Promise<Row> = async () => ({ key: "k", url: "https://blob.example/new.png" })) {
  storyboardTest.__setRuntimeDependenciesForTests({
    pollTask: (async () => answer()) as never,
    fetchOutput: (async () => ({ bytes: Buffer.from("png"), mimeType: "image/png" })) as never,
    storage: (() => ({ isConfigured: () => true, uploadBuffer: upload, deleteObject: async () => undefined })) as never,
    createAsset: (async () => ({ id: "asset-new", url: "https://blob.example/new.png" })) as never,
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
}

const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
const stillDrawing = () => ({ status: "processing", rawStatus: "processing", outputUrls: [] });
const finished = () => ({ status: "succeeded", rawStatus: "succeeded", outputUrls: ["https://supplier.example/a.png"] });

test("供应商没画成、钱也退了的那一张：不算试用账号今天画过的；退款没确认的、机器建的轮次不还", async (t) => {
  const enforce = process.env.QUOTA_ENFORCE;
  process.env.QUOTA_ENFORCE = "true";
  t.after(() => { if (enforce === undefined) delete process.env.QUOTA_ENFORCE; else process.env.QUOTA_ENFORCE = enforce; });
  const orderedAt = new Date("2026-12-30T23:50:00.000Z");
  const counts = new Map([["storyboard-trial-frames:user:owner-1@2026-12-30", 2], ["storyboard-trial-frames:all@2026-12-30", 1]]);
  let tier = "trial";
  patch(t, db.workspace, { findUnique: async () => ({ planId: "starter", owner: { subscriptionTier: tier } }) });
  patch(t, db.rateLimitBucket, {
    updateMany: async ({ where }: { where: Row }) => {
      const key = `${where.bucketKey}@${where.windowKey}`;
      if (!counts.get(key)) return { count: 0 };
      counts.set(key, counts.get(key)! - 1);
      return { count: 1 };
    },
  });
  const failedWith = async (rawStatus: string, overrides: Row = {}, frameOverrides: Row = {}) => {
    const row = oneRun(t, run([frame("f0", { createdAt: orderedAt, submittedAt: new Date(), ...frameOverrides }), drawn("f1")], overrides));
    provider(t, () => ({ status: "failed", rawStatus, outputUrls: [] }));
    await reconcileStoryboardRun("run-1", "owner-1");
    return row.frames[0].errorCode;
  };

  assert.equal(await failedWith("refunded"), "PROVIDER_REFUNDED");
  assert.deepEqual([...counts.values()], [1, 0], "按下单那天的两份各还一个");
  /// 合用的那份已经是 0：不减成负数
  assert.equal(await failedWith("refunded"), "PROVIDER_REFUNDED");
  assert.deepEqual([...counts.values()], [0, 0]);

  counts.set("storyboard-trial-frames:user:owner-1@2026-12-30", 2).set("storyboard-trial-frames:all@2026-12-30", 2);
  assert.equal(await failedWith("refund_error"), "PROVIDER_REFUND_ERROR");
  assert.equal(await failedWith("failed", {}, { pollErrors: 6 }), "PROVIDER_FAILED");
  assert.equal(await failedWith("refunded", { approvalPolicy: "AUTO" }), "PROVIDER_REFUNDED");
  assert.deepEqual([...counts.values()], [2, 2]);
  /// 付费账号的图没占过试用的名额：退了款也不往试用账号合用的那份里还（不然每退一张，试用账号当天就多画一张）
  tier = "free";
  assert.equal(await failedWith("refunded"), "PROVIDER_REFUNDED");
  assert.deepEqual([...counts.values()], [2, 2]);
});

test("供应商先说「失败」、过一会儿才说「已退款」：头一回不当定论，问到退款就能重画；一直是「失败」，再问六次才按退款没确认收场", async (t) => {
  let answer = "failed";
  provider(t, () => ({ status: "failed", rawStatus: answer, outputUrls: [] }));
  const ask = () => reconcileStoryboardRun("run-1", "owner-1");

  const refundedLater = oneRun(t, run([frame("f0"), drawn("f1")]));
  await ask();
  assert.deepEqual(
    [refundedLater.frames[0].status, refundedLater.frames[0].lastProviderStatus, refundedLater.frames[0].errorCode],
    ["PROCESSING", "failed", null],
    "还在等它说清楚，不落成失败",
  );
  assert.ok(refundedLater.frames[0].availableAt > new Date(), "歇 20 秒再问");
  answer = "refunded";
  await ask();
  assert.deepEqual([refundedLater.frames[0].status, refundedLater.frames[0].errorCode], ["FAILED", "PROVIDER_REFUNDED"]);
  assert.equal(storyboardRunView(refundedLater as never).frames[0].canRegenerate, true);

  answer = "failed";
  const neverRefunded = oneRun(t, run([frame("f0"), drawn("f1")]));
  for (let asked = 1; asked <= 6; asked += 1) {
    await ask();
    assert.equal(neverRefunded.frames[0].status, "PROCESSING", `第 ${asked} 次`);
  }
  await ask();
  assert.deepEqual([neverRefunded.frames[0].status, neverRefunded.frames[0].errorCode], ["FAILED", "PROVIDER_FAILED"]);
});

test("画了 45 分钟还没好：按没画成收场，可以重画；没到点的接着等", async (t) => {
  provider(t, stillDrawing);
  const waiting = oneRun(t, run([frame("f0", { submittedAt: ago(44) }), drawn("f1")]));
  await reconcileStoryboardRun("run-1");
  assert.equal(waiting.frames[0].status, "PROCESSING");
  assert.equal(waiting.frames[0].leaseOwner, null, "放开租约，下一轮还能接着看");
  assert.ok(waiting.frames[0].lastCheckedAt instanceof Date);

  waiting.frames[0].submittedAt = ago(46);
  const view = storyboardRunView(await reconcileStoryboardRun("run-1"));
  assert.deepEqual(
    [view.frames[0]!.status, view.frames[0]!.errorCode, view.frames[0]!.canRegenerate, view.frames[0]!.waitedSec],
    ["FAILED", "FRAME_TIMED_OUT", true, null],
  );
  /// 另一张画好了：这一轮照样能用，不判整轮失败
  assert.equal(view.status, "AWAITING_APPROVAL");
  assert.equal(view.canApprove, true);
});

test("两张都没等到：整轮说的是「画得太久」，不是含糊的失败", async (t) => {
  provider(t, stillDrawing);
  oneRun(t, run([frame("f0", { submittedAt: ago(50) }), frame("f1", { submittedAt: ago(50) })]));
  const view = storyboardRunView(await reconcileStoryboardRun("run-1"));
  assert.deepEqual([view.status, view.errorCode], ["FAILED", "FRAME_TIMED_OUT"]);
  assert.ok(view.frames.every((item) => item.canRegenerate));
});

test("查不到结果（供应商接口报错）：歇 20 秒再问；一直问不到，到点也要收场", async (t) => {
  provider(t, () => { throw new Error("gateway timeout"); });
  const row = oneRun(t, run([frame("f0", { submittedAt: ago(5), pollErrors: 2 }), drawn("f1")]));
  await reconcileStoryboardRun("run-1");
  assert.deepEqual([row.frames[0].status, row.frames[0].pollErrors], ["PROCESSING", 3]);
  const pause = row.frames[0].availableAt.getTime() - Date.now();
  assert.ok(pause > 10_000 && pause <= 20_000);

  Object.assign(row.frames[0], { submittedAt: ago(46), availableAt: null });
  await reconcileStoryboardRun("run-1");
  assert.deepEqual([row.frames[0].status, row.frames[0].errorCode], ["FAILED", "FRAME_TIMED_OUT"]);
});

test("到点那一刻问到的是「画好了」：照收，不因为慢就丢掉", async (t) => {
  provider(t, finished);
  const row = oneRun(t, run([frame("f0", { submittedAt: ago(90) }), drawn("f1")]));
  await reconcileStoryboardRun("run-1");
  assert.deepEqual([row.frames[0].status, row.frames[0].outputUrl, row.frames[0].errorCode], ["SUCCEEDED", "https://blob.example/new.png", null]);
});

test("画好了但存不下来：放开租约过一会儿再存，不用干等租约过期；一直存不下来到点收场", async (t) => {
  provider(t, finished, async () => { throw new Error("storage unavailable"); });
  const row = oneRun(t, run([frame("f0", { submittedAt: ago(3) }), drawn("f1")]));
  await reconcileStoryboardRun("run-1");
  assert.deepEqual([row.frames[0].status, row.frames[0].leaseOwner, row.frames[0].pollErrors], ["PROCESSING", null, 1]);
  assert.ok(row.frames[0].availableAt > new Date());

  Object.assign(row.frames[0], { submittedAt: ago(46), availableAt: null });
  await reconcileStoryboardRun("run-1");
  assert.deepEqual([row.frames[0].status, row.frames[0].errorCode], ["FAILED", "FRAME_TIMED_OUT"]);
});

test("没画成的画面说得出下一步：能重画、我们在查、或只能用另一张；排查用的原码不下发", () => {
  const code = (overrides: Row, status = "FAILED") =>
    storyboardRunView(run([frame("f0", { status: "FAILED", completedAt: new Date(), ...overrides }), drawn("f1")], { status }) as never).frames[0]!;
  const unknown = { submissionState: "ACK_UNKNOWN", externalTaskId: null, errorCode: "SUBMISSION_ACK_UNKNOWN" };
  const cases: Array<[string, Row, string, string | null, boolean]> = [
    ["退了款", { errorCode: "PROVIDER_REFUNDED", lastProviderStatus: "refunded" }, "FAILED", "FRAME_FAILED", true],
    ["当场被拒", { errorCode: "PROVIDER_REJECTED", submissionState: "REJECTED" }, "FAILED", "FRAME_FAILED", true],
    ["当初的线路已经下线", { errorCode: "PROVIDER_RETIRED", planId: "runway:gpt_image_2" }, "FAILED", "FRAME_FAILED", true],
    ["退没退款还不清楚", { errorCode: "PROVIDER_FAILED", lastProviderStatus: "failed" }, "FAILED", "BILLING_STATE_UNCONFIRMED", false],
    ["有任务号，正在按真实状态接回来", { ...unknown, externalTaskId: "task-1" }, "FAILED", "FRAME_CHECKING", false],
    ["没有任务号，后台会自己重投一次", unknown, "FAILED", "FRAME_CHECKING", true],
    ["过了自动重投的时间", { ...unknown, completedAt: ago(31) }, "FAILED", "FRAME_FAILED", true],
    ["已经重投过一次", { ...unknown, attempt: 2 }, "FAILED", "FRAME_FAILED", true],
    ["另一张画好了、等着选：后台不再自动重投，别说「在查」", unknown, "AWAITING_APPROVAL", "FRAME_FAILED", true],
    ["这一轮已取消", { errorCode: "STORYBOARD_CANCELLED", submissionState: "NOT_STARTED" }, "CANCELLED", "STORYBOARD_CANCELLED", false],
  ];
  for (const [what, overrides, status, errorCode, canRegenerate] of cases) {
    const view = code(overrides, status);
    assert.deepEqual([view.errorCode, view.canRegenerate], [errorCode, canRegenerate], what);
  }
  assert.equal(storyboardRunView(run([drawn("f0"), drawn("f1")]) as never).frames[0]!.errorCode, null);
});

/** 按查询条件真的筛画面（只认这条查询用到的写法）。 */
function wanted(where: Row, item: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") return condition.some((branch: Row) => wanted(branch, item));
    if (condition && typeof condition === "object") return "in" in condition ? condition.in.includes(item[key]) : item[key] !== condition.not;
    return item[key] === condition;
  });
}

test("后台排队：最久没看过的先看——老的几轮一直卡着，也轮得到后来的；画面都好了只差收尾的排最前", async (t) => {
  const seenAt = (minutes: number, overrides: Row = {}) => frame("f0", { lastCheckedAt: ago(minutes), submittedAt: ago(40), ...overrides });
  const stuck = Array.from({ length: 60 }, (_, index) => ({ id: `stuck-${index}`, frames: [seenAt(1)] }));
  /// 一张早就判了没画成、另一张刚看过：不能因为没画成的那张停在半小时前，就一直排在别人前面
  const halfFailed = { id: "half-failed", frames: [seenAt(30, { status: "FAILED", submissionState: "REJECTED" }), seenAt(0.5)] };
  const fresh = { id: "fresh", frames: [seenAt(0, { lastCheckedAt: null, submittedAt: ago(3) })] };
  const queued = { id: "queued", frames: [seenAt(1), seenAt(0, { status: "QUEUED", lastCheckedAt: null, submittedAt: null, createdAt: ago(5) })] };
  /// 交没交出去不确定、但有任务号：要按它去查真实状态
  const unsure = { id: "unsure", frames: [seenAt(0, { status: "FAILED", submissionState: "ACK_UNKNOWN", lastCheckedAt: null, submittedAt: ago(8) })] };
  const done = { id: "done", frames: [drawn("f0"), drawn("f1")] };
  let asked: Row = {};
  const seen: string[] = [];
  patch(t, db.storyboardRun, {
    findMany: async (args: Row) => {
      asked = args;
      return [halfFailed, ...stuck, queued, fresh, unsure, done].map((row) => ({ id: row.id, frames: row.frames.filter((item) => wanted(args.select.frames.where, item)) }));
    },
    findFirst: async ({ where }: { where: Row }) => {
      seen.push(where.id);
      return null;
    },
  });
  patch(t, db.storyboardFrame, { findMany: async () => [] });
  patch(t, console, { error: () => undefined });

  await pollPendingStoryboardRuns(4);
  assert.deepEqual(seen, ["done", "unsure", "queued", "fresh"]);
  assert.ok(asked.take >= 200, "候选要捞得比一轮能看的多，才轮得到后来的");
  seen.length = 0;
  await pollPendingStoryboardRuns(500);
  assert.equal(seen.length, 50, "一轮最多看 50 个");
});
