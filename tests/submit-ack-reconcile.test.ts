/**
 * 提交确认未知（SUBMISSION_ACK_UNKNOWN）的对账（2026-11-30）：
 * 11-30 第一条真机机器开拍任务提交 Shuyu 时恰好在 45 秒超时，落成 FAILED + ACK_UNKNOWN、之后谁都不敢动。
 *  A. 提交确认上限提到 90 秒；机器开拍驱动器剩余时间不够「90 秒 + 余量」就不开始派发。
 *  B/D. 余额差判定（开关关着也判、只记日志与采样）+ 分级开关 SUBMIT_ACK_RECONCILE（off / balance / on）：
 *     balance 只把「余额证明没扣点」的改判成确认未建单；on 另外对 charged / inconclusive 同键重投一次（一辈子一次）。
 *  C. 机器任务：任务回到在跑后查询照常跟着视频走；开关打开时，还可能变的确认未知先不发 failed 回调。
 * 这里只用注入的依赖 / 内存里的假行，不连库、不调供应商。
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Session } from "next-auth";
import {
  ACK_RECONCILE_ERROR_CLASS,
  ACK_RECONCILE_MIN_AGE_MS,
  ACK_RECONCILE_WINDOW_MS,
  ackReconcileAction,
  ackReconcileIneligibility,
  balanceVerdict,
  chargedAgainLabel,
  classifyResubmitFailure,
  submitAckReconcileMode,
  type AckReconcileContext,
  type BalanceVerdict,
  type SubmitAckReconcileMode,
} from "../src/lib/video-generation/ack-reconcile-policy";
import { ProviderSubmissionError } from "../src/lib/video-generation/providers/submission-error";
import {
  ACK_RESUBMIT_BUDGET_MS,
  ackReconcileMayChangeBrief,
  reconcileAckUnknownSubmissions,
  type AckReconcileDeps,
  type SampleInsertResult,
} from "../src/lib/services/ack-reconcile-service";
import type { BalanceSampleRow } from "../src/lib/services/provider-balance-sample-service";
import { samplePreSubmitBalance } from "../src/lib/services/provider-balance-sample-service";
import type { AckReconcileJobRow, SameKeyResubmitResult } from "../src/lib/services/video-service";
import { SHUYU_VIDEO_SUBMIT_TIMEOUT_MS, createShuyuVideoTask } from "../src/lib/providers/shuyu";
import {
  DISPATCH_MIN_REMAINING_MS,
  advanceMachineVideoAutomations,
  type MachineAutomationDeps,
  type MachineAutomationRecord,
} from "../src/lib/services/machine-video-automation-service";
import { projectMachineVideoTask } from "../src/lib/services/machine-video-task-status";
import type { MachineVideoTaskView } from "../src/lib/contracts/machine-video-api";
import { Prisma } from "@prisma/client";

const NOW = new Date("2026-11-30T12:00:00.000Z");

function minutesAgo(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * 60_000);
}

function eligibleJob(overrides: Partial<AckReconcileJobRow> = {}): AckReconcileJobRow {
  return {
    id: "job_1",
    status: "FAILED",
    submissionState: "ACK_UNKNOWN",
    submissionErrorClass: ACK_RECONCILE_ERROR_CLASS,
    submitAttempts: 1,
    externalJobId: null,
    providerRequestKey: "job_1:attempt:1",
    providerPlanId: "video-plan-113",
    providerUnitPoints: 2700,
    segmentDurationSec: 30,
    videoRouteSnapshot: "buddy",
    videoModelSnapshot: "studio-video",
    videoProviderAdapterSnapshot: "shuyu",
    videoBriefId: "brief_1",
    batchJobId: null,
    finalVideoId: "fv_1",
    segmentIndex: 0,
    replacesJobId: null,
    supersededAt: null,
    finishedAt: minutesAgo(5),
    ...overrides,
  } as AckReconcileJobRow;
}

const OK_CONTEXT: AckReconcileContext = {
  briefTakenDown: false,
  orderCancelled: false,
  customerCancelled: false,
  ownerDisabled: false,
};

// ---------------------------------------------------------------------------
// A. 提交确认上限与驱动器余量
// ---------------------------------------------------------------------------

test("A：视频提交的确认上限是 90 秒（11-30 那条 30 秒的 image2video 恰好在 45 秒被掐断）", () => {
  assert.equal(SHUYU_VIDEO_SUBMIT_TIMEOUT_MS, 90_000);
  const source = readFileSync("src/lib/providers/shuyu.ts", "utf8");
  assert.match(source, /const VIDEO_SUBMIT_TIMEOUT_MS = 90_000;/);
  /// 统一的超时上限就是这个常量：没有别的地方把提交压回更低
  assert.match(source, /Math\.min\(\s*VIDEO_SUBMIT_TIMEOUT_MS,/);
});

test("A：提交真的等满 90 秒才放弃（89.999 秒时还在等），放弃后是确认未知 · 传输层", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;
  const pending = createShuyuVideoTask({
    env: { SHUYU_API_KEY: "secret" },
    fetchImpl: (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      }),
    providerRequestKey: "job-timeout:attempt:1",
    prompt: "Show the product.",
    duration: 5,
    aspectRatio: "9:16",
    inputImages: ["https://example.com/product.jpg"],
    planId: "video-plan-02",
  }).then(
    () => null,
    (reason: unknown) => reason,
  );
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(89_999);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(aborted, false, "45 秒、89 秒都还在等回执");
  t.mock.timers.tick(1);
  const error = await pending;
  assert.equal(aborted, true);
  assert.ok(error instanceof ProviderSubmissionError);
  assert.equal(error.disposition, "acknowledgement_unknown");
  assert.equal(error.stage, "transport");
});

test("A：机器开拍驱动器至少留「提交确认上限 + 一分钟」才开始派发；创作台派发路由给满 300 秒", () => {
  assert.ok(DISPATCH_MIN_REMAINING_MS >= SHUYU_VIDEO_SUBMIT_TIMEOUT_MS + 30_000);
  assert.equal(DISPATCH_MIN_REMAINING_MS, 150_000);
  const route = readFileSync("src/app/api/video-generation/dispatch/route.ts", "utf8");
  assert.match(route, /export const maxDuration = 300;/);
  /// 机器开拍的 cron 本身是 300 秒，每轮预算 280 秒，够开始一次派发
  const cron = readFileSync("src/app/api/cron/machine-video-auto/route.ts", "utf8");
  assert.match(cron, /export const maxDuration = 300;/);
});

// ---------------------------------------------------------------------------
// 纯规则
// ---------------------------------------------------------------------------

test("开关：只认 on / balance（大小写、空白不敏感），其余一律 off", () => {
  const cases: Array<[string | undefined, SubmitAckReconcileMode]> = [
    [undefined, "off"],
    ["", "off"],
    ["off", "off"],
    ["true", "off"],
    ["1", "off"],
    ["yes", "off"],
    ["on", "on"],
    [" ON ", "on"],
    ["balance", "balance"],
    ["Balance", "balance"],
  ];
  for (const [value, expected] of cases) {
    assert.equal(submitAckReconcileMode({ SUBMIT_ACK_RECONCILE: value }), expected, String(value));
  }
});

test("候选条件：每一条排除条件单独都能把任务排除", () => {
  assert.equal(ackReconcileIneligibility(eligibleJob(), OK_CONTEXT, NOW), null);
  const excluded: Array<[string, Partial<AckReconcileJobRow>, string]> = [
    ["仍在跑", { status: "RUNNING" }, "status"],
    ["确认拒绝", { submissionState: "REJECTED" }, "submission_state"],
    ["409 冲突", { submissionErrorClass: "acknowledgement_unknown:provider_response" }, "error_class"],
    ["5xx", { submissionErrorClass: "acknowledgement_unknown:provider_response" }, "error_class"],
    ["响应解析失败", { submissionErrorClass: "acknowledgement_unknown:response_decode" }, "error_class"],
    ["本地落库失败", { submissionErrorClass: "acknowledgement_unknown:persistence" }, "error_class"],
    ["已经对账过一次", { submitAttempts: 2 }, "attempts"],
    ["已经有任务号", { externalJobId: "task_x" }, "has_external_id"],
    ["没有幂等键", { providerRequestKey: null }, "no_request_key"],
    ["已下线的 runway", { videoRouteSnapshot: "runway", videoProviderAdapterSnapshot: "runway" }, "route"],
    ["已下线的 byteplus", { videoRouteSnapshot: "byteplus_international", videoProviderAdapterSnapshot: "byteplus" }, "route"],
    ["mock", { videoRouteSnapshot: "mock", videoProviderAdapterSnapshot: "mock" }, "route"],
    ["批量行", { batchJobId: "batch_1" }, "not_single_video"],
    ["没有 brief", { videoBriefId: null }, "not_single_video"],
    ["被替换的旧行", { supersededAt: minutesAgo(1) }, "not_current_segment"],
    ["重做候选行", { replacesJobId: "job_0", finalVideoId: null }, "not_current_segment"],
    ["旧单段线路的行", { segmentIndex: null }, "not_current_segment"],
    ["超过 30 分钟", { finishedAt: minutesAgo(31) }, "too_old"],
    ["失败还不到 3 分钟", { finishedAt: minutesAgo(2) }, "too_recent"],
  ];
  for (const [label, overrides, reason] of excluded) {
    assert.equal(ackReconcileIneligibility(eligibleJob(overrides), OK_CONTEXT, NOW), reason, label);
  }
  const contexts: Array<[string, Partial<AckReconcileContext>, string]> = [
    ["成片撤回", { briefTakenDown: true }, "taken_down"],
    ["订单已取消", { orderCancelled: true }, "cancelled"],
    ["商家取消过", { customerCancelled: true }, "cancelled"],
    ["账号停用", { ownerDisabled: true }, "owner_disabled"],
  ];
  for (const [label, overrides, reason] of contexts) {
    assert.equal(ackReconcileIneligibility(eligibleJob(), { ...OK_CONTEXT, ...overrides }, NOW), reason, label);
  }
  /// 回调判断「还可能变」时，失败不到 3 分钟的也算
  assert.equal(
    ackReconcileIneligibility(eligibleJob({ finishedAt: minutesAgo(1) }), null, NOW, { ignoreMinAge: true }),
    null,
  );
  assert.equal(ACK_RECONCILE_MIN_AGE_MS, 3 * 60_000);
  assert.equal(ACK_RECONCILE_WINDOW_MS, 30 * 60_000);
});

test("余额判定（表驱动）", () => {
  const cases: Array<[string, Parameters<typeof balanceVerdict>[0], BalanceVerdict, number | null]> = [
    ["没有提交前采样", { samplePoints: null, nowPoints: 9000, otherActivity: false, expectedPoints: 2700 }, "inconclusive", null],
    ["余额拿不到", { samplePoints: 10000, nowPoints: null, otherActivity: false, expectedPoints: 2700 }, "inconclusive", null],
    ["期间有别的活动", { samplePoints: 10000, nowPoints: 10000, otherActivity: true, expectedPoints: 2700 }, "inconclusive", 0],
    ["没变", { samplePoints: 10000, nowPoints: 10000, otherActivity: false, expectedPoints: 2700 }, "not_charged", 0],
    ["反而多了（退点）", { samplePoints: 10000, nowPoints: 10100, otherActivity: false, expectedPoints: 2700 }, "not_charged", -100],
    ["正好一条", { samplePoints: 10000, nowPoints: 7300, otherActivity: false, expectedPoints: 2700 }, "charged", 2700],
    ["容差内 +2%", { samplePoints: 10000, nowPoints: 7246, otherActivity: false, expectedPoints: 2700 }, "charged", 2754],
    ["容差内 -2%", { samplePoints: 10000, nowPoints: 7354, otherActivity: false, expectedPoints: 2700 }, "charged", 2646],
    ["超出容差", { samplePoints: 10000, nowPoints: 7200, otherActivity: false, expectedPoints: 2700 }, "inconclusive", 2800],
    ["两条的量", { samplePoints: 10000, nowPoints: 4600, otherActivity: false, expectedPoints: 2700 }, "inconclusive", 5400],
    ["不知道该扣多少", { samplePoints: 10000, nowPoints: 7300, otherActivity: false, expectedPoints: null }, "inconclusive", 2700],
  ];
  for (const [label, input, verdict, delta] of cases) {
    assert.deepEqual(balanceVerdict(input), { verdict, delta }, label);
  }
  assert.equal(chargedAgainLabel("charged"), "true");
  assert.equal(chargedAgainLabel("not_charged"), "false");
  assert.equal(chargedAgainLabel("inconclusive"), "unknown");
});

test("开关 × 判定 → 动作（表驱动）", () => {
  const cases: Array<[SubmitAckReconcileMode, BalanceVerdict, boolean, string]> = [
    ["off", "not_charged", true, "observe"],
    ["off", "charged", true, "observe"],
    ["off", "inconclusive", true, "observe"],
    ["balance", "not_charged", true, "reject"],
    ["balance", "charged", true, "observe"],
    ["balance", "inconclusive", true, "observe"],
    ["on", "not_charged", true, "reject"],
    ["on", "charged", true, "resubmit"],
    ["on", "inconclusive", true, "resubmit"],
    /// 没记下当时的套餐：拼不出逐字节相同的请求体，不重投
    ["on", "inconclusive", false, "observe"],
    ["on", "not_charged", false, "reject"],
  ];
  for (const [mode, verdict, hasPlan, action] of cases) {
    assert.equal(ackReconcileAction(mode, verdict, hasPlan), action, `${mode}/${verdict}/${hasPlan}`);
  }
});

test("同键重投失败怎么落：只有对这份请求体本身的明确拒绝（400 / 404）才算确认未建单", () => {
  const providerError = (status: number | undefined, options: Partial<ConstructorParameters<typeof ProviderSubmissionError>[1]> = {}) =>
    new ProviderSubmissionError("x", {
      providerId: "shuyu",
      stage: "provider_response",
      httpStatus: status,
      providerConfirmedNoJob: true,
      ...options,
    });
  assert.equal(classifyResubmitFailure(providerError(400)), "rejected");
  assert.equal(classifyResubmitFailure(providerError(404)), "rejected");
  for (const status of [401, 402, 403, 429]) {
    assert.equal(classifyResubmitFailure(providerError(status)), "still_unknown", `门槛类 ${status}`);
  }
  assert.equal(classifyResubmitFailure(providerError(503, { retryable: true, code: "reference_validation_unavailable" })), "still_unknown");
  assert.equal(classifyResubmitFailure(providerError(502, { retryable: true })), "still_unknown", "繁忙退点");
  assert.equal(classifyResubmitFailure(providerError(409, { providerConfirmedNoJob: false })), "still_unknown");
  assert.equal(classifyResubmitFailure(providerError(500, { providerConfirmedNoJob: false })), "still_unknown");
  assert.equal(classifyResubmitFailure(new ProviderSubmissionError("timeout", { providerId: "shuyu", stage: "transport" })), "still_unknown");
  assert.equal(classifyResubmitFailure(new ProviderSubmissionError("no plan", { providerId: "shuyu", stage: "preflight" })), "still_unknown", "预检：这次根本没发出去");
  assert.equal(classifyResubmitFailure(new Error("boom")), "still_unknown");
});

// ---------------------------------------------------------------------------
// 编排（注入依赖）
// ---------------------------------------------------------------------------

interface Harness {
  deps: AckReconcileDeps;
  mode: SubmitAckReconcileMode;
  job: AckReconcileJobRow;
  context: AckReconcileContext;
  samples: BalanceSampleRow[] | null;
  balances: Array<number | null>;
  activity: boolean;
  claimed: number;
  claimAllowed: boolean;
  resubmitResult: SameKeyResubmitResult;
  calls: { claim: number; resubmit: number; reject: number; alert: number; readBalance: number };
  clock: { now: Date };
  insertOverride?: () => SampleInsertResult;
}

function harness(overrides: Partial<Pick<Harness, "mode" | "samples" | "balances" | "activity">> & { job?: Partial<AckReconcileJobRow> } = {}): Harness {
  const h = {} as Harness;
  h.mode = overrides.mode ?? "off";
  h.job = eligibleJob(overrides.job);
  h.context = { ...OK_CONTEXT };
  h.samples = overrides.samples === undefined
    ? [{ provider: "shuyu", points: 10_000, takenAt: minutesAgo(6), reason: "pre_submit", videoJobId: "job_1" }]
    : overrides.samples;
  h.balances = overrides.balances ?? [10_000];
  h.activity = overrides.activity ?? false;
  h.claimed = 0;
  h.claimAllowed = true;
  h.resubmitResult = { outcome: "adopted" };
  h.calls = { claim: 0, resubmit: 0, reject: 0, alert: 0, readBalance: 0 };
  h.clock = { now: NOW };
  h.deps = {
    mode: () => h.mode,
    now: () => h.clock.now,
    async listCandidates() {
      return [{ job: { ...h.job }, context: { ...h.context } }];
    },
    async readSamples(ids) {
      return h.samples === null ? null : h.samples.filter((sample) => ids.includes(sample.videoJobId ?? ""));
    },
    async readBalance() {
      h.calls.readBalance += 1;
      return h.balances.length > 1 ? (h.balances.shift() ?? null) : (h.balances[0] ?? null);
    },
    async otherActivity() {
      return h.activity;
    },
    async expectedPoints(job) {
      return job.providerUnitPoints;
    },
    async insertSample(row) {
      if (h.insertOverride) return h.insertOverride();
      if (h.samples === null) return "table_missing";
      if (h.samples.some((sample) => sample.videoJobId === row.videoJobId && sample.reason === row.reason)) return "duplicate";
      h.samples.push({ ...row });
      return "stored";
    },
    async claim(job) {
      h.calls.claim += 1;
      /// 与 updateMany 的条件认领同义：第 1 次 → 第 2 次，只有一方成功
      if (!h.claimAllowed || h.job.submitAttempts !== 1 || job.id !== h.job.id) return false;
      h.job = { ...h.job, submitAttempts: 2, status: "RUNNING", submissionState: "SUBMITTING" } as AckReconcileJobRow;
      h.claimed += 1;
      return true;
    },
    async resubmit() {
      h.calls.resubmit += 1;
      return h.resubmitResult;
    },
    async reject() {
      h.calls.reject += 1;
      h.job = { ...h.job, submissionState: "REJECTED" } as AckReconcileJobRow;
      return true;
    },
    async alertCharged() {
      h.calls.alert += 1;
    },
  };
  return h;
}

async function captureLogs<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [];
  const original = { log: console.log, warn: console.warn };
  console.log = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  console.warn = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    return { value: await fn(), lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
  }
}

test("off：只判定、只记一行日志与一条 reconcile 采样，任务一概不动；下一轮不再判、不刷日志", async () => {
  const h = harness({ mode: "off", balances: [7_300] });
  const first = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.deepEqual(first.lines, ["[ack-reconcile] job job_1: verdict=charged delta=2700 expected=2700"]);
  assert.equal(first.value.verdicts, 1);
  assert.deepEqual(h.calls, { claim: 0, resubmit: 0, reject: 0, alert: 0, readBalance: 1 });
  const stored = h.samples?.find((sample) => sample.reason === "reconcile");
  assert.equal(stored?.verdict, "charged");
  assert.equal(stored?.points, 7_300);
  assert.equal(stored?.deltaPoints, 2_700);

  const second = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.deepEqual(second.lines, []);
  assert.equal(h.calls.readBalance, 1, "判过的不再查余额");
  assert.equal(h.job.submitAttempts, 1, "off 不碰提交次数：之后切到 on，那一次重投机会还在");
});

test("off 判过之后切到 on：用存下的判定直接同键重投一次（机会没被 off 那一轮用掉）", async () => {
  const h = harness({ mode: "off", balances: [10_000, 10_000] });
  h.activity = true;
  await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(h.samples?.find((sample) => sample.reason === "reconcile")?.verdict, "inconclusive");
  h.mode = "on";
  h.activity = false;
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(h.calls.claim, 1);
  assert.equal(h.calls.resubmit, 1);
  assert.ok(lines.includes("[ack-reconcile] job job_1: adopted"));
  assert.ok(lines.some((line) => line.startsWith("[ack-reconcile] job job_1: resubmit charged_again=false")));
});

test("balance：判定没扣点 → 改判确认未建单，不调供应商", async () => {
  const h = harness({ mode: "balance", balances: [10_000] });
  const { value, lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(value.rejected, 1);
  assert.equal(h.calls.reject, 1);
  assert.equal(h.calls.claim, 0);
  assert.equal(h.calls.resubmit, 0);
  assert.deepEqual(lines, [
    "[ack-reconcile] job job_1: verdict=not_charged delta=0 expected=2700",
    "[ack-reconcile] job job_1: rejected (balance shows no charge)",
  ]);
});

test("balance：判定扣了点 → 保持确认未知，告警写明余额显示已扣点；inconclusive 什么都不做", async () => {
  const charged = harness({ mode: "balance", balances: [7_300] });
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, charged.deps));
  assert.equal(charged.calls.alert, 1);
  assert.equal(charged.calls.reject + charged.calls.claim + charged.calls.resubmit, 0);
  assert.ok(lines.some((line) => /balance shows this submission was charged/.test(line)));

  const unsure = harness({ mode: "balance", balances: [7_000] });
  await captureLogs(() => reconcileAckUnknownSubmissions({}, unsure.deps));
  assert.equal(unsure.calls.alert + unsure.calls.reject + unsure.calls.claim + unsure.calls.resubmit, 0);
});

test("on：charged / inconclusive → 认领后同键重投；受理后再采一次余额，记 charged_again", async () => {
  for (const [after, label] of [[7_300, "false"], [4_600, "true"], [7_000, "unknown"]] as const) {
    const h = harness({ mode: "on", balances: [7_300, after] });
    const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
    assert.equal(h.calls.claim, 1);
    assert.equal(h.calls.resubmit, 1);
    assert.ok(lines.includes("[ack-reconcile] job job_1: verdict=charged delta=2700 expected=2700"));
    assert.ok(lines.includes("[ack-reconcile] job job_1: adopted"));
    assert.ok(
      lines.some((line) => line.startsWith(`[ack-reconcile] job job_1: resubmit charged_again=${label} `)),
      `${after} → ${label}: ${lines.join(" | ")}`,
    );
    const post = h.samples?.find((sample) => sample.reason === "post_resubmit");
    assert.equal(post?.points, after);
    assert.equal(post?.verdict, label);
  }
});

test("on：判定没扣点也是改判，不重投", async () => {
  const h = harness({ mode: "on", balances: [10_000] });
  await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(h.calls.reject, 1);
  assert.equal(h.calls.claim, 0);
});

test("on：重投的三种结局各记一行；永远不会第二次重投", async () => {
  for (const [result, line] of [
    [{ outcome: "rejected", stage: "provider_response" }, "rejected"],
    [{ outcome: "still_unknown", stage: "transport" }, "still unknown"],
  ] as const) {
    const h = harness({ mode: "on", balances: [7_000] });
    h.resubmitResult = result;
    const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
    assert.ok(lines.includes(`[ack-reconcile] job job_1: ${line}`), lines.join(" | "));
    assert.equal(h.calls.readBalance, 1, "没受理就不采 post_resubmit");
    /// 下一轮：已经是第 2 次，认领失败
    await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
    assert.equal(h.calls.resubmit, 1);
  }
});

test("认领被别的一轮抢先：不重投", async () => {
  const h = harness({ mode: "on", balances: [7_000] });
  h.claimAllowed = false;
  await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(h.calls.claim, 1);
  assert.equal(h.calls.resubmit, 0);
});

test("判定写入撞上另一轮（唯一键）：这一条交给那一轮，不动手", async () => {
  const h = harness({ mode: "on", balances: [10_000] });
  h.insertOverride = () => "duplicate";
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.deepEqual(lines, []);
  assert.equal(h.calls.reject + h.calls.claim, 0);
});

test("on：没记下当时的套餐就不重投（拼不出同一份请求体）", async () => {
  const h = harness({ mode: "on", balances: [7_000], job: { providerPlanId: null } });
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.equal(h.calls.claim, 0);
  assert.ok(lines.some((line) => /no recorded plan/.test(line)));
});

test("表还没建：off / balance 什么都不做（不查余额、不刷日志）；on 按 inconclusive 同键重投", async () => {
  for (const mode of ["off", "balance"] as const) {
    const h = harness({ mode, samples: null });
    const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
    assert.deepEqual(lines, []);
    assert.equal(h.calls.readBalance + h.calls.claim + h.calls.reject, 0);
  }
  const on = harness({ mode: "on", samples: null });
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, on.deps));
  assert.ok(lines.includes("[ack-reconcile] job job_1: verdict=inconclusive delta=null expected=null"));
  assert.equal(on.calls.resubmit, 1);
});

test("余额拿不到：off 记 inconclusive 但不落采样（下一轮再判）", async () => {
  const h = harness({ mode: "off", balances: [null] });
  const { lines } = await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
  assert.deepEqual(lines, ["[ack-reconcile] job job_1: verdict=inconclusive delta=null expected=2700"]);
  assert.equal(h.samples?.some((sample) => sample.reason === "reconcile"), false);
});

test("本轮剩余时间不够一次同键重投：不认领，留到下一轮", async () => {
  const h = harness({ mode: "on", balances: [7_000] });
  const result = await captureLogs(() =>
    reconcileAckUnknownSubmissions({ deadlineMs: NOW.getTime() + ACK_RESUBMIT_BUDGET_MS - 1 }, h.deps),
  );
  assert.equal(result.value.stoppedBecause, "deadline");
  assert.equal(h.calls.claim, 0);
  assert.equal(h.samples?.find((sample) => sample.reason === "reconcile")?.verdict, "inconclusive", "判定已存下");
});

test("不合格的候选（被取消 / 太新 / 太旧）一律跳过", async () => {
  const cancelled = harness({ mode: "on", balances: [10_000] });
  cancelled.context.orderCancelled = true;
  await captureLogs(() => reconcileAckUnknownSubmissions({}, cancelled.deps));
  assert.equal(cancelled.calls.readBalance + cancelled.calls.reject + cancelled.calls.claim, 0);
  for (const finishedAt of [minutesAgo(1), minutesAgo(45)]) {
    const h = harness({ mode: "on", balances: [10_000], job: { finishedAt } });
    await captureLogs(() => reconcileAckUnknownSubmissions({}, h.deps));
    assert.equal(h.calls.readBalance, 0);
  }
});

test("提交前采样：拿不到余额、表没建、写库出错都只是空操作，永不抛", async () => {
  const rows: BalanceSampleRow[] = [];
  const now = () => NOW;
  assert.equal(await samplePreSubmitBalance("job_1", { readBalance: async () => 12_345, insert: async (row) => void rows.push(row), now }), true);
  assert.deepEqual(rows, [{ provider: "shuyu", points: 12_345, takenAt: NOW, reason: "pre_submit", videoJobId: "job_1" }]);
  assert.equal(await samplePreSubmitBalance("job_2", { readBalance: async () => null, insert: async () => assert.fail("不写"), now }), false);
  const missing = new Prisma.PrismaClientKnownRequestError("missing", { code: "P2021", clientVersion: "test" });
  assert.equal(await samplePreSubmitBalance("job_3", { readBalance: async () => 1, insert: async () => { throw missing; }, now }), false);
  const { value } = await captureLogs(() =>
    samplePreSubmitBalance("job_4", { readBalance: async () => { throw new Error("network"); }, insert: async () => undefined, now }),
  );
  assert.equal(value, false);
});

// ---------------------------------------------------------------------------
// C. 机器任务：查询视图、完成回调
// ---------------------------------------------------------------------------

test("C：自动化记录停在 FAILED / SUBMISSION_ACK_UNKNOWN，但任务被认回来在跑 → 查询是 running；出了成片 → deliverable", () => {
  const base = {
    taskId: "ctask_1",
    viewerUserId: "user_1",
    storyboard: { status: "APPROVED" },
    brief: {
      id: "brief_1",
      ownerUserId: "user_1",
      status: "RENDERING",
      brandedVideoUrl: null,
      brandedAt: null,
      takedownAt: null,
    },
    finalVideo: { status: "PENDING", stitchedVideoUrl: null },
    automation: {
      state: "FAILED",
      failureCode: "SUBMISSION_ACK_UNKNOWN",
      failureMessage: "提交视频生成的结果一直没能确认。",
      failureRetryable: false,
      failureAction: "contact_support",
    },
  };
  const unknown = projectMachineVideoTask({
    ...base,
    brief: { ...base.brief, status: "RENDER_FAILED" },
    jobs: [{ status: "FAILED", submissionState: "ACK_UNKNOWN", submissionErrorClass: ACK_RECONCILE_ERROR_CLASS, finalVideoId: "fv_1" }],
  });
  assert.equal(unknown.status, "failed");
  assert.equal(unknown.failure?.code, "SUBMISSION_ACK_UNKNOWN");

  const adopted = projectMachineVideoTask({
    ...base,
    jobs: [{ status: "RUNNING", submissionState: "ACCEPTED", finalVideoId: "fv_1" }],
  });
  assert.equal(adopted.status, "running");
  assert.equal(adopted.failure, null);

  const delivered = projectMachineVideoTask({
    ...base,
    finalVideo: { status: "READY", stitchedVideoUrl: "https://blob.example/final.mp4" },
    jobs: [{ status: "SUCCEEDED", submissionState: "ACCEPTED", finalVideoId: "fv_1", outputVideoUrl: "https://x/raw.mp4" }],
  });
  assert.equal(delivered.status, "deliverable");
  assert.equal(delivered.deliverableUrl, "https://blob.example/final.mp4");

  /// 余额改判成确认未建单：可重试的失败，不再是「请联系支持核对」
  const rejected = projectMachineVideoTask({
    ...base,
    brief: { ...base.brief, status: "RENDER_FAILED" },
    jobs: [{
      status: "FAILED",
      submissionState: "REJECTED",
      submissionErrorClass: "definitely_not_created:balance_verdict",
      errorMessage: "[provider:rejected] 余额核对：这次超时的提交没有扣点，供应商没有建单",
      userSafeError: "提交视频生成请求时超时，请点击「重试」。",
      finalVideoId: "fv_1",
    }],
  });
  assert.equal(rejected.status, "failed");
  assert.notEqual(rejected.failure?.code, "SUBMISSION_ACK_UNKNOWN");
});

function callbackHarness(view: MachineVideoTaskView, mayChange: boolean | undefined) {
  const row: MachineAutomationRecord = {
    id: "auto_1",
    taskId: "ctask_1",
    userId: "user_1",
    state: "FAILED",
    styleTemplateId: null,
    attempts: 0,
    nextAttemptAt: null,
    leaseUntil: null,
    weeklyWindowKey: null,
    weeklySlotReleased: false,
    callbackState: null,
    callbackAttempts: 0,
    callbackNextAt: null,
    callbackLastStatus: null,
    createdAt: new Date(NOW.getTime() - 10 * 60_000),
  };
  const delivered: string[] = [];
  const asked: string[] = [];
  const unused = async () => {
    throw new Error("not used");
  };
  const deps: MachineAutomationDeps = {
    now: () => NOW,
    async listDue() {
      return row.callbackState === null || row.callbackState === "PENDING" ? [{ ...row }] : [];
    },
    async claim() {
      return true;
    },
    async update(_id, _state, data) {
      Object.assign(row, data);
      return true;
    },
    readState: async () => row.state,
    readTask: unused,
    checkUser: unused,
    createStoryboard: unused,
    attachStoryboard: unused,
    readStoryboardStatus: unused,
    redrawOpeningFrame: unused,
    cancelStoryboard: unused,
    dispatch: unused,
    releaseWeeklySlot: async () => undefined,
    readView: async () => view,
    callbackConfig: () => ({ url: "https://bot.example/hook", secret: "callback-secret-123456" }),
    async deliverCallback({ payload }) {
      delivered.push(payload.status);
      return { delivered: true, httpStatus: 204 };
    },
    ...(mayChange === undefined
      ? {}
      : {
          async ackReconcileMayChange(briefId: string) {
            asked.push(briefId);
            return mayChange;
          },
        }),
  };
  return { row, deps, delivered, asked };
}

const ACK_UNKNOWN_VIEW = projectMachineVideoTask({
  taskId: "ctask_1",
  viewerUserId: "user_1",
  storyboard: { status: "APPROVED" },
  brief: { id: "brief_1", ownerUserId: "user_1", status: "RENDER_FAILED", brandedVideoUrl: null, brandedAt: null, takedownAt: null },
  finalVideo: { status: "PENDING" },
  jobs: [{ status: "FAILED", submissionState: "ACK_UNKNOWN", submissionErrorClass: ACK_RECONCILE_ERROR_CLASS }],
  automation: { state: "FAILED", failureCode: "SUBMISSION_ACK_UNKNOWN" },
});

test("C：开关打开、对账还可能改结果 → 先不发 failed 回调，一分钟后再看", async () => {
  const h = callbackHarness(ACK_UNKNOWN_VIEW, true);
  const { lines } = await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + 280_000 }, h.deps));
  assert.deepEqual(h.delivered, []);
  assert.deepEqual(h.asked, ["brief_1"]);
  assert.equal(h.row.callbackState, null);
  assert.equal(h.row.callbackNextAt?.getTime(), NOW.getTime() + 60_000);
  assert.ok(lines.some((line) => /callback deferred/.test(line)));
});

test("C：对账不会再改（窗口过了 / 开关 off）→ 照常发 failed 回调；没接对账的部署与以前一样", async () => {
  for (const mayChange of [false, undefined]) {
    const h = callbackHarness(ACK_UNKNOWN_VIEW, mayChange);
    await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + 280_000 }, h.deps));
    assert.deepEqual(h.delivered, ["failed"]);
    assert.equal(h.row.callbackState, "DELIVERED");
  }
});

test("C：已经报过 failed 之后变成可交付，不追发（首个终态规则）", async () => {
  const h = callbackHarness(ACK_UNKNOWN_VIEW, false);
  await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + 280_000 }, h.deps));
  assert.deepEqual(h.delivered, ["failed"]);
  await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + 280_000 }, h.deps));
  assert.deepEqual(h.delivered, ["failed"]);
});

test("C：别的失败原因不等对账，也不去问", async () => {
  const view = projectMachineVideoTask({
    taskId: "ctask_1",
    viewerUserId: "user_1",
    storyboard: { status: "APPROVED" },
    brief: { id: "brief_1", ownerUserId: "user_1", status: "RENDER_FAILED", brandedVideoUrl: null, brandedAt: null, takedownAt: null },
    finalVideo: { status: "PENDING" },
    jobs: [{ status: "FAILED", submissionState: "REJECTED", errorMessage: "[provider:rejected] bad", userSafeError: "提交失败" }],
  });
  const h = callbackHarness(view, true);
  await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + 280_000 }, h.deps));
  assert.deepEqual(h.asked, []);
  assert.deepEqual(h.delivered, ["failed"]);
});

test("C：「还可能变」的判断——off 永远 false；balance 下判过 charged 的不再等；没判过 / 判了 not_charged 的要等", async () => {
  const job = eligibleJob({ finishedAt: minutesAgo(1) });
  const deps = (mode: SubmitAckReconcileMode, samples: BalanceSampleRow[] | null) => ({
    mode: () => mode,
    listJobs: async () => [job],
    readSamples: async () => samples,
  });
  const verdictRow = (verdict: string): BalanceSampleRow => ({
    provider: "shuyu", points: 1, takenAt: NOW, reason: "reconcile", videoJobId: job.id, verdict,
  });
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("off", [])), false);
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("balance", [])), true);
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("balance", null)), true);
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("balance", [verdictRow("charged")])), false);
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("balance", [verdictRow("not_charged")])), true);
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, deps("on", [verdictRow("charged")])), true);
  const old = { ...deps("on", []), listJobs: async () => [eligibleJob({ finishedAt: minutesAgo(31) })] };
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, old), false);
  const attempted = { ...deps("on", []), listJobs: async () => [eligibleJob({ submitAttempts: 2 })] };
  assert.equal(await ackReconcileMayChangeBrief("brief_1", NOW, attempted), false);
});

test("A：驱动器剩余时间不够「提交确认上限 + 一分钟」就不开始派发", async () => {
  const dispatched: string[] = [];
  const row: MachineAutomationRecord = {
    id: "auto_1", taskId: "ctask_1", userId: "user_1", state: "DISPATCHING", styleTemplateId: null, attempts: 0,
    nextAttemptAt: null, leaseUntil: null, weeklyWindowKey: null, weeklySlotReleased: false, callbackState: null,
    callbackAttempts: 0, callbackNextAt: null, callbackLastStatus: null, createdAt: NOW,
  };
  const actor: Session = { user: { id: "user_1", email: "o@example.com", role: "CUSTOMER", userType: "BUSINESS" }, expires: NOW.toISOString() } as Session;
  const deps = {
    now: () => NOW,
    listDue: async () => [{ ...row }],
    claim: async () => true,
    update: async () => true,
    readState: async () => row.state,
    readTask: async () => ({ id: "ctask_1", userId: "user_1", idempotencyKey: "k", prompt: "p", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["a"], storyboardRunId: "run_1" }),
    checkUser: async () => ({ ok: true as const, actor }),
    dispatch: async () => {
      dispatched.push("x");
      return { status: 200, body: { ok: true } };
    },
    callbackConfig: () => null,
  } as unknown as MachineAutomationDeps;
  await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + DISPATCH_MIN_REMAINING_MS - 1 }, deps));
  assert.deepEqual(dispatched, [], "149.999 秒不够");
  await captureLogs(() => advanceMachineVideoAutomations({ deadlineMs: NOW.getTime() + DISPATCH_MIN_REMAINING_MS }, deps));
  assert.equal(dispatched.length, 1);
});
