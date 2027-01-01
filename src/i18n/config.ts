export const LOCALES = ["en-US", "fr-CA", "zh-CN"] as const;
export type Locale = (typeof LOCALES)[number];

/** 缺译文时退回的语言：英文。 */
export const FALLBACK_LOCALE = "en-US" satisfies Locale;

/**
 * 什么都看不出来时（没选过、浏览器也没带语言，例如搜索引擎）用的语言：英文。
 * 以前读 NEXT_PUBLIC_DEFAULT_LOCALE，线上设着中文，加拿大访客第一次打开全是中文；现在按浏览器语言判断，这个变量不再读。
 */
export const DEFAULT_LOCALE: Locale = FALLBACK_LOCALE;

/** 一张按语言分的文案表。中英必须有；法文可以暂缺（只在中国用的功能、内部页面不译），缺了就显示英文。 */
export type Localized<T> = { "zh-CN": T; "en-US": T } & Partial<Record<Locale, T>>;

/** 读文案表的唯一写法：选中的语言，没有就英文。不会再不小心落到中文。 */
export function pickLocale<T>(table: Localized<T>, locale: Locale): T {
  return table[locale] ?? table[FALLBACK_LOCALE];
}

/**
 * 访客能被分到、能自己选的语言。
 * 想先把某一种收起来就从这里去掉：那种语言的浏览器改看英文，语言菜单和它的固定地址也一起消失。
 */
export const PUBLISHED_LOCALES: readonly Locale[] = ["en-US", "fr-CA", "zh-CN"];

/** 给浏览器和搜索引擎看的语言标记。代码里的键仍叫 "en-US"：cookie 和存量数据都在用它，对外写加拿大英语。 */
export const LOCALE_TAG: Record<Locale, { html: string; og: string }> = {
  "en-US": { html: "en-CA", og: "en_CA" },
  "fr-CA": { html: "fr-CA", og: "fr_CA" },
  "zh-CN": { html: "zh-Hans", og: "zh_CN" },
};

/** 第一次来：按浏览器自己排的语言顺序挑一个已上线的；一个都对不上就返回 null。 */
export function localeFromAcceptLanguage(
  header: string | null | undefined,
  published: readonly Locale[] = PUBLISHED_LOCALES,
): Locale | null {
  const wanted = (header ?? "")
    .split(",")
    .map((part, order) => {
      const [tag = "", ...params] = part.trim().split(";");
      const quality = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      const weight = quality ? Number(quality.slice(2)) : 1;
      return { base: tag.toLowerCase().split("-")[0], weight: Number.isFinite(weight) ? weight : 0, order };
    })
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.order - b.order);
  for (const { base } of wanted) {
    const match = published.find((locale) => locale.toLowerCase().split("-")[0] === base);
    if (match) return match;
  }
  return null;
}

export const LOCALE_COOKIE = "aivora_locale";
/** 记住语言选择一年（秒） */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const LOCALE_LABELS: Record<Locale, string> = {
  "en-US": "English",
  "fr-CA": "Français",
  "zh-CN": "中文",
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function normalizeLocale(value: string | undefined | null): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
