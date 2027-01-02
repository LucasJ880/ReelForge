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

/// 「哪天做的」按商家那边的日子写：晚上九点做好的片，按 UTC 算已经是第二天。账号上没存时区，先服务加拿大，用东部时间
const SHOP_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * 下载下来的文件叫什么：浏览器对别的域名上的文件只认地址里的最后一段，以前那是一串时间数字，
 * 几条片存进手机就分不清了。和成品库一样先用存好的商品名，没存过用描述的第一句；写不成字母的（中文）
 * 依次换下一个、再换片尾落款的品牌名，都不行就用统一的名字。再带上语言和哪天做的：同一件商品的英语版、
 * 法语版、每一次重做都分得开。
 */
export function filmFileName(film: {
  /** 存好的商品名（成品库卡片上写的那个） */
  productName?: string | null;
  title?: string | null;
  brandName?: string | null;
  durationSec: number;
  /** 片里说的语言（en-CA → en） */
  language?: string | null;
  madeAt?: Date | null;
}): string {
  const name = [film.productName ?? "", libraryHeadline(film.title ?? ""), film.brandName ?? ""]
    .map(plainLetters)
    .find((text) => /[a-z]{3}/.test(text));
  return [
    name ?? FALLBACK,
    film.language?.slice(0, 2).toLowerCase(),
    `${Math.round(film.durationSec)}s`,
    film.madeAt ? SHOP_DAY.format(film.madeAt) : null,
  ]
    .filter(Boolean)
    .join("-");
}
