import { libraryHeadline } from "@/lib/library/display-title";

const FALLBACK = "aivora-video";

/** 去掉重音、转成小写字母和连字符：「L’érable & Cie」→「l-erable-cie」，「Kate’s」→「kates」。 */
function plainLetters(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/['’](?=s\b)/g, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * 下载下来的文件叫什么：浏览器对别的域名上的文件只认地址里的最后一段，以前那是一串时间数字，
 * 几条片存进手机就分不清了。用成品库里显示的那个短标题；中文标题写不成字母，换片尾落款的品牌名，
 * 再不行就用统一的名字。
 */
export function filmFileName(film: {
  title?: string | null;
  brandName?: string | null;
  durationSec: number;
}): string {
  const name = [libraryHeadline(film.title ?? ""), film.brandName ?? ""]
    .map(plainLetters)
    .find((text) => /[a-z]{3}/.test(text));
  return `${name ?? FALLBACK}-${Math.round(film.durationSec)}s`;
}
