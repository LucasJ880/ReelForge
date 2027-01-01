import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  __test__ as driver,
  advanceMachineVideoAutomations,
  cancelMachineVideoTask,
} from "../src/lib/services/machine-video-automation-service";
import { readMachineVideoTask } from "../src/lib/services/machine-video-task-service";
import { __test__ as storyboardTest } from "../src/lib/video-generation/storyboard-service";
import { chargedAmount, type Row } from "./helpers/film-db";
import { approvedStoryboard, installDispatch, openingFrame, type DispatchHarness } from "./helpers/film-dispatch";

/**
 * 机器开拍的驱动器接着真的派发核心、真的幂等登记、真的故事板重画与取消（2026-12-31，审计 reliability-ops 16）。
 * 以前的驱动器测试用的是假派发，看不出「重试只是把第一次的失败又放了一遍」。供应商和数据库都是替身，零计费。
 */

const ONE_FILM = 2;
const MIN = 60_000;

interface Machine extends DispatchHarness {
  automation: () => Row;
  /// 定时任务走一轮；after = 距离上一轮过了几分钟
  tick: (after?: number) => Promise<unknown>;
  cancel: () => ReturnType<typeof cancelMachineVideoTask>;
  view: () => ReturnType<typeof readMachineVideoTask>;
  /// 交给出图服务的次数（按请求键记）
  pictures: string[];
}

function machine(t: TestContext, options: { automation?: Row; storyboard?: Row; frame?: Row } = {}): Machine {
  const storyboard = approvedStoryboard({ approvalPolicy: "AUTO", purpose: "machine-auto-storyboard", ...options.storyboard });
  const film = installDispatch(t, [storyboard], {
    storyboardFrame: [openingFrame(storyboard, options.frame)],
    machineVideoTask: [{
      id: "task-1", userId: "owner-1", idempotencyKey: "bot-1", prompt: "A speckled clay mug", voiceoverScript: null, durationSec: 15,
      aspectRatio: "9:16", assetIds: ["asset-1"], storyboardRunId: "storyboard-1",
    }],
    machineVideoAutomation: [{
      id: "auto-1", taskId: "task-1", userId: "owner-1", state: "STORYBOARD", styleTemplateId: null, attempts: 0, nextAttemptAt: null,
      leaseUntil: null, weeklyWindowKey: null, weeklySlotReleased: false, callbackState: null, callbackAttempts: 0, callbackNextAt: null,
      callbackLastStatus: null, failureCode: null, failureMessage: null, failureRetryable: null, failureAction: null, createdAt: new Date(),
      updatedAt: new Date(), ...options.automation,
    }],
    adminUser: [{ id: "owner-1", email: "owner@example.test", name: "Owner", role: "CUSTOMER", userType: "PLATFORM", disabledAt: null }],
    workspace: [{ id: "workspace-1", ownerId: "owner-1" }],
  });
  const pictures: string[] = [];
  storyboardTest.__setRuntimeDependenciesForTests({
    submitTask: (async ({ requestKey }: { requestKey: string }) => {
      pictures.push(requestKey);
      return { externalTaskId: `image-task-again-${pictures.length}` };
    }) as never,
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
  let now = Date.now();
  return Object.assign(film, {
    pictures,
    automation: () => film.store.machineVideoAutomation[0],
    tick: (after = 1) => {
      now += after * MIN;
      film.forgetSupplier();
      return advanceMachineVideoAutomations({ deadlineMs: now + 280_000 }, { ...driver.prismaDeps, now: () => new Date(now) });
    },
    cancel: () => cancelMachineVideoTask("owner-1", "task-1"),
    view: () => readMachineVideoTask("owner-1", "task-1"),
  });
}

/** 画面没等到结果：故事板那边判了没画成。 */
const unanswered = (frame: Row) => ({
  storyboard: { status: "FAILED", approvedAt: null, errorCode: "FRAME_FAILED" },
  frame: { status: "FAILED", outputUrl: null, outputAsset: null, lastProviderStatus: "processing", completedAt: new Date(), ...frame },
});
const timedOut = unanswered({ errorCode: "FRAME_TIMED_OUT" });

test("supplier down for the first try, back for the second: the retry really submits, once, with one charge", async (t) => {
  const film = machine(t);
  film.supplierUp = false;
  await film.tick();
  assert.deepEqual([film.automation().state, film.automation().attempts], ["DISPATCHING", 1]);
  assert.equal(film.submits.length, 0);
  assert.equal(chargedAmount(film.store), 0, "没交出去，一分不扣");

  film.supplierUp = true;
  await film.tick(0.5);
  assert.equal(film.submits.length, 0, "没到点不抢跑");
  await film.tick();
  assert.equal(film.automation().state, "DISPATCHED");
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
  assert.equal(film.store.videoDispatchRequest.length, 1, "前后用的是同一个提交标识");

  await film.tick(10);
  assert.equal(film.submits.length, 1);
  assert.deepEqual([(await film.view())?.status, (await film.view())?.stage], ["running", "video_running"]);
});

test("the film was submitted but the driver died before noting it: the next round takes the stored answer", async (t) => {
  const film = machine(t);
  let drop = true;
  film.before = ({ table, args }) => {
    if (drop && table === "machineVideoAutomation" && args.data?.state === "DISPATCHED") throw new Error("connection reset");
  };
  await film.tick();
  drop = false;
  assert.equal(film.automation().state, "DISPATCHING");
  assert.equal(film.submits.length, 1);

  await film.tick();
  assert.equal(film.submits.length, 1, "上一轮的租约还在，不碰它");
  await film.tick(6);
  assert.equal(film.automation().state, "DISPATCHED");
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
});

test("the submission was cut off after the film existed: follow the film instead of calling it unknown", async (t) => {
  const film = machine(t);
  let drop = true;
  film.before = ({ table, method, args }) => {
    if (!drop) return;
    if (table === "videoDispatchRequest" && method === "updateMany" && args.data?.responseBody) throw new Error("connection reset");
    if (table === "machineVideoAutomation" && args.data?.state === "DISPATCHED") throw new Error("connection reset");
  };
  await film.tick();
  drop = false;
  assert.equal(film.store.videoDispatchRequest[0].state, "PROCESSING", "答复没登记上");

  await film.tick(6);
  assert.equal(film.automation().state, "DISPATCHED");
  assert.equal(film.submits.length, 1);
  assert.equal((await film.view())?.status, "running");
});

test("the owner pressed Generate in the studio first: the task follows that film and never makes a second one", async (t) => {
  const film = machine(t);
  assert.equal((await film.press("from-the-studio")).status, 200);
  await film.tick();
  assert.equal(film.automation().state, "DISPATCHED");
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
});

test("no answer about the opening picture: drawn once more, then filmed", async (t) => {
  for (const [what, setback] of [
    ["等过了期限", timedOut],
    ["交出去没收到确认", unanswered({ errorCode: "SUBMISSION_ACK_UNKNOWN", submissionState: "ACK_UNKNOWN", externalTaskId: null, lastProviderStatus: null })],
  ] as const) {
    await t.test(what, async (t) => {
      const film = machine(t, setback);
      await film.tick();
      assert.equal(film.automation().state, "STORYBOARD");
      assert.equal(film.pictures.length, 1);
      const frames = film.store.storyboardFrame;
      assert.deepEqual(frames.map((frame) => [frame.attempt, frame.isCurrent, frame.status]), [[1, false, "FAILED"], [2, true, "PROCESSING"]]);
      assert.equal(film.store.storyboardRun[0].status, "GENERATING");

      await film.tick();
      assert.equal(film.pictures.length, 1, "还在画，等着");
      Object.assign(frames[1], { status: "SUCCEEDED", outputUrl: "https://blob.example.test/owner-1/again.png", outputAsset: { id: "asset-3", userId: "owner-1", url: "https://blob.example.test/owner-1/again.png" } });
      film.store.storyboardRun[0].status = "APPROVED";
      await film.tick();
      assert.equal(film.automation().state, "DISPATCHED");
      assert.equal(film.submits.length, 1);
    });
  }
});

test("no answer twice: stops with a retryable timeout, not with advice to change the photo", async (t) => {
  const film = machine(t, { storyboard: timedOut.storyboard, frame: { ...timedOut.frame, attempt: 2 } });
  await film.tick();
  assert.equal(film.automation().state, "FAILED");
  assert.equal(film.pictures.length, 0);
  const view = await film.view();
  assert.deepEqual([view?.status, view?.failure?.code, view?.failure?.retryable, view?.failure?.action], ["failed", "PROVIDER_TIMEOUT", true, "retry"]);
  assert.doesNotMatch(view?.failure?.message ?? "", /商品图|描述/);
  assert.equal(chargedAmount(film.store), 0);
});

test("the picture's task id is known but its answer was lost: wait for the poller, do not pay for another one", async (t) => {
  const film = machine(t, unanswered({ errorCode: "SUBMISSION_ACK_UNKNOWN", submissionState: "ACK_UNKNOWN" }));
  await film.tick();
  assert.equal(film.automation().state, "STORYBOARD");
  assert.equal(film.pictures.length, 0);
});

test("the picture was refused or refunded: same answer as before, no automatic redraw", async (t) => {
  const film = machine(t, unanswered({ errorCode: "PROVIDER_REFUNDED", lastProviderStatus: "refunded" }));
  await film.tick();
  assert.deepEqual([film.automation().state, film.automation().failureCode], ["FAILED", "QUALITY_BLOCKED"]);
  assert.equal(film.pictures.length, 0);
});

test("cancel between two tries: nothing is submitted afterwards, and the bot's key is free again", async (t) => {
  const film = machine(t);
  film.supplierUp = false;
  await film.tick();
  const cancelled = await film.cancel();
  assert.ok(cancelled.ok);
  assert.equal(cancelled.view.status, "cancelled");
  assert.equal(film.store.storyboardRun[0].status, "CANCELLED");
  assert.match(film.store.machineVideoTask[0].idempotencyKey, /^bot-1#cancelled:/);

  film.supplierUp = true;
  await film.tick(5);
  assert.equal(film.automation().state, "CANCELLED");
  assert.equal(film.submits.length, 0);
  assert.equal(chargedAmount(film.store), 0);
});

test("cancel while the film is being handed over is refused; a minute later it cancels that film and returns the credit", async (t) => {
  const film = machine(t);
  const answers: string[] = [];
  film.onSubmit = async () => {
    const answer = await film.cancel();
    answers.push(answer.ok ? "cancelled" : `${answer.status} ${answer.code}`);
    return "task-1";
  };
  await film.tick();
  assert.deepEqual(answers, ["409 INVALID_STATE"]);
  assert.equal(film.automation().state, "DISPATCHED");

  assert.ok((await film.cancel()).ok);
  assert.equal(film.store.videoJob[0].status, "CANCELLED");
  assert.equal(chargedAmount(film.store), 0);
  assert.equal(film.submits.length, 1);
});

test("cancel while the opening picture waits for its second try: no redraw, no film", async (t) => {
  const film = machine(t, timedOut);
  const cancelled = await film.cancel();
  assert.ok(cancelled.ok);
  assert.equal(cancelled.view.status, "cancelled");
  await film.tick();
  assert.deepEqual([film.automation().state, film.pictures.length, film.submits.length], ["CANCELLED", 0, 0]);
});

test("cancelled in the middle of the redraw: the new picture's round is stopped too", async (t) => {
  const film = machine(t, timedOut);
  storyboardTest.__setRuntimeDependenciesForTests({
    submitTask: (async () => {
      film.pictures.push("again");
      assert.ok((await film.cancel()).ok);
      return { externalTaskId: "image-task-again" };
    }) as never,
  });
  await film.tick();
  assert.equal(film.automation().state, "CANCELLED");
  assert.equal(film.store.storyboardRun[0].status, "CANCELLED");
  await film.tick(5);
  assert.deepEqual([film.pictures.length, film.submits.length], [1, 0]);
});
