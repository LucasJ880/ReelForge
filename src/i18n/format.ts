import { LOCALE_TAG, type Locale } from "./config";

/** 一个词的几种数：英法至少要有 one 和 other，中文只用得到 other。{n} 换成按语言写好的数字。 */
export type PluralForms = { one?: string; other: string };

/**
 * 「1 video / 2 videos」「0 vidéo / 1 vidéo / 2 vidéos」。规则交给 Intl：法语里 0 和 1 都用单数，自己写判断一定会漏。
 */
export function plural(locale: Locale, count: number, forms: PluralForms): string {
  const rule = new Intl.PluralRules(LOCALE_TAG[locale].html).select(count);
  return ((rule === "one" && forms.one) || forms.other).replaceAll("{n}", formatNumber(locale, count));
}

const QUOTES: Record<Locale, (text: string) => string> = {
  "en-US": (text) => `“${text}”`,
  "fr-CA": (text) => `«\u00a0${text}\u00a0»`,
  "zh-CN": (text) => `「${text}」`,
};

/** 引用用户自己写的话（台词、商品名）时的引号，各语言用各自的。 */
export function quoted(locale: Locale, text: string): string {
  return QUOTES[locale](text);
}

export function formatNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(LOCALE_TAG[locale].html, options).format(value);
}

/** 日期：Nov 17, 2026 / 17 nov. 2026 / 2026年11月17日。时区不给就用当前环境的，服务端渲染要自己传。 */
export function formatDate(locale: Locale, value: Date | string, timeZone?: string): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale].html, { dateStyle: "medium", timeZone }).format(new Date(value));
}

/** 日期加时刻：英语加拿大是 2:05 p.m.，魁北克是 14 h 05，各按当地习惯，不统一成 24 小时制。 */
export function formatDateTime(locale: Locale, value: Date | string, timeZone?: string): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale].html, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
}

/** 「a, b and c」「a, b et c」「a、b和c」 */
export function listOf(locale: Locale, items: readonly string[]): string {
  return new Intl.ListFormat(LOCALE_TAG[locale].html, { type: "conjunction" }).format(items);
}
