import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/prisma-errors";

/**
 * 「这一次提交正在写脚本」的登记。写脚本要一到三分钟，故事板那一行要等脚本写完才建得出来；这几分钟里手机切一下网、
 * 锁一下屏，页面会用同一把幂等键再交一次。没有登记的话服务端认不出来，会把同一份脚本再写一遍。
 *
 * 复用 RateLimitBucket 当登记簿（不加表）：一次提交一行，写完就删。登记只为省事省钱，不是安全闸——
 * 登记不上就照常往下写，真撞上了还有故事板的幂等键兜底，不会多画一组画面。
 */

/// 写脚本的总预算是 200 秒，接口上限 300 秒：登记超过这么久还在，那一次多半中途断了，可以接过来重写
export const STORYBOARD_WRITING_LEASE_MS = 240_000;
/// 登记的那一行 count 从 1 起（每被接手一次加一）；改成 0 = 商家取消了
const CANCELLED_COUNT = 0;

const rowKey = (userId: string, idempotencyKey: string) => ({
  bucketKey: `storyboard-writing:user:${userId}`,
  windowKey: idempotencyKey,
});

/** 登记这一次提交正在写，返回「写完了」要调的那一下；同一次提交已经在写 → null。 */
export async function claimStoryboardWriting(
  userId: string,
  idempotencyKey: string,
  now = new Date(),
): Promise<(() => Promise<void>) | null> {
  const key = rowKey(userId, idempotencyKey);
  /// 删不掉也不要紧：过了租约就能被接过去，每天的清理也会收走
  const finish = async () => {
    await db.rateLimitBucket.deleteMany({ where: key }).catch((error: unknown) => {
      console.warn("[storyboard] could not clear a finished script registration (ignored)", (error as Error).message);
    });
  };
  try {
    await db.rateLimitBucket.create({ data: { ...key, count: 1 } });
    return finish;
  } catch (error) {
    if (!isUniqueViolation(error)) {
      console.warn("[storyboard] could not register a script in progress (ignored)", (error as Error).message);
      return async () => undefined;
    }
  }
  const takenOver = await db.rateLimitBucket.updateMany({
    where: { ...key, updatedAt: { lt: new Date(now.getTime() - STORYBOARD_WRITING_LEASE_MS) } },
    data: { count: { increment: 1 } },
  });
  return takenOver.count === 1 ? finish : null;
}

/** 这一次提交现在怎么样：还在写；写到一半商家取消了；没有在写（写完了，或者从来没有）→ null。 */
export async function storyboardWritingState(
  userId: string,
  idempotencyKey: string,
): Promise<"writing" | "cancelled" | null> {
  const row = await db.rateLimitBucket.findUnique({
    where: { bucketKey_windowKey: rowKey(userId, idempotencyKey) },
    select: { count: true },
  });
  if (!row) return null;
  return row.count === CANCELLED_COUNT ? "cancelled" : "writing";
}

/** 商家等到一半取消了：在登记上记一笔，写的那一边写完会来看。没有正在写的 → false。 */
export async function cancelStoryboardWriting(userId: string, idempotencyKey: string): Promise<boolean> {
  const marked = await db.rateLimitBucket.updateMany({
    where: rowKey(userId, idempotencyKey),
    data: { count: CANCELLED_COUNT },
  });
  return marked.count > 0;
}
