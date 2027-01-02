import { z } from "zod";
import { stripHookAngle } from "@/lib/create/hook-angles";
import {
  PRODUCT_SIZE_MAX,
  applyProductSize,
  detectProductSize,
  stripProductSize,
  type SizeLanguage,
} from "@/lib/create/product-size";
import { firstClause } from "@/lib/library/display-title";
import { wallPlaces, type PlacedRow } from "@/lib/library/library-view";
import { guessSpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 商品档案（2026-11-10）。纯契约：客户端组件、接口与测试共用，不引服务端模块。
 *
 * 一件商品 = 名字 + 卖点 + 实际大小 + 一组商品图。商家回来多半是给同一件商品再拍一条：
 * 存一次，之后点一下就带着商品图和这段话进创作页，只需要再写「这次想怎么拍」。
 *
 * 图片不复制：只记素材 id（MediaAsset），读的时候按属主再核一遍。
 */
export const PRODUCT_NAME_MAX = 40;
export const PRODUCT_SELLING_POINTS_MAX = 600;
/** 和创作页的商品图上限一致 */
export const PRODUCT_IMAGES_MAX = 9;
/** 一个账号最多存多少件（没归档的） */
export const PRODUCT_PROFILES_MAX = 60;

const assetId = z.string().trim().min(1).max(200);

const fields = {
  name: z.string().trim().min(1).max(PRODUCT_NAME_MAX),
  sellingPoints: z.string().trim().max(PRODUCT_SELLING_POINTS_MAX),
  size: z.string().trim().max(PRODUCT_SIZE_MAX),
  imageAssetIds: z.array(assetId).min(1).max(PRODUCT_IMAGES_MAX),
};

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

/** 新建：手填，或者从拍过的一单存过来（fromOrderId）。 */
export const productProfileCreateSchema = z.union([
  z
    .object({
      name: fields.name,
      sellingPoints: fields.sellingPoints.default(""),
      size: fields.size.default(""),
      imageAssetIds: fields.imageAssetIds,
    })
    .strict()
    .transform((input) => ({
      kind: "manual" as const,
      name: input.name,
      sellingPoints: input.sellingPoints,
      size: input.size || null,
      imageAssetIds: uniqueIds(input.imageAssetIds),
    })),
  z
    .object({ fromOrderId: z.string().trim().min(1).max(200) })
    .strict()
    .transform((input) => ({ kind: "import" as const, orderId: input.fromOrderId })),
]);

export type ProductProfileCreateInput = z.infer<typeof productProfileCreateSchema>;

/** 修改：只改带上的字段；`archived: true` = 归档（记录保留，不再出现在货架上），`false` = 从归档里放回来。 */
export const productProfilePatchSchema = z
  .object({
    name: fields.name.optional(),
    sellingPoints: fields.sellingPoints.optional(),
    size: fields.size.optional(),
    imageAssetIds: fields.imageAssetIds.optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), { message: "empty patch" })
  .transform((input) => ({
    name: input.name,
    sellingPoints: input.sellingPoints,
    /// 传空串 = 清掉尺寸
    size: input.size === undefined ? undefined : input.size || null,
    imageAssetIds: input.imageAssetIds ? uniqueIds(input.imageAssetIds) : undefined,
    archived: input.archived,
  }));

export type ProductProfilePatchInput = z.infer<typeof productProfilePatchSchema>;

export type ProductProfileImage = { assetId: string; url: string; mimeType: string; width: number | null; height: number | null };

export type ProductProfileView = {
  id: string;
  name: string;
  sellingPoints: string;
  size: string | null;
  /// 仍归本人所有的商品图；一张都不剩时这件商品拍不了，页面会提示补图
  images: ProductProfileImage[];
  updatedAt: string;
};

/** 货架上的一件：多了它拍过几条视频、最后一次用是什么时候（拍过，或者改过）。 */
export type ShelfProduct = ProductProfileView & { videoCount: number; lastUsedAt: string };

/** 归档了的一件：只够认出来、放回去。 */
export type ArchivedProduct = { id: string; name: string; imageUrl: string | null };

/** 成品库的一行算在某件商品上：什么时候做的，数不数进「N 条视频」。 */
export interface ProductVideo {
  productId: string;
  at: Date;
  /// 看得到的成片，或者正在做的。没做成、取消了的不数
  counted: boolean;
}

/** 成品库的行里，算在商品上的那些（样片不算）。 */
export function productVideos(
  rows: ReadonlyArray<PlacedRow & { product: { id: string } | null; isShowcase: boolean; madeAt: Date }>,
): ProductVideo[] {
  return rows.flatMap((row) => {
    if (!row.product || row.isShowcase) return [];
    const places = wallPlaces(row);
    return [{ productId: row.product.id, at: row.madeAt, counted: places.finished || places.making }];
  });
}

/**
 * 每件商品有几条视频、最后一次用是什么时候，并按最后一次用排好（最近的在前）。
 * 条数只数做好了和正在做的：一件商品只试过一次、还没做成，不写「1 条视频」。
 * 最后一次用把没做成的也算上：刚试过的那件照样排在前面。
 */
export function shelveProducts(products: readonly ProductProfileView[], filmed: readonly ProductVideo[]): ShelfProduct[] {
  return products
    .map((product) => {
      const videos = filmed.filter((video) => video.productId === product.id);
      const lastUsed = Math.max(Date.parse(product.updatedAt), ...videos.map((video) => video.at.getTime()));
      return { ...product, videoCount: videos.filter((video) => video.counted).length, lastUsedAt: new Date(lastUsed).toISOString() };
    })
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
}

/**
 * 冒号跟着内容的语言走，不跟界面语言：英文界面里存的中文商品，接出来不该是「唇釉: 玫瑰…」。
 * 法语冒号前面有一个不断行空格；字太少看不出是不是法语，就按尺寸那一行的语言。
 */
function colonFor(text: string, sizeLanguage: SizeLanguage): string {
  if (/[\u3400-\u9fff]/u.test(text)) return "：";
  return guessSpokenLanguage(text, sizeLanguage) === "fr-CA" ? "\u00a0: " : ": ";
}

/**
 * 带进创作页的那段话：「名字：卖点」，尺寸另起一行（和创作页「商品尺寸」写的是同一行，改得动、删得掉）。
 * 只写商品本身；这次想怎么拍，由商家接着往下写。
 */
export function productProfilePrompt(
  profile: Pick<ProductProfileView, "name" | "sellingPoints" | "size">,
  sizeLanguage: SizeLanguage,
): string {
  const name = profile.name.trim();
  const points = profile.sellingPoints.trim();
  const colon = colonFor(`${name} ${points}`, sizeLanguage);
  const base = !points ? name : points.startsWith(name) ? points : `${name}${colon}${points}`;
  return applyProductSize(base, profile.size ?? "", sizeLanguage);
}

/** 截到名字的上限；断在一个外文词中间就退回这个词前面。名字要拿去当名字用，不加省略号。 */
function withinNameLimit(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= PRODUCT_NAME_MAX) return text;
  const head = chars.slice(0, PRODUCT_NAME_MAX).join("");
  const inWord = /[\p{Script=Latin}\p{N}'’-]/u.test(chars[PRODUCT_NAME_MAX]) && /[\p{Script=Latin}\p{N}'’-]$/u.test(head);
  return ((inWord && head.replace(/\s+\S*$/u, "")) || head).trim();
}

/**
 * 从以前写过的一段创作描述里拆出一份档案草稿：去掉我们补的「开头方向」「尺寸」那两行，
 * 第一小句当名字（和成品库的标题同一套断句：「1.5 L」「No. 5」里的点不算），整段当卖点，尺寸行单独取出来。
 */
export function productDraftFromPrompt(prompt: string): { name: string; sellingPoints: string; size: string | null } {
  const size = detectProductSize(prompt)?.trim() || null;
  const body = stripProductSize(stripHookAngle(prompt)).trim();
  return {
    name: withinNameLimit(firstClause(body)),
    sellingPoints: Array.from(body).slice(0, PRODUCT_SELLING_POINTS_MAX).join(""),
    size: size ? Array.from(size).slice(0, PRODUCT_SIZE_MAX).join("") : null,
  };
}
