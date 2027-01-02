import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import {
  __test__ as storyboardTest,
  approveStoryboard,
  getApprovedStoryboardVideoReferences,
  listPendingStoryboardsForUser,
  reconcileStoryboardRun,
  regenerateStoryboardFrame,
  storyboardRunView,
} from "../src/lib/video-generation/storyboard-service";
import { STORYBOARD_FRAME_MAX_REGENERATIONS } from "../src/lib/video-generation/storyboard-frame-inputs";
import { StoryboardRequestError } from "../src/lib/video-generation/storyboard-request-error";
import { installFilmDb, type Row } from "./helpers/film-db";
import { approvedStoryboard } from "./helpers/film-dispatch";

/**
 * 2027-01-02：商家对着一张好的开场画面点「重画」，供应商这一次没画出来、钱也退了——原来那张好的却再也用不了，
 * 这次失败还占掉三次重画里的一次，用完之后页面上的按钮点了只会被拒。
 * 这里跑的是真的服务代码，库是内存里的（条件更新、唯一键、事务都真的判），供应商是假的。
 */

const MINUTE = 60_000;

function frame(id: string, overrides: Row = {}): Row {
  const attempt = overrides.attempt ?? 1;
  const ordinal = overrides.ordinal ?? 0;
  return {
    id, storyboardRunId: "run-1", ordinal, attempt, isCurrent: true, beat: "opening", prompt: "p",
    status: "SUCCEEDED", submissionState: "ACCEPTED", lastProviderStatus: "succeeded", externalTaskId: `task-${id}`,
    providerRequestKey: `storyboard:run-1:frame:${ordinal}:attempt:${attempt}`,
    submittedAt: new Date(Date.now() - 5 * MINUTE), createdAt: new Date(Date.now() - 6 * MINUTE), completedAt: new Date(),
    lastCheckedAt: null, availableAt: null, leaseOwner: null, leaseExpiresAt: null, pollErrors: 0,
    outputUrl: `https://blob.example/${id}.png`, outputAssetId: null, outputAsset: null, planId: "image-plan",
    inputAssetIds: [], inputImageUrls: [], errorCode: null, errorMessage: null, ...overrides,
  };
}

/** 正在画的一次重画。 */
const drawing = (id: string, overrides: Row = {}) =>
  frame(id, { status: "PROCESSING", lastProviderStatus: "processing", outputUrl: null, completedAt: null, ...overrides });
/** 没画出来、钱退了。 */
const refunded = (id: string, overrides: Row = {}) =>
  frame(id, { status: "FAILED", lastProviderStatus: "refunded", errorCode: "PROVIDER_REFUNDED", outputUrl: null, ...overrides });

function install(t: TestContext, frames: Row[], runOverrides: Row = {}) {
  const film = installFilmDb(t, {
    storyboardRun: [{
      ...approvedStoryboard(), id: "run-1", userId: "owner-1", status: "GENERATING", approvedAt: null, approvedById: null,
      errorCode: null, errorMessage: null, dispatchReservationKey: null, planningDegradations: [], ...runOverrides,
    }],
    storyboardFrame: frames,
  });
  /// 新建的那一次不真的交给供应商（提交另有测试）：提交那一步查不到这张就直接返回
  const target = db.storyboardFrame as unknown as Row;
  const findUnique = target.findUnique;
  target.findUnique = async () => null;
  t.after(() => { target.findUnique = findUnique; });
  const quiet = { info: console.info, warn: console.warn };
  console.info = () => undefined;
  console.warn = () => undefined;
  t.after(() => Object.assign(console, quiet));
  return film;
}

function supplier(t: TestContext, answer: () => Row) {
  storyboardTest.__setRuntimeDependenciesForTests({ pollTask: (async () => answer()) as never });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
}

const current = (film: ReturnType<typeof installFilmDb>, ordinal = 0) =>
  film.store.storyboardFrame.filter((row) => row.isCurrent && row.ordinal === ordinal).map((row) => row.id);
const view = async () => storyboardRunView(await reconcileStoryboardRun("run-1", "owner-1"));

test("🔴 重画没画出来、钱退了：之前那张好的换回来，这一轮回到等确认；这次失败不占重画次数，页面知道这是之前那张", async (t) => {
  const film = install(t, [frame("good", { isCurrent: false }), drawing("redo", { attempt: 2 })]);
  supplier(t, () => ({ status: "failed", rawStatus: "refunded", outputUrls: [] }));

  const run = await view();
  assert.deepEqual(current(film), ["good"]);
  assert.equal(film.store.storyboardFrame.find((row) => row.id === "redo")!.status, "FAILED");
  assert.equal(run.status, "AWAITING_APPROVAL", "和没点过重画一样");
  assert.equal(run.errorCode, null);
  assert.equal(run.canApprove, true);
  const [shown] = run.frames;
  assert.equal(shown.id, "good");
  assert.equal(shown.imageUrl, "https://blob.example/good.png");
  assert.equal(shown.redrawFailed, true);
  assert.equal(shown.redrawsLeft, STORYBOARD_FRAME_MAX_REGENERATIONS, "没画出来、没花钱的那一次不算");
  assert.equal(shown.canRegenerate, true);

  /// 再看一遍什么都不变
  const again = await view();
  assert.deepEqual([again.status, again.frames[0].id, again.frames[0].redrawsLeft], ["AWAITING_APPROVAL", "good", 3]);
});

test("🔴 换回来之后再重画：编号排在画过的每一次后面，交给供应商的键没有用过第二次", async (t) => {
  const film = install(t, [frame("good"), refunded("redo", { attempt: 2, isCurrent: false })], { status: "AWAITING_APPROVAL" });
  await regenerateStoryboardFrame({ userId: "owner-1", runId: "run-1", frameId: "good" });
  const made = film.store.storyboardFrame.find((row) => row.isCurrent)!;
  assert.equal(made.attempt, 3, "以前是「当前这张 + 1」= 2，和退了款的那一次同一个编号");
  assert.equal(made.providerRequestKey, "storyboard:run-1:frame:0:attempt:3");
  const keys = film.store.storyboardFrame.map((row) => row.providerRequestKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(film.store.storyboardFrame.find((row) => row.id === "good")!.isCurrent, false);
  assert.equal(film.store.storyboardRun[0].status, "GENERATING");
});

test("确认未知的那一次什么都不换：有任务号的还在核对，没任务号的后台会自己再投一次——定了之后才换", async (t) => {
  const unknown = (overrides: Row) =>
    frame("redo", { attempt: 2, status: "FAILED", submissionState: "ACK_UNKNOWN", lastProviderStatus: null, errorCode: "SUBMISSION_ACK_UNKNOWN", outputUrl: null, ...overrides });
  /// 没任务号、刚失败：后台 30 分钟内会自己重投（只对第 1 次尝试；这里是第 2 次，不会重投 → 算定了）
  let film = install(t, [frame("good", { isCurrent: false }), unknown({ attempt: 1, ordinal: 1, id: "first", externalTaskId: null }), frame("other", { ordinal: 1, attempt: 0, isCurrent: false })]);
  await storyboardTest.advanceRun("run-1");
  assert.deepEqual(current(film, 1), ["first"], "后台还会自己重投的：不换");

  /// 有任务号：reconcile 会把它接回去照真实状态办，这期间不换
  film = install(t, [frame("good", { isCurrent: false }), unknown({ externalTaskId: "task-redo" })]);
  await storyboardTest.advanceRun("run-1");
  assert.deepEqual(current(film), ["redo"]);
  assert.equal(film.store.storyboardFrame.find((row) => row.id === "good")!.isCurrent, false);

  /// 没任务号、也不会再自己重投了（第 2 次尝试）：问不到任何人，定了 → 换回来；这一次可能真花了钱，照算一次
  film = install(t, [frame("good", { isCurrent: false }), unknown({ externalTaskId: null })]);
  const run = storyboardRunView(await storyboardTest.advanceRun("run-1"));
  assert.deepEqual(current(film), ["good"]);
  assert.equal(run.status, "AWAITING_APPROVAL");
  assert.deepEqual([run.frames[0].redrawFailed, run.frames[0].redrawsLeft], [true, STORYBOARD_FRAME_MAX_REGENERATIONS - 1]);
});

test("之前没有好的画面：照旧是没画成，这一轮失败，可以重画", async (t) => {
  const film = install(t, [refunded("only")]);
  const run = storyboardRunView(await storyboardTest.advanceRun("run-1"));
  assert.deepEqual(current(film), ["only"]);
  assert.equal(run.status, "FAILED");
  assert.deepEqual(run.frames.map((shown) => [shown.status, shown.redrawFailed, shown.canRegenerate, shown.redrawsLeft]), [["FAILED", false, true, 3]]);
  /// 更早那次也没成的（第一张失败 → 重画又失败）：没有可换的
  const none = install(t, [refunded("a", { isCurrent: false }), refunded("b", { attempt: 2 })]);
  await storyboardTest.advanceRun("run-1");
  assert.deepEqual(current(none), ["b"]);
});

test("🔴 两边同时来（页面在读、后台也在查）：只换一次，结果一样，不会留下没有当前画面的位置", async (t) => {
  const film = install(t, [frame("good", { isCurrent: false }), refunded("redo", { attempt: 2 })]);
  const results = await Promise.all([storyboardTest.advanceRun("run-1"), storyboardTest.advanceRun("run-1"), storyboardTest.advanceRun("run-1")]);
  assert.deepEqual(current(film), ["good"]);
  assert.equal(film.store.storyboardFrame.filter((row) => row.isCurrent).length, 1);
  assert.equal(film.store.storyboardRun[0].status, "AWAITING_APPROVAL");
  for (const run of results) assert.deepEqual(storyboardRunView(await reconcileStoryboardRun(run.id)).frames.map((shown) => shown.id), ["good"]);
});

test("重画次数：画出来的才算；没画出来没花钱的不算；用完了 canRegenerate 是 false，接口给人话", async (t) => {
  /// 第一张 + 三次画出来的重画
  const film = install(
    t,
    [frame("a1", { isCurrent: false }), frame("a2", { attempt: 2, isCurrent: false }), refunded("a3", { attempt: 3, isCurrent: false }), frame("a4", { attempt: 4, isCurrent: false }), frame("a5", { attempt: 5 })],
    { status: "AWAITING_APPROVAL" },
  );
  let run = await view();
  assert.deepEqual([run.frames[0].redrawsLeft, run.frames[0].canRegenerate, run.frames[0].redrawFailed], [0, false, false], "2、4、5 三次画出来了；3 退了款不算");
  await assert.rejects(regenerateStoryboardFrame({ userId: "owner-1", runId: "run-1", frameId: "a5" }), (error: unknown) => {
    assert.ok(error instanceof StoryboardRequestError);
    assert.equal(error.code, "FRAME_REGENERATION_LIMIT");
    return true;
  });
  assert.deepEqual(current(film), ["a5"], "被拒的那一次什么都没动");

  /// 还剩一次
  const left = install(t, [frame("b1", { isCurrent: false }), frame("b2", { attempt: 2, isCurrent: false }), refunded("b3", { attempt: 3, isCurrent: false }), frame("b4", { attempt: 4 })], { status: "AWAITING_APPROVAL" });
  run = await view();
  assert.deepEqual([run.frames[0].redrawsLeft, run.frames[0].canRegenerate], [1, true]);
  /// 编号已经到 4 了，可真正画出来的只有两次：这一次接口也得放行（以前按编号数，这里会被拒）
  await regenerateStoryboardFrame({ userId: "owner-1", runId: "run-1", frameId: "b4" });
  assert.equal(left.store.storyboardFrame.find((row) => row.isCurrent)!.attempt, 5);
});

test("换回来的那张照常能选、能交去出片；成品库「还没开拍」那一组把这一轮当成画好了的", async (t) => {
  const film = install(t, [
    frame("good", { isCurrent: false, outputAssetId: "asset-good", outputAsset: { id: "asset-good", userId: "owner-1", url: "https://blob.example/good.png" } }),
    refunded("redo", { attempt: 2 }),
  ]);
  await storyboardTest.advanceRun("run-1");
  const waiting = await listPendingStoryboardsForUser("owner-1");
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].status, "AWAITING_APPROVAL");

  const approved = await approveStoryboard({ userId: "owner-1", runId: "run-1", frameId: "good" });
  assert.equal(approved.status, "APPROVED");
  assert.deepEqual(current(film), ["good"]);
  /// 已确认之后，退下来的那一次失败不会再把画面换来换去
  await storyboardTest.advanceRun("run-1");
  assert.deepEqual(current(film), ["good"]);
  assert.deepEqual(await getApprovedStoryboardVideoReferences({ userId: "owner-1", runId: "run-1" }), ["https://blob.example/good.png"]);
});

test("已取消的一轮、已交去出片的一轮：不换画面", async (t) => {
  for (const overrides of [{ status: "CANCELLED" }, { status: "APPROVED", videoBriefId: "brief-1" }] as Row[]) {
    const film = install(t, [frame("good", { isCurrent: false }), refunded("redo", { attempt: 2 })], overrides);
    await storyboardTest.advanceRun("run-1");
    assert.deepEqual(current(film), ["redo"], JSON.stringify(overrides));
  }
});
