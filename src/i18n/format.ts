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

/** 法语里引的话自己带着 «»（« Tasse « Mouton » en grès »）：里面那一对换成 “ ”，不套两层一样的。 */
const innerQuotes = (text: string) => text.replace(/«\s*/gu, "“").replace(/\s*»/gu, "”");

const QUOTES: Record<Locale, (text: string) => string> = {
  "en-US": (text) => `“${text}”`,
  "fr-CA": (text) => `«\u00a0${innerQuotes(text)}\u00a0»`,
  "zh-CN": (text) => `「${text}」`,
};

/** 引用用户自己写的话（台词、商品名）时的引号，各语言用各自的。 */
export function quoted(locale: Locale, text: string): string {
  return QUOTES[locale](text);
}

export function formatNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(LOCALE_TAG[locale].html, options).format(value);
}

/** 「a, b and c」「a, b et c」「a、b和c」 */
export function listOf(locale: Locale, items: readonly string[]): string {
  return new Intl.ListFormat(LOCALE_TAG[locale].html, { type: "conjunction" }).format(items);
}

/** 一句话后面再接一句话（或者一个链接）时中间放什么：英语、法语空一格，中文的句号自带空，不再加。 */
export function sentenceGap(locale: Locale): string {
  return locale === "zh-CN" ? "" : " ";
}

/** 几句话接成一段。没有的那一句（null、空）略过。 */
export function sentences(locale: Locale, ...parts: ReadonlyArray<string | null | undefined | false>): string {
  return parts.filter(Boolean).join(sentenceGap(locale));
}
