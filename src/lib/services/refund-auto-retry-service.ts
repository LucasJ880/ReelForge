import type { VideoJob } from "@prisma/client";
import { db } from "@/lib/db";
import {
  AUTO_RETRY_GIVE_UP_MS,
  AUTO_RETRY_HOURLY_CAP,
  AUTO_RETRY_PER_TICK,
  autoRetryRefundedFailureEnabled,
} from "@/lib/video-generation/refund-auto-retry-policy";
import { getVideoRouteSnapshotRuntimeAvailability } from "@/lib/video-generation/video-route-selection";
import { readVideoRouteSnapshot } from "@/lib/video-generation/video-route-registry";
import { evaluateDispatchBreaker } from "./dispatch-breaker";
import { bumpRateLimit, hourlyWindowKey, RateLimitExceededError } from "./rate-limit-service";
import {
  giveUpScheduledRefundRetry,
  readAutoRetryOrder,
  scheduledRefundRetryWhere,
  submitScheduledRefundRetry,
} from "./video-service";

/**
 * 把「判失败且已退点」排上期的片交出去（2026-12-31，poll-videos 每分钟跑一次）。
 *
 * 整个系统里只有这里会自动花供应商的点数，所以每一条提交前都重新核对：开关还开着、这一单没取消没下架、
 * 熔断器没跳、供应商此刻接得了单、全站这一小时没超上限。暂时不行的留到下一分钟；等满 20 分钟还不行，
 * 或者开关关了，就照普通失败收口、返还额度。开关关着也照跑：关掉之前排上的那些要靠它收尾。
 */

const ROWS_PER_TICK = 20;

interface RefundAutoRetryDependencies {
  enabled: () => boolean;
  /** 现在能不能再交一条；不能就给出原因 */
  blockedBecause: (job: VideoJob) => Promise<string | null>;
  /** 占一个全站名额；满了返回 false */
  takeSlot: () => Promise<boolean>;
  now: () => Date;
}

async function supplierBlocked(job: VideoJob): Promise<string | null> {
  if (!(await evaluateDispatchBreaker()).allowed) return "breaker_open";
  const route = readVideoRouteSnapshot(job);
  if (route.state !== "persisted") return "route_unknown";
  const availability = await getVideoRouteSnapshotRuntimeAvailability({
    snapshot: route,
    shuyuRequiredPoints: job.providerUnitPoints ?? undefined,
  });
  return availability.available ? null : (availability.reason ?? "route_unavailable");
}

async function takeGlobalSlot(): Promise<boolean> {
  try {
    await bumpRateLimit("auto-retry:global", hourlyWindowKey(), AUTO_RETRY_HOURLY_CAP);
    return true;
  } catch (error) {
    if (error instanceof RateLimitExceededError) return false;
    throw error;
  }
}

const defaultDependencies: RefundAutoRetryDependencies = {
  enabled: autoRetryRefundedFailureEnabled,
  blockedBecause: supplierBlocked,
  takeSlot: takeGlobalSlot,
  now: () => new Date(),
};

export async function submitScheduledRefundRetries(
  options: { deadlineMs: number },
  overrides: Partial<RefundAutoRetryDependencies> = {},
): Promise<{ submitted: number; gaveUp: number; waiting: number }> {
  const deps = { ...defaultDependencies, ...overrides };
  const scheduled = await db.videoJob.findMany({
    where: scheduledRefundRetryWhere(),
    orderBy: { availableAt: "asc" },
    take: ROWS_PER_TICK,
  });
  const tally = { submitted: 0, gaveUp: 0, waiting: 0 };
  for (const job of scheduled) {
    try {
      const giveUp = await giveUpReason(job, deps);
      if (giveUp) {
        if (await giveUpScheduledRefundRetry(job, giveUp)) tally.gaveUp += 1;
        continue;
      }
      const wait =
        tally.submitted >= AUTO_RETRY_PER_TICK || deps.now().getTime() >= options.deadlineMs
          ? "next_tick"
          : ((await deps.blockedBecause(job)) ?? ((await deps.takeSlot()) ? null : "hourly_cap"));
      if (wait) {
        tally.waiting += 1;
        console.log(`[auto-retry] ${job.id}: waiting (${wait})`);
        continue;
      }
      if (await submitScheduledRefundRetry(job)) tally.submitted += 1;
    } catch (error) {
      /// 一条出错不连累别的；它还排着，下一分钟再来，20 分钟后放弃
      tally.waiting += 1;
      console.error(`[auto-retry] ${job.id} failed:`, error instanceof Error ? error.message : error);
    }
  }
  return tally;
}

async function giveUpReason(job: VideoJob, deps: RefundAutoRetryDependencies): Promise<string | null> {
  if (!deps.enabled()) return "开关已关";
  const order = await readAutoRetryOrder(job.videoBriefId);
  if (!order || order.takenDown || order.cancelled || !order.ownerUsable) return "这一单已取消、下架或账号停用";
  const scheduledAt = job.availableAt ?? job.updatedAt;
  return deps.now().getTime() - scheduledAt.getTime() > AUTO_RETRY_GIVE_UP_MS ? "等了太久还是交不出去" : null;
}
