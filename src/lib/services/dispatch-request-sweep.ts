import { Prisma, VideoDispatchRequestState } from "@prisma/client";
import { toCustomerVideoDispatchError } from "@/lib/api/customer-video-dispatch";
import { db } from "@/lib/db";
import { quotaRefundCutoff, refundLostDispatchInTransaction } from "./quota-refund-service";
import { runSerializableQuotaTransaction } from "./quota-service";

/**
 * 提交出片的那次请求中途没了（平台杀掉、发版、数据库断开）：请求行停在 PROCESSING，没人再来写它——
 * 扣掉的额度没有片子可退，故事板一直被占着，同一个提交标识永远回「正在处理」。这里每分钟收一次口。
 *
 * 片子建没建出来，看两样就够：建片之前先记「额度已扣」（quotaConsumedAt），故事板的占用只在建片成功时解开。
 *   - 没建出来：扣过的额度原数退回，放开故事板，这个标识可以原样再提交一次；
 *   - 已经建出来：钱和片子都归片子自己的清扫管，这里只给请求一个交代。
 */

/// 派发最长跑 300 秒；过了一刻钟还在处理，就是没人了
const LOST_AFTER_MS = 15 * 60_000;
const REQUESTS_PER_RUN = 20;

interface LostRequest {
  id: string;
  userId: string;
  createdAt: Date;
  quotaConsumedAt: Date | null;
}

type Settlement = "film_exists" | "credit_returned" | "nothing_taken";

const NOT_STARTED_ANSWER = {
  status: 500,
  body: toCustomerVideoDispatchError({
    code: "INTERNAL_ERROR",
    message: "上一次提交中途断开了，片子没有开始做。请再提交一次。",
    retryable: true,
    action: "retry",
  }),
};

const FILM_EXISTS_ANSWER = {
  status: 409,
  body: toCustomerVideoDispatchError({
    code: "REQUEST_IN_PROGRESS",
    message: "这份脚本已经拿去出片了，请到成品库看那条片。",
    retryable: false,
    action: "refresh_status",
    reason: "STORYBOARD_ALREADY_USED",
  }),
};

/** 返回 null = 别人先收了口，或者商家刚刚又提交了一次。 */
async function settleLostRequest(request: LostRequest): Promise<Settlement | null> {
  return runSerializableQuotaTransaction(async (tx) => {
    const reserved = await tx.storyboardRun.findFirst({
      where: { dispatchReservationKey: request.id, videoBriefId: null },
      select: { id: true },
    });
    const filmExists = !reserved && request.quotaConsumedAt !== null;
    const answer = filmExists ? FILM_EXISTS_ANSWER : NOT_STARTED_ANSWER;
    const settled = await tx.videoDispatchRequest.updateMany({
      where: {
        id: request.id,
        state: VideoDispatchRequestState.PROCESSING,
        createdAt: request.createdAt,
        quotaConsumedAt: request.quotaConsumedAt,
      },
      data: {
        state: VideoDispatchRequestState.FAILED,
        responseStatus: answer.status,
        responseBody: answer.body as unknown as Prisma.InputJsonValue,
        /// 老片按「建在请求处理期间」认领扣费：写那次处理最晚到什么时候，没建出片子的不占任何时段
        completedAt: filmExists ? new Date(request.createdAt.getTime() + LOST_AFTER_MS) : request.createdAt,
        ...(filmExists ? {} : { quotaConsumedAt: null }),
      },
    });
    if (settled.count !== 1) return null;
    if (filmExists) return "film_exists";
    if (reserved) {
      await tx.storyboardRun.updateMany({
        where: { id: reserved.id, dispatchReservationKey: request.id, videoBriefId: null },
        data: { dispatchReservationKey: null },
      });
    }
    return (await refundLostDispatchInTransaction(tx, { requestId: request.id, userId: request.userId }))
      ? "credit_returned"
      : "nothing_taken";
  });
}

/** 返回这一轮收了口的请求 id。 */
export async function settleLostDispatchRequests(now = new Date()): Promise<string[]> {
  const lost = await db.videoDispatchRequest.findMany({
    where: {
      state: VideoDispatchRequestState.PROCESSING,
      createdAt: { gte: quotaRefundCutoff(), lt: new Date(now.getTime() - LOST_AFTER_MS) },
    },
    select: { id: true, userId: true, createdAt: true, quotaConsumedAt: true },
    orderBy: { createdAt: "asc" },
    take: REQUESTS_PER_RUN,
  });
  const settled: Array<{ id: string; outcome: Settlement }> = [];
  for (const request of lost) {
    try {
      const outcome = await settleLostRequest(request);
      if (outcome) settled.push({ id: request.id, outcome });
    } catch (error) {
      console.warn(`[dispatch-sweep] request ${request.id} not settled, next minute tries again:`, (error as Error).message);
    }
  }
  const unstarted = settled.filter((request) => request.outcome !== "film_exists");
  if (unstarted.length > 0) await alertInterrupted(unstarted);
  return settled.map((request) => request.id);
}

async function alertInterrupted(requests: Array<{ id: string; outcome: Settlement }>): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "dispatch_interrupted",
      dedupeKey: `dispatch-interrupted:${requests[0].id}`,
      window: "day",
      title: `${requests.length} 次出片提交中途断了，已收口`,
      lines: [
        `请求 ${requests.slice(0, 5).map((request) => request.id).join("、")}`,
        `退回额度 ${requests.filter((request) => request.outcome === "credit_returned").length} 笔；故事板已放开，商家可以直接再提交`,
        "偶尔一次多半是发版或数据库抖动；反复出现就查派发接口是不是超时被平台杀掉",
      ],
    });
  } catch (error) {
    console.warn("[dispatch-sweep] 告警未发出（已忽略）:", (error as Error).message);
  }
}
