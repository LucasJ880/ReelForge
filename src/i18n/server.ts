import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, type Locale, isLocale, localeFromAcceptLanguage } from "./config";
import { getDictionary } from "./dictionaries";
import { translate } from "./translate";
import type { TranslationKey } from "./types";

/**
 * RSC 端读取 locale。
 *
 * Next.js 16 中 `cookies()` 是异步的，但为了让同步 RSC 渲染也能访问，
 * 这里同时导出 sync 与 async 两个版本。
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    /// 先认自己选过的，再看浏览器语言，都没有就英文
    const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(chosen)) return chosen;
    return localeFromAcceptLanguage((await headers()).get("accept-language")) ?? DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export async function getServerTranslator() {
  const locale = await getServerLocale();
  const dict = getDictionary(locale);
  return {
    locale,
    t: (key: TranslationKey | string, params?: Record<string, string | number>) =>
      translate(dict, key, params),
  };
}
