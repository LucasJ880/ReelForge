import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { LOCALES, LOCALE_TAG, PUBLISHED_LOCALES } from "../src/i18n/config";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { PUBLIC_PAGES, localizedPath } from "../src/i18n/public-address";
import { PUBLIC_PAGE_COPY } from "../src/i18n/public-copy";
import { torontoSeason } from "../src/lib/config/landing-media";
import { siteMetadata, siteUrl } from "../src/lib/site-metadata";

/**
 * 搜索结果与链接预览：公开页每种语言都有自己的标题、地址和预览图；登录后的页面和接口不进搜索引擎。
 */
const SITE = "https://aivora.test";

function withSite(address: string | undefined, run: () => void) {
  const before = process.env.APP_BASE_URL;
  if (address === undefined) delete process.env.APP_BASE_URL;
  else process.env.APP_BASE_URL = address;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = before;
  }
}

test("公开页：本页语言的标题，语言地址只列已上线的，预览图真的在仓库里", () => {
  for (const locale of LOCALES) {
    const home = getGrowthCopy(locale).landing;
    const metadata = siteMetadata(locale, { page: "/privacy", locale: null });
    assert.equal(metadata.title, home.metaTitle);
    assert.equal(metadata.description, home.metaDescription);
    assert.equal(metadata.alternates?.canonical, "/privacy");
    assert.deepEqual(metadata.alternates?.languages, {
      ...Object.fromEntries(PUBLISHED_LOCALES.map((code) => [LOCALE_TAG[code].html, localizedPath(code, "/privacy")])),
      "x-default": "/privacy",
    });
    const picture = `/og/${LOCALE_TAG[locale].html}`;
    assert.deepEqual(metadata.openGraph?.images, [
      { url: `${picture}-${torontoSeason()}.jpg`, width: 1200, height: 630, alt: PUBLIC_PAGE_COPY[locale].previewAlt },
    ]);
    for (const season of ["winter", "summer"]) assert.ok(existsSync(`public${picture}-${season}.jpg`), `${picture} ${season}`);
    assert.equal(metadata.openGraph && "title" in metadata.openGraph, false, "每一页用自己的标题");
  }
});

test("语言地址的规范网址是它自己，不是不带语言的那个", () => {
  const metadata = siteMetadata("zh-CN", { page: "/terms", locale: "zh-CN" });
  assert.equal(metadata.alternates?.canonical, "/zh/terms");
  assert.equal(metadata.openGraph?.url, "/zh/terms");
});

test("不是公开页（登录页、工作区、商家询盘页）：只有标题和说明，不带 Aivora 的预览图", () => {
  const metadata = siteMetadata("en-US", null);
  assert.ok(metadata.title && metadata.description);
  assert.equal(metadata.openGraph, undefined);
  assert.equal(metadata.alternates, undefined);
});

test("站点地址配错或没配：当没有，不让页面打不开", () => {
  withSite("aivora.test", () => assert.equal(siteUrl(), undefined));
  withSite(`${SITE}/`, () => assert.equal(siteUrl()?.href, `${SITE}/`));
});

test("sitemap.xml：只有公开页，每页 × 每种已上线的语言，互相指到对方", () => {
  withSite(SITE, () => {
    const entries = sitemap();
    assert.deepEqual(
      entries.map((entry) => entry.url).sort(),
      PUBLIC_PAGES.flatMap((page) => [page, ...PUBLISHED_LOCALES.map((locale) => localizedPath(locale, page))])
        .map((path) => new URL(path, SITE).href)
        .sort(),
    );
    for (const { alternates, url } of entries) {
      assert.ok(Object.values(alternates?.languages ?? {}).includes(url), `${url} is missing from its own language list`);
    }
  });
});

test("robots.txt：只关工作区和接口；商家发到社媒的询盘页与追踪链接要能抓到预览；指到站点地图", () => {
  withSite(SITE, () => {
    const { rules, sitemap: map } = robots();
    assert.equal(map, `${SITE}/sitemap.xml`);
    const { disallow } = rules as { disallow: string[] };
    /// 按搜索引擎的规则认：前缀匹配，$ 表示到此为止
    const closed = (path: string) =>
      disallow.some((rule) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule)));
    for (const path of ["/app", "/app/create", "/api/leads"]) assert.ok(closed(path), path);
    for (const path of ["/l/some-shop", "/t/Ab3dEf7h", "/", "/en", "/zh/terms", "/privacy", "/apple-icon.png", "/og/en-CA-winter.jpg", "/login"]) {
      assert.equal(closed(path), false, path);
    }
  });
});
