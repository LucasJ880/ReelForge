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
 * 几条片存进手机就分不清了。用成品库里显示的那个名字；中文名字写不成字母，换片尾落款的品牌名，
 * 再不行就用统一的名字。成品库下载时再带上语言和哪天做的：同一件商品的十条片也分得开。
 */
export function filmFileName(film: {
  title?: string | null;
  brandName?: string | null;
  durationSec: number;
  /** 片里说的语言（en-CA → en） */
  language?: string | null;
  madeAt?: Date | null;
}): string {
  const name = [libraryHeadline(film.title ?? ""), film.brandName ?? ""]
    .map(plainLetters)
    .find((text) => /[a-z]{3}/.test(text));
  return [
    name ?? FALLBACK,
    film.language?.slice(0, 2).toLowerCase(),
    `${Math.round(film.durationSec)}s`,
    film.madeAt?.toISOString().slice(0, 10),
  ]
    .filter(Boolean)
    .join("-");
}
