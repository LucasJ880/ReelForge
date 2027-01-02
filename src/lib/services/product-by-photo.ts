import { db } from "@/lib/db";
import { isMissingTableError } from "@/lib/prisma-errors";

export type SavedProduct = { id: string; name: string };

/**
 * 商品图 → 存好的商品。订单上没有商品编号，和「接着拍这些商品」同一个认法：看这一单的第一张商品图。
 * 归档过的也认（在用的优先），归过栏的片不会因为归档散开；表还没建当作没存过商品。
 * 成品库的卡片、下载的文件名、「做好了」的提示都用它：同一条片在三处是同一个名字。
 */
export async function loadProductsByPhoto(userId: string): Promise<Map<string, SavedProduct>> {
  const products = await db.productProfile
    .findMany({
      where: { userId },
      orderBy: [{ archivedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "asc" }],
      select: { id: true, name: true, imageAssetIds: true },
    })
    .catch((error: unknown) => {
      if (!isMissingTableError(error)) throw error;
      console.warn("[product-by-photo] product profiles are not set up yet");
      return [];
    });
  return new Map(products.flatMap(({ id, name, imageAssetIds }) => imageAssetIds.map((photo) => [photo, { id, name }] as const)));
}

/** 只问一张商品图：这张图存成了哪件商品（在用的优先，其次最近改过的）。没存过、表还没建 → null。 */
export async function savedProductNameForPhoto(userId: string, photo: string | null | undefined): Promise<string | null> {
  if (!photo) return null;
  const product = await db.productProfile
    .findFirst({
      where: { userId, imageAssetIds: { has: photo } },
      orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { updatedAt: "desc" }],
      select: { name: true },
    })
    .catch((error: unknown) => {
      if (!isMissingTableError(error)) throw error;
      return null;
    });
  return product?.name ?? null;
}
