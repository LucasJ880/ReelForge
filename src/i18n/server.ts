import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, type Locale, isLocale, localeFromAcceptLanguage } from "./config";
import { getDictionary } from "./dictionaries";
import { PUBLIC_ADDRESS_HEADER, type PublicAddress, readPublicAddress } from "./public-address";
import { translate } from "./translate";
import type { TranslationKey } from "./types";

/** 访客打开的公开页地址（/、/fr/privacy…），middleware 写在请求头里；别的页面是 null。 */
export async function getPublicAddress(): Promise<PublicAddress | null> {
  return readPublicAddress((await headers()).get(PUBLIC_ADDRESS_HEADER) ?? "");
}

/**
 * 服务端页面用哪种语言：地址里写明的 → 自己选过的（cookie）→ 浏览器语言 → 英文。
 * cookie 认全部语言：还没上线的语言也能靠手动写 cookie 先看效果。
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    const address = await getPublicAddress();
    if (address?.locale) return address.locale;
    const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(chosen)) return chosen;
    return localeFromAcceptLanguage((await headers()).get("accept-language")) ?? DEFAULT_LOCALE;
  } catch {
    /// 不在请求里调用（单测直接调接口函数）时读不到请求头，用缺省语言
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
