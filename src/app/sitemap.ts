import type { MetadataRoute } from "next";
import { PUBLIC_PAGES } from "@/i18n/public-address";
import { LEGAL_EFFECTIVE_DATE } from "@/i18n/public-copy";
import { languageAddresses, siteUrl } from "@/lib/site-metadata";

/** 公开页 × 每种语言。网址必须带域名，没配站点地址（本机）就是空的。 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  if (!base) return [];
  return PUBLIC_PAGES.flatMap((page) => {
    const languages = Object.fromEntries(
      Object.entries(languageAddresses(page)).map(([tag, path]) => [tag, new URL(path, base).href]),
    );
    return Object.values(languages).map((url) => ({
      url,
      lastModified: page === "/" ? undefined : LEGAL_EFFECTIVE_DATE,
      alternates: { languages },
    }));
  });
}
