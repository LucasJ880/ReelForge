import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import LeadPage, { generateMetadata } from "../src/app/l/[slug]/page";
import { LOCALE_LABELS, LOCALES, PUBLISHED_LOCALES } from "../src/i18n/config";
import { getGrowthCopy, selfReportedSourcesFor } from "../src/i18n/growth-copy";
import { db } from "../src/lib/db";

/**
 * 商家询盘页 /l/<地址>：商家设的语言先，客人可以换成别的语言；换语言不丢来源。
 * 直接渲染页面，数据库只替换掉查工作区那一次。
 */

function merchantPage(t: TestContext, config: Record<string, unknown>, name = "My Workspace") {
  const model = db.workspace as unknown as Record<string, unknown>;
  const original = model.findUnique;
  model.findUnique = async () => ({ id: "ws-1", name, leadPageEnabled: true, leadPageConfig: config, owner: { disabledAt: null } });
  t.after(() => {
    model.findUnique = original;
  });
  const props = (query: Record<string, string>) => ({ params: Promise.resolve({ slug: "maple-clay" }), searchParams: Promise.resolve(query) });
  return {
    html: async (query: Record<string, string> = {}) => renderToStaticMarkup(await LeadPage(props(query))),
    title: async (query: Record<string, string> = {}) => (await generateMetadata(props(query))).title,
  };
}

const pageLang = (html: string) => /^<div lang="([^"]+)"/.exec(html)?.[1];
const languageLinks = (html: string) =>
  [...html.matchAll(/<a[^>]*href="(\/l\/maple-clay\?[^"]*)"[^>]*>([^<]+)<\/a>/g)].map(([tag, href, label]) => ({
    label,
    current: tag.includes('aria-current="true"'),
    query: Object.fromEntries(new URL(href.replaceAll("&amp;", "&"), "https://aivora.test").searchParams),
  }));

test("语言：客人在这一页选的 → 商家设的 → 全站那一套（这里是英文）；网址里的假语言不认", async (t) => {
  const page = merchantPage(t, { businessName: "Atelier Argile", locale: "fr-CA" });
  assert.equal(pageLang(await page.html()), "fr-CA");
  // 法语通读后换的说法：魁北克商家报价叫 soumission；rendez-vous 放最后，手机上不会从连字符处断成两行
  assert.match(await page.html(), /Demandez une soumission ou un rendez-vous/);
  assert.equal(await page.title(), "Atelier Argile · Rendez-vous et soumissions");
  assert.equal(pageLang(await page.html({ lang: "zh-CN" })), "zh-Hans");
  assert.equal(pageLang(await page.html({ lang: "en-US" })), "en-CA");
  assert.equal(await page.title({ lang: "en-US" }), "Atelier Argile · Bookings and quotes");
  assert.equal(pageLang(await page.html({ lang: "de" })), "fr-CA");

  const open = merchantPage(t, {});
  assert.equal(pageLang(await open.html()), "en-CA");
  /// 没写店名：标题里不拿代称充数，同意那一句用「the business」
  assert.equal(await open.title(), "Bookings and quotes");
  assert.match(await open.html(), /I agree that the business receives these details/);
});

test("换语言的链接：已上线的每种语言一条，追踪码和 utm 一起带走，当前这种标出来", async (t) => {
  const page = merchantPage(t, { businessName: "Maple &amp; Clay", locale: "en-US" });
  const links = languageLinks(await page.html({ t: "Ab3dEf7h", utm_source: "ig", lang: "zh-CN" }));
  assert.deepEqual(links.map((link) => link.label), PUBLISHED_LOCALES.map((locale) => LOCALE_LABELS[locale]));
  for (const [index, locale] of PUBLISHED_LOCALES.entries()) {
    assert.deepEqual(links[index].query, { t: "Ab3dEf7h", utm_source: "ig", lang: locale });
    assert.equal(links[index].current, locale === "zh-CN");
  }
});

test("小红书、微信只在中文页上问；以前存下的值，别的语言照样显示得出来", async (t) => {
  const page = merchantPage(t, { businessName: "Maple & Clay" });
  for (const locale of LOCALES) {
    const html = await page.html({ lang: locale });
    const chinese = locale === "zh-CN";
    for (const source of ["xiaohongshu", "wechat"] as const) {
      assert.equal(html.includes(`value="${source}"`), chinese, `${locale} ${source}`);
      assert.equal(selfReportedSourcesFor(locale).includes(source), chinese);
      assert.ok(getGrowthCopy(locale).selfReported[source]);
    }
    for (const source of ["instagram", "facebook", "google", "tiktok", "referral", "other"]) {
      assert.ok(html.includes(`value="${source}"`), `${locale} ${source}`);
    }
  }
});

test("同意那一句写明资料交给谁、谁代为保存；带分机的电话一点就拨", async (t) => {
  const page = merchantPage(t, { businessName: "Atelier Argile", phone: "514 555-0199, poste 12" });
  for (const locale of LOCALES) {
    const html = await page.html({ lang: locale });
    const consent = getGrowthCopy(locale).leadForm.consent;
    assert.match(consent, /\{business\}[\s\S]*Aivora/, locale);
    assert.ok(html.includes(consent.replace("{business}", "Atelier Argile").replaceAll("'", "&#x27;")), locale);
    assert.match(html, /href="tel:5145550199,12"/, locale);
  }
});
