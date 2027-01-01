import { db } from "@/lib/db";
import { deleteStoredFiles } from "@/lib/storage/stored-files";
import { removeAbandonedUploads } from "./direct-upload-service";
import { countRateLimitHit, dailyWindowKey } from "./rate-limit-service";

/**
 * 每天一次的清理，由任意一个定时任务顺带调用：每个 UTC 日的第一次调用干活，当天其余的直接返回 null。
 * 两件事互不牵连，一件失败不影响另一件，也不往外抛。业务数据（素材、成片、询盘……）一行都不碰。
 */

/// 限流计数最长管一个月（故事板的月度次数），31 天没动过的没有用处了；少一天，大月里就会提前清零
const RATE_LIMIT_RETENTION_MS = 31 * 24 * 60 * 60 * 1000;
/// 2027-01 之前注册限流的写法，行里带着原始 IP 与邮箱；现在只存单向哈希，旧行见到就删
const PLAIN_TEXT_PREFIXES = ["register:ip:", "register:email:"];

export interface DailyCleanupResult {
  rateLimitRows: number | null;
  abandonedUploads: number | null;
}

async function purgeRateLimitRows(now: Date): Promise<number> {
  const { count } = await db.rateLimitBucket.deleteMany({
    where: {
      OR: [
        { updatedAt: { lt: new Date(now.getTime() - RATE_LIMIT_RETENTION_MS) } },
        ...PLAIN_TEXT_PREFIXES.map((prefix) => ({ bucketKey: { startsWith: prefix } })),
      ],
    },
  });
  return count;
}

export async function runDailyCleanup(
  now = new Date(),
  deleteObjects: (pathnames: string[]) => Promise<void> = deleteStoredFiles,
): Promise<DailyCleanupResult | null> {
  const attempt = (step: string, work: Promise<number>) =>
    work.catch((error: unknown) => {
      console.error(`[daily-cleanup] ${step} failed`, error instanceof Error ? error.name : "UnknownError");
      return null;
    });
  const calls = await attempt("claim", countRateLimitHit("daily-cleanup", dailyWindowKey(now)));
  if (calls !== 1) return null;
  /// 先清上传再删计数行：上传的台账也记在那张表里
  const abandonedUploads = await attempt("abandoned uploads", removeAbandonedUploads(deleteObjects, now));
  const rateLimitRows = await attempt("rate limit rows", purgeRateLimitRows(now));
  const result = { rateLimitRows, abandonedUploads };
  console.info("[daily-cleanup] done", result);
  return result;
}
