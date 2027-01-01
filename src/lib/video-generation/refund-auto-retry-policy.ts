/**
 * 供应商受理了又判失败的片子该怎么办——纯规则，不碰库、不调供应商，服务端和测试共用（2026-12-31）。
 *
 * 起因：11-18 那天 20 次提交里有 8 次是「受理后判失败、点数退回」，原样再交一次多半就成。
 * 以前只能等商家自己回来点重试；没开着页面的人根本不知道。
 *
 * 两条规则：
 *   1. 供应商明确报了 refunded：点数已经退回，再提交一次不会付两遍钱 → 自动重投，一条片一辈子一次。
 *   2. 供应商只报了 failed / refund_pending / refund_error：片子已经没戏了，但点数没确认退回，
 *      这时再提交就可能付两遍 → 不自动重投；等确认，等不到就如实判失败、把额度还给商家。
 *
 * 开关 AUTO_RETRY_REFUNDED_FAILURE，缺省关（会花供应商点数的行为由负责人验证过一次再打开）。
 * 排期和提交前各读一次：关掉并重新部署后，已经排上的那些也不再提交。
 */

export const AUTO_RETRY_REFUNDED_FAILURE_ENV = "AUTO_RETRY_REFUNDED_FAILURE";

export function autoRetryRefundedFailureEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[AUTO_RETRY_REFUNDED_FAILURE_ENV]?.trim().toLowerCase() === "on";
}

/// 供应商唯一能证明「点数已退回」的状态
export const REFUNDED_STATUS = "refunded";
/// 供应商已经报了失败、但退点还没确认。适配器把它们归成「还在处理」，商家那边要照实说
const UNCONFIRMED_FAILURE_STATUSES = ["failed", "refund_pending", "refund_error"];
/// 供应商一侧判过失败的全部状态（熔断器数历次提交用）
export const SUPPLIER_FAILED_STATUSES = [REFUNDED_STATUS, ...UNCONFIRMED_FAILURE_STATUSES];

export function isUnconfirmedSupplierFailure(rawStatus: string | null | undefined): boolean {
  return UNCONFIRMED_FAILURE_STATUSES.includes((rawStatus ?? "").trim().toLowerCase());
}

/// 等退点确认最多等这么久；再等下去商家只是在看一条不会来的进度条
export const FAILURE_CONFIRMATION_WAIT_MS = 15 * 60_000;

/// VideoJob.submissionErrorClass 上的标记（没有专门的列）：
/// 供应商报了失败、第一次看到的时刻（在跑的行）；落成失败后只留前半截
const UNCONFIRMED_FAILURE_CLASS = "provider_failure_unconfirmed";
export const unconfirmedFailureClass = (seenAt: Date) => `${UNCONFIRMED_FAILURE_CLASS}@${seenAt.toISOString()}`;
export const UNCONFIRMED_FAILURE_FINAL_CLASS = UNCONFIRMED_FAILURE_CLASS;

export function isUnconfirmedFailureClass(errorClass: string | null | undefined): boolean {
  return (errorClass ?? "").startsWith(UNCONFIRMED_FAILURE_CLASS);
}

/** 第一次看到供应商报失败的时刻；没有标记（或标记读不懂）返回 null。 */
export function unconfirmedFailureSeenAt(errorClass: string | null | undefined): Date | null {
  const [name, iso] = (errorClass ?? "").split(/@(.+)/);
  if (name !== UNCONFIRMED_FAILURE_CLASS || !iso) return null;
  const seenAt = new Date(iso);
  return Number.isNaN(seenAt.getTime()) ? null : seenAt;
}

/// 已经排上、等定时任务去提交
export const AUTO_RETRY_SCHEDULED_CLASS = "auto_retry_scheduled:refunded";
/// 第二次已经由系统提交出去（页面据此说明「已自动重新开始」）
export const AUTO_RETRY_SUBMITTED_CLASS = "auto_retry_submitted";

/// 每轮最多提交几条：一次提交最长要等 90 秒的确认
export const AUTO_RETRY_PER_TICK = 2;
/// 全站每小时上限：供应商整体出问题时不把所有片子都再付一遍排队的代价
export const AUTO_RETRY_HOURLY_CAP = 20;
/// 排上之后这么久还提交不出去就算了，照常判失败、返还额度
export const AUTO_RETRY_GIVE_UP_MS = 20 * 60_000;
/// 首次提交超过这么久的不再自动补：商家多半已经走了或重做了
export const AUTO_RETRY_MAX_AGE_MS = 3 * 60 * 60_000;

/**
 * 供应商说是内容 / 素材的问题：原样再交一次还是会被拒，要商家改了再来。
 * 供应商的失败原因字段没有文档，只认明确的字眼；认不出就当随机失败。
 */
export function looksLikeContentRefusal(reason: string | null | undefined): boolean {
  /// 供应商常给错误码：content_policy_violation、OutputVideoSensitiveContentDetected，先拆成单词再认
  const words = (reason ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return /\b(?:polic(?:y|ies)|safety|nsfw|moderation|sensitive|prohibited|copyright(?:ed)?)\b|敏感|违规|审核/i.test(words);
}

export interface RefundAutoRetryInput {
  rawStatus: string;
  failureReason: string | null | undefined;
  job: {
    externalJobId: string | null;
    submissionState: string;
    submitAttempts: number;
    retryCount: number;
    finalVideoId: string | null;
    segmentIndex: number | null;
    replacesJobId: string | null;
    supersededAt: Date | null;
    batchJobId: string | null;
    videoRouteSnapshot: string | null;
    videoProviderAdapterSnapshot: string | null;
    submittedAt: Date | null;
  };
  /// 这条片所在的那一单；读不到一律不重投
  order: {
    takenDown: boolean;
    cancelled: boolean;
    ownerUsable: boolean;
  } | null;
}

/** 不能自动重投的原因；null = 可以。 */
export function refundAutoRetryBlocker(input: RefundAutoRetryInput, now: Date): string | null {
  const { job, order } = input;
  if (input.rawStatus.trim().toLowerCase() !== REFUNDED_STATUS) return "refund_not_confirmed";
  if (looksLikeContentRefusal(input.failureReason)) return "content_refusal";
  if (!job.externalJobId || job.submissionState !== "ACCEPTED") return "not_accepted";
  if (job.submitAttempts !== 1 || job.retryCount !== 0) return "already_retried";
  if (!job.finalVideoId || job.segmentIndex == null || job.replacesJobId || job.supersededAt) return "not_current_segment";
  if (job.batchJobId) return "batch";
  if (job.videoRouteSnapshot !== "buddy" || job.videoProviderAdapterSnapshot !== "shuyu") return "route";
  if (!job.submittedAt || now.getTime() - job.submittedAt.getTime() > AUTO_RETRY_MAX_AGE_MS) return "too_old";
  if (!order || order.takenDown || order.cancelled) return "order_closed";
  if (!order.ownerUsable) return "owner";
  return null;
}
