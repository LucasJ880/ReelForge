import type { Metadata } from "next";
import { LOCALE_TAG, PUBLISHED_LOCALES, type Locale } from "@/i18n/config";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { localizedPath, publicHref, type PublicAddress, type PublicPage } from "@/i18n/public-address";
import { getPublicPageCopy } from "@/i18n/public-copy";
import { torontoSeason } from "@/lib/config/landing-media";
import { appBaseUrl } from "@/lib/services/notification-service";

/** 站点的公开地址。没配，或者写得不成网址，都当没有：不能因为一个环境变量让每一页都打不开。 */
export function siteUrl(): URL | undefined {
  const base = appBaseUrl();
  return base && URL.canParse(base) ? new URL(base) : undefined;
}

/** 同一页的各语言地址，写给搜索引擎看；不带语言的地址会按浏览器挑语言，所以是 x-default。 */
export function languageAddresses(page: PublicPage): Record<string, string> {
  const entries = PUBLISHED_LOCALES.map((locale) => [LOCALE_TAG[locale].html, localizedPath(locale, page)]);
  return { ...Object.fromEntries(entries), "x-default": page };
}

/** 每一页的缺省标题和说明（同首页），加上公开页的链接预览与语言地址。 */
export function siteMetadata(locale: Locale, address: PublicAddress | null): Metadata {
  const { metaTitle, metaDescription } = getGrowthCopy(locale).landing;
  const metadata: Metadata = { metadataBase: siteUrl(), title: metaTitle, description: metaDescription };
  /// 只有公开页带预览图：商家把自己的询盘页发给客人，卡片上不该是 Aivora 的画面
  if (!address) return metadata;

  const url = publicHref(address, address.page);
  return {
    ...metadata,
    alternates: { canonical: url, languages: languageAddresses(address.page) },
    /// 不写标题和说明：Next 会用每一页自己的
    openGraph: {
      type: "website",
      siteName: "Aivora",
      url,
      locale: LOCALE_TAG[locale].og,
      alternateLocale: PUBLISHED_LOCALES.filter((other) => other !== locale).map((other) => LOCALE_TAG[other].og),
      /// 就是首页的第一屏，窗外跟着季节走
      images: [
        { url: `/og/${LOCALE_TAG[locale].html}-${torontoSeason()}.jpg`, width: 1200, height: 630, alt: getPublicPageCopy(locale).previewAlt },
      ],
    },
    twitter: { card: "summary_large_image" },
  };
}
