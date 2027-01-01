import { db } from "@/lib/db";
import { countRateLimitHit } from "./rate-limit-service";

/**
 * 浏览器直传的台账：签出去的每一张凭证记一行，一天之后还没有人来登记的文件删掉。
 *
 * 文件是先进存储、后来登记的。拿了凭证传上去却不登记（关了页面，或者故意的）的文件没人计额度，也没人看得到。
 * 按台账清而不是去扫整个存储：只动这个库自己签出去的路径，老文件和别的系统存的东西一概碰不到。
 * 借 RateLimitBucket 记（不加表），行里只有随机路径，没有账号。
 */
const ISSUED_PREFIX = "upload-issued:";
const ISSUED_WINDOW = "issued";
/// 登记用的票据两小时就过期，一天之后不会再有人来认领
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 200;
const MAX_BATCHES = 25;

/**
 * 照片去掉元数据后的副本放哪。不覆盖原图：覆盖之后存储的边缘缓存还会把旧内容发上一分钟。
 * 由凭证里的路径推出来，同一张凭证重放时才找得到已经登记的那条。
 */
export function cleanCopyPathname(pathname: string): string {
  return pathname.replace(/(\.[a-z0-9]+)?$/i, "-clean$1");
}

export async function recordIssuedUpload(pathname: string): Promise<void> {
  await countRateLimitHit(`${ISSUED_PREFIX}${pathname}`, ISSUED_WINDOW);
}

/** 返回交给存储删除的路径数。存储删不掉就把台账留着，下一次再试。 */
export async function removeAbandonedUploads(
  deleteObjects: (pathnames: string[]) => Promise<void>,
  now = new Date(),
): Promise<number> {
  let removed = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const rows = await db.rateLimitBucket.findMany({
      where: {
        bucketKey: { startsWith: ISSUED_PREFIX },
        createdAt: { lt: new Date(now.getTime() - ABANDONED_AFTER_MS) },
      },
      select: { id: true, bucketKey: true },
      take: BATCH_SIZE,
    });
    if (rows.length === 0) break;
    const pathnames = rows.flatMap(({ bucketKey }) => {
      const pathname = bucketKey.slice(ISSUED_PREFIX.length);
      return [pathname, cleanCopyPathname(pathname)];
    });
    const registered = new Set(
      (await db.mediaAsset.findMany({ where: { storageKey: { in: pathnames } }, select: { storageKey: true } })).map(
        (asset) => asset.storageKey,
      ),
    );
    const abandoned = pathnames.filter((pathname) => !registered.has(pathname));
    if (abandoned.length > 0) await deleteObjects(abandoned);
    await db.rateLimitBucket.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    removed += abandoned.length;
  }
  return removed;
}
