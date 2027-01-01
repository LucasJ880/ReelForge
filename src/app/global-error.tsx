"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_TAG,
  isLocale,
  localeFromAcceptLanguage,
  type Locale,
} from "@/i18n/config";
import { I18nProvider } from "@/i18n/I18nProvider";
import { readPublicAddress } from "@/i18n/public-address";
import ErrorPage from "./error";
import "./globals.css";

/// 字体由根布局加载，这里没有：换成系统自带的，否则整条 font-family 作废
const SYSTEM_FONTS = {
  "--font-archivo": "system-ui",
  "--font-noto-sans-sc": "sans-serif",
  "--font-martian-mono": "monospace",
} as React.CSSProperties;

/** 和服务端同一个顺序：地址里的语言 → 选过的 → 浏览器语言 → 英文。 */
function visitorLocale(): Locale {
  const address = readPublicAddress(window.location.pathname);
  if (address?.locale) return address.locale;
  const chosen = new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`).exec(document.cookie)?.[1];
  if (isLocale(chosen)) return chosen;
  return localeFromAcceptLanguage(navigator.languages.join(",")) ?? DEFAULT_LOCALE;
}

const neverChanges = () => () => {};

/** 根布局自己出错时的整页：没有服务端给的语言，从浏览器里读。 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const locale = useSyncExternalStore(neverChanges, visitorLocale, () => DEFAULT_LOCALE);
  return (
    <html lang={LOCALE_TAG[locale].html} style={SYSTEM_FONTS}>
      <body>
        <title>Aivora</title>
        <I18nProvider initialLocale={locale}>
          <ErrorPage error={error} />
        </I18nProvider>
      </body>
    </html>
  );
}
