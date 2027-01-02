import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isMissingTableError } from "@/lib/prisma-errors";

/**
 * 「早于这个时刻的登录不再算数」（表 AccountSetting.sessionsValidAfter）。
 *
 * JWT 会话不进库，换了密码之后别的设备上的登录照样有效。换密码时记下这一刻，jwt 回调拿登录时间来比。
 * 每次取会话都要比，所以每个实例按用户缓存一分钟：换密码后，别的设备最多还能用一分钟。
 *
 * 生产库可能还没有这张表，读失败也可能只是库抖了一下：都按「没有限制」处理，不因为查不到就把人踢下线。
 */
export const SESSION_CUTOFF_TTL_MS = 60 * 1000;
const CACHE_MAX_ENTRIES = 5_000;

const cache = new Map<string, { checkedAt: number; cutoff: number | null }>();

/// 登录时间只精确到秒，截止时刻也取整到秒：换完密码同一秒里重新登录的人不能算成「早于」
function toSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

/** 截止时刻（秒）；null = 没有限制。从不抛错。 */
export async function loadSessionCutoff(userId: string): Promise<number | null> {
  const now = Date.now();
  const cached = cache.get(userId);
  if (cached && now - cached.checkedAt < SESSION_CUTOFF_TTL_MS) return cached.cutoff;
  /// 读不到就沿用上次知道的，没有上次就当没有限制
  let cutoff = cached?.cutoff ?? null;
  try {
    const row = await db.accountSetting.findUnique({ where: { userId }, select: { sessionsValidAfter: true } });
    cutoff = row?.sessionsValidAfter ? toSeconds(row.sessionsValidAfter) : null;
  } catch (error) {
    if (!isMissingTableError(error)) console.warn("[auth] session cutoff lookup failed, keeping session", error);
  }
  if (cache.size >= CACHE_MAX_ENTRIES) cache.clear();
  cache.set(userId, { checkedAt: now, cutoff });
  return cutoff;
}

/** 写下截止时刻。在换密码的事务里调用，两件事一起成或一起不成。 */
export async function writeSessionCutoff(
  tx: Pick<Prisma.TransactionClient, "accountSetting">,
  userId: string,
  at: Date,
): Promise<void> {
  await tx.accountSetting.upsert({
    where: { userId },
    create: { userId, sessionsValidAfter: at },
    update: { sessionsValidAfter: at },
  });
}

/** 刚改过：本实例马上按新值判，不等缓存过期。 */
export function forgetSessionCutoff(userId: string): void {
  cache.delete(userId);
}
