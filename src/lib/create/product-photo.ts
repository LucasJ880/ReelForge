import type { CustomerErrorTextCode } from "@/i18n/error-copy";
import { detectMediaMime } from "@/lib/upload/media-file-validation";
import { MAX_UPLOAD_BYTES } from "@/lib/upload/upload-policy";
import type { UploadedAsset } from "@/types/video-generation";

/**
 * 创作页的商品照片：上传前看一眼能不能用；已经传好的一张怎么变成创作请求里的素材。
 * 客户端安全：纯函数，不引服务端模块。
 */
/// 写脚本、画开场画面、出片都只看前 6 张（同 director-line.ts 的 DIRECTOR_LINE_MAX_PHOTOS，测试守着两边一致）：这里也只收 6 张
export const PRODUCT_IMAGES_USED = 6;
/// 以前能放 9 张：旧草稿、存了更多图的商品照样带进来，页面说明只用前 6 张
export const MAX_PRODUCT_IMAGES = 9;
/// 短边不到这么多像素，画出来的商品多半是糊的
export const SHARP_ENOUGH_PX = 600;
/// 整张图的平均亮度（0–255）低于它，就是几乎全黑
const TOO_DARK_LUMA = 24;

/// 只列这三种：在 iPhone 相册里选 HEIC 时，系统会自己转成 JPEG 再交给网页
export const PRODUCT_PHOTO_ACCEPT = "image/png,image/jpeg,image/webp";

/** 已经传好的一张（素材库里的 id 与地址）。 */
export interface StoredPhoto {
  id: string;
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

/** 传好的照片 → 创作请求的素材形状。商品档案、再做一条、草稿、恢复的那一轮都走这里。 */
export function productPhotoAsset(photo: StoredPhoto, index: number): UploadedAsset {
  return {
    id: photo.id,
    assetId: photo.id,
    type: "IMAGE",
    inferredRole: "product_image",
    roleConfidence: 1,
    url: photo.url,
    mimeType: photo.mimeType,
    fileName: `product-image-${index + 1}`,
    width: photo.width,
    height: photo.height,
    durationSeconds: null,
    userAssignedRole: "product_image",
    suggestedUse: null,
    warnings: [],
  };
}

/** 一张照片用不了的原因。空文件（没下载完的云端占位）有自己的说法，不混进「格式不对」。 */
export type PhotoProblem = CustomerErrorTextCode | "FILE_EMPTY";

/**
 * 能用、但做出来多半不好看的照片：太小、几乎全黑。只提醒，不拦。
 * `luma`：缩小之后量的平均亮度（0–255）；量不了 → null。
 */
export function photoConcern(photo: { width: number; height: number; luma: number | null }): "small" | "dark" | null {
  if (Math.min(photo.width, photo.height) < SHARP_ENOUGH_PX) return "small";
  return photo.luma !== null && photo.luma < TOO_DARK_LUMA ? "dark" : null;
}

/// HEIC / HEIF 的容器标记（文件第 4–12 字节：ftyp + 牌子）
const HEIC_BRANDS = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];

/**
 * 传之前看一眼这张能不能用；null = 可以。
 * 先看文件头，不信名字和类型：微信转存的「.png」常常是 JPEG，有的安卓文件管理器不报类型。
 */
export async function productPhotoProblem(file: File): Promise<PhotoProblem | null> {
  if (file.size === 0) return "FILE_EMPTY";
  const header = await file
    .slice(0, 32)
    .arrayBuffer()
    .then((buffer) => new Uint8Array(buffer))
    .catch(() => new Uint8Array());
  if (detectMediaMime(header)?.startsWith("image/")) {
    return file.size > MAX_UPLOAD_BYTES ? "FILE_TOO_LARGE" : null;
  }
  const container = String.fromCharCode(...header.slice(4, 12));
  const heic =
    HEIC_BRANDS.some((brand) => container === `ftyp${brand}`)
    || /^image\/hei[cf]/iu.test(file.type)
    || /\.hei[cf]$/iu.test(file.name);
  return heic ? "FILE_HEIC" : "FILE_TYPE_NOT_SUPPORTED";
}
