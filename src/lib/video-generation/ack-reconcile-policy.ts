import type { ProviderSubmissionError } from "./providers/submission-error";

/**
 * 提交确认未知（SUBMISSION_ACK_UNKNOWN）的对账规则——纯函数，服务端和测试共用（2026-11-30）。
 *
 * 起因：第一条真机机器开拍任务提交 Shuyu 时在 45 秒超时，落成 FAILED + ACK_UNKNOWN，之后谁都不敢动它。
 * Shuyu 没有「按幂等键查任务」的接口，也没有逐任务扣费明细，只有账户余额。所以对一条刚超时的提交，能做的只有：
 *   1. 余额差判定（D）：提交前记过余额，过几分钟再看一次，期间没有别的扣点活动时，差额等于这条的点数 = 扣了，
 *      差额 ≤ 0 = 没扣。判定只读，开关关着也照算、照记日志——这是「供应商认不认幂等键」唯一的真机证据来源。
 *   2. 同键重投（B）：用同一个 Idempotency-Key、逐字节相同的请求体再提交一次。供应商的拒单文案里写着
 *      「Retry with the same Idempotency-Key; no generation points were charged」，说明它认这个键；
 *      但对一个超时的请求它会不会回放原任务，还没有真机证据。做错的代价 = 多扣一条视频的点数。
 *
 * 开关 SUBMIT_ACK_RECONCILE：
 *   - 缺省 / 其他值 = off：只判定、只记日志与采样，任务状态一概不动（与以前完全一样）。
 *   - `balance`：只在判定为 not_charged 时把任务改成「确认未建单」（FAILED + REJECTED，商家可以照常重试），
 *     不向供应商提交任何东西；charged / inconclusive 保持确认未知。
 *   - `on`：not_charged 同上；charged / inconclusive 用同一个键重投一次（一辈子只有一次，靠条件认领保证）。
 */

export type SubmitAckReconcileMode = "off" | "balance" | "on";

export const SUBMIT_ACK_RECONCILE_ENV = "SUBMIT_ACK_RECONCILE";

export function submitAckReconcileMode(
  env: Record<string, string | undefined> = process.env,
): SubmitAckReconcileMode {
  const raw = env[SUBMIT_ACK_RECONCILE_ENV]?.trim().toLowerCase();
  if (raw === "on") return "on";
  if (raw === "balance") return "balance";
  return "off";
}

/** 开关打开（balance / on）时，确认未知的结果在窗口内还可能变：机器任务的完成回调先别发 failed */
export function ackReconcileCanChangeOutcome(mode: SubmitAckReconcileMode): boolean {
  return mode !== "off";
}

/// 只对失败后 30 分钟内的任务对账：再晚，商家多半已经找人或重做了
export const ACK_RECONCILE_WINDOW_MS = 30 * 60_000;
/// 失败满 3 分钟才判：给供应商把那次被我们掐断的请求处理完、把点扣下去（或退回）的时间
export const ACK_RECONCILE_MIN_AGE_MS = 3 * 60_000;
/// 每轮最多处理几条（每条要查一次余额，on 模式还可能等一次 90 秒的提交）
export const ACK_RECONCILE_PER_TICK = 2;
/// 只认传输层超时 / 断连这一类；409、5xx、响应解析失败、本地落库失败都不碰
export const ACK_RECONCILE_ERROR_CLASS = "acknowledgement_unknown:transport";
/// 只对现役的 Shuyu 线路（buddy）；已下线的 runway / byteplus 线路永远不碰
export const ACK_RECONCILE_ROUTE = "buddy";
export const ACK_RECONCILE_ADAPTER = "shuyu";
/// 余额差与预期点数的容差
export const BALANCE_VERDICT_TOLERANCE = 0.02;
/// 「期间有没有别的扣点活动」往采样时刻之前多看 2 分钟：别的提交可能在我们采样时正在路上，点数晚到
export const OTHER_ACTIVITY_SLACK_MS = 2 * 60_000;

export const BALANCE_SAMPLE_REASON = {
  preSubmit: "pre_submit",
  reconcile: "reconcile",
  postResubmit: "post_resubmit",
} as const;

/** 判定候选需要的任务字段（与 VideoJob 列同名） */
export interface AckReconcileJobShape {
  id: string;
  status: string;
  submissionState: string;
  submissionErrorClass: string | null;
  submitAttempts: number;
  externalJobId: string | null;
  providerRequestKey: string | null;
  videoRouteSnapshot: string | null;
  videoProviderAdapterSnapshot: string | null;
  videoBriefId: string | null;
  batchJobId: string | null;
  finalVideoId: string | null;
  segmentIndex: number | null;
  replacesJobId: string | null;
  supersededAt: Date | null;
  finishedAt: Date | null;
}

/** 任务所在那一单的现状：撤回 / 取消 / 账号停用的一律不碰 */
export interface AckReconcileContext {
  briefTakenDown: boolean;
  orderCancelled: boolean;
  customerCancelled: boolean;
  ownerDisabled: boolean;
}

/**
 * 不能对账的原因；null = 可以。`ignoreMinAge` 只给「回调要不要先等等」用：失败还不到 3 分钟的也算「还可能变」。
 */
export function ackReconcileIneligibility(
  job: AckReconcileJobShape,
  context: AckReconcileContext | null,
  now: Date,
  options: { ignoreMinAge?: boolean } = {},
): string | null {
  if (job.status !== "FAILED") return "status";
  if (job.submissionState !== "ACK_UNKNOWN") return "submission_state";
  if (job.submissionErrorClass !== ACK_RECONCILE_ERROR_CLASS) return "error_class";
  if (job.submitAttempts !== 1) return "attempts";
  if (job.externalJobId) return "has_external_id";
  if (!job.providerRequestKey) return "no_request_key";
  if (job.videoRouteSnapshot !== ACK_RECONCILE_ROUTE || job.videoProviderAdapterSnapshot !== ACK_RECONCILE_ADAPTER) {
    return "route";
  }
  if (!job.videoBriefId || job.batchJobId) return "not_single_video";
  /// 只认首派的当前段（submitSegmentJob 建的行）：重做候选行 / 被替换的旧行的请求体不是按首派拼的
  if (!job.finalVideoId || job.segmentIndex == null || job.replacesJobId || job.supersededAt) return "not_current_segment";
  if (!job.finishedAt) return "no_finished_at";
  const age = now.getTime() - job.finishedAt.getTime();
  if (age > ACK_RECONCILE_WINDOW_MS) return "too_old";
  if (!options.ignoreMinAge && age < ACK_RECONCILE_MIN_AGE_MS) return "too_recent";
  if (context) {
    if (context.briefTakenDown) return "taken_down";
    if (context.orderCancelled || context.customerCancelled) return "cancelled";
    if (context.ownerDisabled) return "owner_disabled";
  }
  return null;
}

export type BalanceVerdict = "not_charged" | "charged" | "inconclusive";

/**
 * 余额差判定。delta = 采样时余额 − 现在余额（扣点为正）。
 * 没有提交前采样、现在的余额拿不到、期间有别的扣点 / 退点活动、或不知道这条该扣多少点：一律 inconclusive。
 */
export function balanceVerdict(input: {
  samplePoints: number | null;
  nowPoints: number | null;
  otherActivity: boolean;
  expectedPoints: number | null;
}): { verdict: BalanceVerdict; delta: number | null } {
  const delta =
    input.samplePoints == null || input.nowPoints == null ? null : input.samplePoints - input.nowPoints;
  if (delta == null || input.otherActivity) return { verdict: "inconclusive", delta };
  if (delta <= 0) return { verdict: "not_charged", delta };
  const expected = input.expectedPoints;
  if (expected == null || !Number.isFinite(expected) || expected <= 0) return { verdict: "inconclusive", delta };
  if (Math.abs(delta - expected) <= expected * BALANCE_VERDICT_TOLERANCE) return { verdict: "charged", delta };
  return { verdict: "inconclusive", delta };
}

export function isBalanceVerdict(value: unknown): value is BalanceVerdict {
  return value === "not_charged" || value === "charged" || value === "inconclusive";
}

/** 同键重投受理后，余额又少了一条的点数 = 供应商没认这个键、又扣了一次 */
export function chargedAgainLabel(verdict: BalanceVerdict): "true" | "false" | "unknown" {
  if (verdict === "charged") return "true";
  if (verdict === "not_charged") return "false";
  return "unknown";
}

export type AckReconcileAction =
  /// 只判定、不动任务
  | "observe"
  /// 余额证明没扣点：改成确认未建单（FAILED + REJECTED）
  | "reject"
  /// 同键重投一次
  | "resubmit";

/**
 * 按开关与判定决定做什么。`hasRecordedPlan`：失败行记下了当时发出去的套餐——没有就拼不出逐字节相同的请求体，不重投。
 */
export function ackReconcileAction(
  mode: SubmitAckReconcileMode,
  verdict: BalanceVerdict,
  hasRecordedPlan: boolean,
): AckReconcileAction {
  if (mode === "off") return "observe";
  if (verdict === "not_charged") return "reject";
  if (mode === "on" && hasRecordedPlan) return "resubmit";
  return "observe";
}

/** 账户门槛类的拒绝（鉴权 / 余额 / 限流）说明不了原来那次提交建没建单 */
const GATE_STATUSES: ReadonlySet<number> = new Set([401, 402, 403, 429]);
/** 请求本身被判不合法（同一份请求体）：原来那次也不可能建单 */
const REQUEST_REJECTED_STATUSES: ReadonlySet<number> = new Set([400, 404]);

/**
 * 同键重投失败后怎么落：只有供应商对这份请求体本身明确拒绝（400 / 404、不可重试）才算「确认未建单」。
 * 预检失败（这次根本没发出去）、账户门槛类拒绝、可重试的拒绝（繁忙 / 同键重投类）、超时、409、5xx，
 * 都说明不了原来那次提交建没建单——仍是确认未知，永远不再重投。
 */
export function classifyResubmitFailure(error: unknown): "rejected" | "still_unknown" {
  const failure = error as Partial<ProviderSubmissionError> | null;
  if (!failure || typeof failure !== "object" || failure.name !== "ProviderSubmissionError") return "still_unknown";
  if (failure.disposition !== "definitely_not_created") return "still_unknown";
  if (failure.stage !== "provider_response") return "still_unknown";
  if (failure.retryable) return "still_unknown";
  const status = failure.httpStatus;
  if (status == null || GATE_STATUSES.has(status) || !REQUEST_REJECTED_STATUSES.has(status)) return "still_unknown";
  return "rejected";
}
