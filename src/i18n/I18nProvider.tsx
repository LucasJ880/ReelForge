"use client";

import { createContext, useContext, useMemo } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, type Locale } from "./config";
import { getDictionary } from "./dictionaries";
import { addressAfterSwitch } from "./public-address";
import { translate } from "./translate";
import type { TranslationKey } from "./types";

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey | string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

/**
 * 记下选择，然后整页重新打开，而不是 router.refresh()：
 * 生产（next start）实测 refresh() 被静默吞掉 —— 点击后没有任何对当前路由的 RSC 请求发出，
 * 页面文案停在旧语言；偶尔生效时还会与上一次切换竞态（旧语言的响应后到，覆盖新选择）。
 * dev 模式正常，所以这个 bug 只在线上暴露。切语言是低频且刻意的操作，整页重开最稳。
 */
function switchLocale(next: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${next}; max-age=${LOCALE_COOKIE_MAX_AGE}; path=/; SameSite=Lax`;
  const target = addressAfterSwitch(window.location.href, next);
  if (target === window.location.href) window.location.reload();
  else window.location.assign(target);
}

/** 语言以服务端给的为准（地址 → cookie → 浏览器语言），整页文字和这里永远是同一种。 */
export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: React.ReactNode }) {
  const value = useMemo<I18nContextValue>(() => {
    const dict = getDictionary(initialLocale);
    return { locale: initialLocale, setLocale: switchLocale, t: (key, params) => translate(dict, key, params) };
  }, [initialLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    /// 在没有 Provider 包裹的渲染场景下回退到默认 locale，避免崩溃
    const dict = getDictionary(DEFAULT_LOCALE);
    return {
      locale: DEFAULT_LOCALE,
      setLocale: () => {},
      t: (key, params) => translate(dict, key, params),
    };
  }
  return ctx;
}
