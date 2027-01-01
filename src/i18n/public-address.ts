import { LOCALES, PUBLISHED_LOCALES, type Locale } from "./config";

/**
 * 公开页的语言地址：/en、/fr/privacy、/zh/terms。
 * 不带语言的地址按访客的浏览器挑语言，转发给别人或被搜索引擎收录时就说不准是哪种语言了，所以每种语言各有一个固定地址。
 * middleware、页面标题、站点地图和语言菜单都从这里认地址，规则只写这一份。
 */
export const PUBLIC_PAGES = ["/", "/privacy", "/terms"] as const;
export type PublicPage = (typeof PUBLIC_PAGES)[number];

export interface PublicAddress {
  page: PublicPage;
  /** 地址里写明的语言；不带语言的地址是 null */
  locale: Locale | null;
}

/** middleware 把访客打开的公开页地址原样写进这个请求头，服务端页面据此定语言。 */
export const PUBLIC_ADDRESS_HEADER = "x-aivora-public-address";

const LOCALE_SLUG: Record<Locale, string> = { "en-US": "en", "fr-CA": "fr", "zh-CN": "zh" };

export function localizedPath(locale: Locale, page: PublicPage): string {
  return `/${LOCALE_SLUG[locale]}${page === "/" ? "" : page}`;
}

/** 站内链接跟着当前地址走：在 /fr 上点「隐私政策」去 /fr/privacy，在不带语言的地址上仍去 /privacy。 */
export function publicHref(address: PublicAddress | null, page: PublicPage): string {
  return address?.locale ? localizedPath(address.locale, page) : page;
}

/** 不是这几页、或者那种语言还没上线，都返回 null。 */
export function readPublicAddress(
  pathname: string,
  published: readonly Locale[] = PUBLISHED_LOCALES,
): PublicAddress | null {
  for (const page of PUBLIC_PAGES) {
    if (pathname === page) return { page, locale: null };
    const locale = published.find((code) => pathname === localizedPath(code, page));
    if (locale) return { page, locale };
  }
  return null;
}

/**
 * 换成另一种语言之后该去的网址。语言写在地址里的（/fr/privacy，或邮件里来的 ?lang=fr-CA），
 * 光刷新出来的还是原来那种：前一种换成新语言的地址，后一种把参数去掉，改按刚记下的选择来。
 * 登录之后的页面不动：那里的 ?lang= 说的是片子用哪种语言念（/app/create?retry=…&lang=fr-CA），
 * 去掉它就成了另一张表单，商家刚改好的描述也就不见了。
 */
export function addressAfterSwitch(href: string, next: Locale): string {
  const url = new URL(href);
  const address = readPublicAddress(url.pathname, LOCALES);
  if (address?.locale) url.pathname = localizedPath(next, address.page);
  if (!url.pathname.startsWith("/app/")) url.searchParams.delete("lang");
  return url.href;
}
