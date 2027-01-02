import { db } from "@/lib/db";

/**
 * 一条片点名要用的那张 Logo（后期快照里的 logoAssetId）：是这个人自己传的图才给地址。别人的、Aivora 备好的品牌里的、
 * 不是图片的、查不到的，一律 null——提交时据此拒绝，合成时据此不带 Logo。编号是浏览器送来的，不能信。
 */
export async function ownLogoAssetUrl(userId: string, assetId: string): Promise<string | null> {
  const asset = await db.mediaAsset.findFirst({ where: { id: assetId, userId }, select: { url: true, mimeType: true } });
  return asset?.mimeType.toLowerCase().startsWith("image/") ? asset.url : null;
}
