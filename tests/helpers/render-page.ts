/**
 * 把一块客户端界面渲染成商家看到的字（静态：不跑 effect、不点按钮），带上界面语言和路由。
 * 和 create-page.ts 的 renderApp 是同一件事；那一份连着整个创作页，这里只要这几行。
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { I18nProvider } from "../../src/i18n/I18nProvider";
import type { Locale } from "../../src/i18n/config";

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

export function renderPage(locale: Locale, element: React.ReactElement): string {
  const page = React.createElement(I18nProvider, { initialLocale: locale } as React.ComponentProps<typeof I18nProvider>, element);
  return renderToStaticMarkup(React.createElement(AppRouterContext.Provider, { value: router as never }, page))
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}
