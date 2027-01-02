import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import LeadPageGone from "../src/app/l/[slug]/not-found";
import LeadPage, { generateMetadata } from "../src/app/l/[slug]/page";
import { missingLeadFields } from "../src/components/leads/lead-capture-form";
import { LOCALE_LABELS, LOCALES, PUBLISHED_LOCALES, type Locale } from "../src/i18n/config";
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

/// 2027-01-02：以前一次只说一格不对，改完再冒出下一格；提示也只写在按钮上方，看不出是哪一格
test("填错的几格一起标出来，照表单的顺序；每一格有自己的那句话，光标去第一格", async (t) => {
  assert.deepEqual(missingLeadFields({ name: " ", phone: "12", consent: false }), ["name", "phone", "consent"]);
  assert.deepEqual(missingLeadFields({ name: "Jeanne", phone: "514 555-0199", consent: false }), ["consent"]);
  assert.deepEqual(missingLeadFields({ name: "Jeanne", phone: "514 555-0199, poste 12", consent: true }), []);
  const html = await merchantPage(t, { businessName: "Atelier Argile" }).html();
  /// 每一格的提示挂在那一格上（aria-describedby 指过去），没出错时不带
  for (const id of ["lead-name", "lead-phone", "lead-email", "lead-consent"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.doesNotMatch(html, /aria-describedby|role="alert"/);
  const form = readFileSync("src/components/leads/lead-capture-form.tsx", "utf8");
  assert.match(form, /mark\(missing\);\s+if \(missing\.length\) return;/);
  assert.match(form, /if \(fields\[0\]\) reveal\(`lead-\$\{fields\[0\]\}`, \{ focus: true/);
  /// 2027-01-02：网慢的手机上脚本还没到就按「发送」，浏览器自己提交表单、整页重来，写的字全没了。method="dialog" 在窗口外面什么也不做
  assert.match(html, /<form [^>]*method="dialog"/);
});

test("打不开的询盘页：对商家的客人说话，三种语言；不摆 Aivora 的标识，不叫人去做视频", async () => {
  const words: Record<Locale, [string, string]> = {
    "en-US": ["This page isn't available", "Please contact the business that gave you the link."],
    "fr-CA": ["Cette page n'est pas disponible", "Communiquez avec l'entreprise qui vous a donné le lien."],
    "zh-CN": ["这个页面打不开了", "请直接联系给你链接的商家。"],
  };
  for (const locale of LOCALES) assert.deepEqual(Object.values(getGrowthCopy(locale).leadPage.gone), words[locale], locale);
  const html = renderToStaticMarkup(await LeadPageGone()).replaceAll("&#x27;", "'");
  assert.match(html, /^<main lang="en-CA"/);
  assert.ok(html.includes(`<h1 class="x-display">${words["en-US"][0]}</h1>`));
  assert.ok(html.includes(words["en-US"][1]));
  assert.doesNotMatch(html, /<a |<button|Aivora|video/i);
  /// 地址不对时页面自己调 notFound()：落到的是这一页，不是全站那张「新建视频」的 404
  assert.match(readFileSync("src/app/l/[slug]/page.tsx", "utf8"), /if \(!page\) notFound\(\);/);
});
