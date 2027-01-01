import { db } from "@/lib/db";
import { SUPPLIER_FAILED_STATUSES } from "@/lib/video-generation/refund-auto-retry-policy";
import { isMissingTableError, isUniqueViolation } from "./provider-balance-sample-service";

/**
 * 出片任务的历次提交（表 VideoJobAttempt，迁移 20261231200000_film_notification_and_auto_retry）。
 *
 * VideoJob 一行只放得下当前这一次的供应商任务号。换成新的一次之前，旧的那次在这里留底：
 * 对账时知道钱花在哪个任务上，熔断器也不会因为行被重用就看不见那次失败。
 * 独立的表、没有外键，生产库可能还没建：读写都容忍表不存在。
 */

interface EndedAttemptJob {
  id: string;
  submitAttempts: number;
  externalJobId: string | null;
  providerRequestKey: string | null;
  videoProviderAdapterSnapshot?: string | null;
  lastProviderStatus: string | null;
  providerUnitPoints: number | null;
  submittedAt: Date | null;
}

/**
 * 记下一次已经结束的提交。同一次重复记（两个进程同时处理同一行）不算错。
 * 返回 false = 表还没建；其余数据库错误照抛，由调用方决定要不要紧。
 */
export async function recordEndedAttempt(
  job: EndedAttemptJob,
  ended: { rawStatus?: string | null; endedAt: Date },
): Promise<boolean> {
  try {
    await db.videoJobAttempt.create({
      data: {
        videoJobId: job.id,
        attempt: job.submitAttempts,
        provider: job.videoProviderAdapterSnapshot ?? "unknown",
        externalJobId: job.externalJobId,
        providerRequestKey: job.providerRequestKey,
        rawStatus: ended.rawStatus ?? job.lastProviderStatus,
        points: job.providerUnitPoints,
        submittedAt: job.submittedAt,
        endedAt: ended.endedAt,
      },
    });
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) return true;
    if (isMissingTableError(error)) return false;
    throw error;
  }
}

/**
 * since 之后提交、被供应商判失败、而且已经被新的一次顶替掉的提交数（熔断器用）。
 * 这是熔断判断的补充：读不到就按 0，不能因为它挡住派发。
 */
export async function countSupersededSupplierFailures(since: Date): Promise<number> {
  try {
    return await db.videoJobAttempt.count({
      where: {
        provider: "shuyu",
        endedAt: { gte: since },
        submittedAt: { gte: since },
        rawStatus: { in: SUPPLIER_FAILED_STATUSES },
      },
    });
  } catch (error) {
    if (!isMissingTableError(error)) {
      console.warn("[video-attempt] count failed:", error instanceof Error ? error.name : "error");
    }
    return 0;
  }
}
