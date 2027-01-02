import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as openTrackedLink } from "../src/app/t/[code]/route";
import { LOCALES } from "../src/i18n/config";
import { ERROR_PAGE_COPY } from "../src/i18n/error-page-copy";
import { TERMS_VERSION } from "../src/i18n/onboarding-copy";
import { LEGAL_EFFECTIVE_DATE, PUBLIC_PAGE_COPY, legalDate } from "../src/i18n/public-copy";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LegalPage } from "../src/app/(public)/legal-sections";
import { DEFAULT_CONTACT_EMAIL, contactAffiliateNote } from "../src/lib/config/contact";

/**
 * 隐私政策、服务条款与出错页：三种语言说的是同一件事，写出来的每一节都真的显示在页面上，
 * 不许下没有根据的诺，法文按魁北克的排版写。
 */
const LEGAL_PAGES = ["privacy", "terms"] as const;
const read = (file: string) => readFileSync(file, "utf8");
const pageSource = (page: string) => read(`src/app/(public)/${page}/page.tsx`);

/** [路径, 文字]，按路径排好序 */
function texts(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, child]) => texts(child, path ? `${path}.${key}` : key))
    .sort(([a], [b]) => a.localeCompare(b));
}

test("每种语言的段落一一对应，没有空的", () => {
  for (const copy of [PUBLIC_PAGE_COPY, ERROR_PAGE_COPY]) {
    const paths = texts(copy["en-US"]).map(([path]) => path);
    for (const locale of LOCALES) {
      const own = texts(copy[locale]);
      assert.deepEqual(own.map(([path]) => path), paths, locale);
      for (const [path, text] of own) assert.ok(text.trim(), `${locale} ${path}`);
    }
  }
});

test("清单的条数、邮箱占位和外部链接，每种语言都一样多", () => {
  const counts = (text: string) => [/^- /gm, /\{contact\}/g, /\]\(https:/g].map((mark) => text.match(mark)?.length ?? 0);
  const english = new Map(texts(PUBLIC_PAGE_COPY["en-US"]));
  for (const locale of LOCALES) {
    for (const [path, text] of texts(PUBLIC_PAGE_COPY[locale])) {
      assert.deepEqual(counts(text), counts(english.get(path) ?? ""), `${locale} ${path}`);
    }
  }
});

test("两页都用访客的语言写标题和正文，写好的每一节都摆在页面上", () => {
  /// 2027-01-02：两页共用一张版（legal-sections.tsx 的 LegalPage）。每页自己列出各节，标题、日期、摘要这些在共用的那张版里
  const shared = read("src/app/(public)/legal-sections.tsx");
  for (const page of LEGAL_PAGES) {
    const source = pageSource(page);
    assert.match(source, /getServerLocale\(\)/);
    assert.match(source, /getPublicPageCopy\(locale\)/);
    assert.match(source, /export async function generateMetadata/);
    for (const [key, value] of Object.entries(PUBLIC_PAGE_COPY["en-US"][page])) {
      if (key === "metadata") continue;
      const section = typeof value === "object" && "body" in value;
      assert.ok((section ? source : source + shared).includes(`copy.${key}`), `${page}: copy.${key} is never shown`);
      if (section) assert.match(source, new RegExp(`\\n {8}copy\\.${key},`), `${page}: ${key}`);
    }
  }
  /// 换语言的菜单 2027-01-01 从两页正文挪到顶上那一条，404 页也跟着有了
  assert.match(read("src/components/layout/brand-bar.tsx"), /<LanguageSwitcher\b/);
  for (const file of ["src/app/(public)/layout.tsx", "src/app/not-found.tsx"]) assert.match(read(file), /<BrandBar\b/, file);
});

test("生效日期：页面上写的、注册时记下的条款版本，是同一天", () => {
  assert.equal(legalDate("en-US"), "January 2, 2027");
  assert.equal(legalDate("fr-CA"), "2 janvier 2027");
  assert.equal(legalDate("zh-CN"), "2027年1月2日");
  for (const locale of LOCALES) {
    for (const page of LEGAL_PAGES) {
      assert.ok(PUBLIC_PAGE_COPY[locale][page].versionLabel.includes(legalDate(locale)), `${locale} ${page}`);
    }
  }
  assert.equal(TERMS_VERSION, `terms-${LEGAL_EFFECTIVE_DATE}`, "改了文字就要改版本：注册记录靠它说明用户同意的是哪一版");
});

test("该说的都说了：30 天答复、两个可以投诉的机构、不卖数据、AI 标识、退额度、管辖法律", () => {
  // 法语的数字和单位之间是不换行空格
  const said: Record<(typeof LOCALES)[number], RegExp[]> = {
    "en-US": [/within 30 days/, /do not sell/, /AI-generated/, /A video that fails, or that you cancel, does not count/, /laws of Ontario, Canada/, /another format/],
    "fr-CA": [/30\u00a0jours/, /ne vendons pas/, /générée par IA/, /Une vidéo qui échoue ou que vous annulez ne compte pas/, /lois de l’Ontario, au Canada/, /autre format/],
    "zh-CN": [/30 天内/, /不出售/, /AI 生成/, /没做成的视频和你取消的视频不算条数/, /安大略省法律/, /其他格式/],
  };
  for (const locale of LOCALES) {
    const all = texts(PUBLIC_PAGE_COPY[locale]).map(([, text]) => text).join("\n");
    for (const phrase of said[locale]) assert.match(all, phrase, locale);
    const { rights, complaints, contact } = PUBLIC_PAGE_COPY[locale].privacy;
    for (const section of [rights, complaints, contact]) assert.ok(section.body.includes("{contact}"), `${locale} ${section.title}`);
    for (const office of ["https://www.priv.gc.ca", "https://www.cai.gouv.qc.ca"]) assert.ok(complaints.body.includes(office), locale);
  }
});

test("页首的摘要：几句话，标题排在正文各节前面；英文和中文页顶上指到法文版，法文页不用", () => {
  for (const locale of LOCALES) {
    for (const page of LEGAL_PAGES) {
      const copy = PUBLIC_PAGE_COPY[locale][page];
      assert.ok(copy.summary.length >= 3 && copy.summary.length <= 6, `${locale} ${page}`);
      const html = renderToStaticMarkup(
        createElement(LegalPage, {
          locale,
          address: null,
          copy,
          sections: [copy.contact],
          contact: "help@aivora.test",
          contactNote: null,
          other: { page: "/terms", label: "x" },
        }),
      );
      const order = ["<h1", `<h2 id="legal-summary"`, `>${copy.contact.title}</h2>`].map((mark) => html.indexOf(mark));
      assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], `${locale} ${page}: ${order}`);
      assert.equal(html.match(/<h1/g)?.length, 1);
      const french = html.includes('<p lang="fr-CA"') && html.includes('href="/fr/terms"') && html.includes('href="/fr/privacy"');
      assert.equal(french, locale !== "fr-CA", `${locale} ${page}`);
    }
  }
  /// 摘要不许比正文多说一件事：[摘要里的说法, 正文里的原话]
  const all = texts(PUBLIC_PAGE_COPY["en-US"]);
  const summary = all.filter(([path]) => path.includes("summary")).map(([, text]) => text).join("\n");
  const body = all.filter(([path]) => !path.includes("summary")).map(([, text]) => text).join("\n");
  const facts = [
    ["do not sell", "do not sell"],
    ["within 30 days", "within 30 days"],
    ["kept until you ask us to delete it", "kept until you ask us to delete them"],
    ["in the United States", "in the United States"],
    ["does not count", "does not count"],
    ["no online payment today", "no online payment today"],
    ["provided as is", "provided as is"],
    ["close the account at any time", "close the account at any time"],
  ];
  for (const [short, full] of facts) {
    assert.ok(summary.includes(short), `summary: ${short}`);
    assert.ok(body.includes(full), `text: ${full}`);
  }
});

test("联系邮箱还挂在关联公司的域名上：旁边写明这层关系；换成自己的域名就不写了", () => {
  for (const locale of LOCALES) {
    assert.match(contactAffiliateNote(DEFAULT_CONTACT_EMAIL, locale) ?? "", /SunnyShutter/, locale);
    assert.equal(contactAffiliateNote("hello@aivora.ca", locale), null);
  }
  assert.equal(contactAffiliateNote("Lucas@SunnyShutter.CA", "en-US"), contactAffiliateNote(DEFAULT_CONTACT_EMAIL, "en-US"));
  const copy = PUBLIC_PAGE_COPY["en-US"].privacy;
  const page = (contactNote: string | null) =>
    renderToStaticMarkup(createElement(LegalPage, { locale: "en-US", address: null, copy, sections: [copy.contact], contact: "x@y.test", contactNote, other: { page: "/terms", label: "x" } }));
  assert.ok(page("Our affiliate.").includes("Our affiliate.</p></section>"), "写在「联系」那一节的最后");
  assert.ok(!page(null).includes("affiliate"));
  for (const file of ["privacy", "terms"]) assert.match(pageSource(file), /contactNote=\{contactAffiliateNote\(contact, locale\)\}/);
});

test("没有根据的话不写：合同保障、数据留在加拿大、合规、加拿大制造、包效果、出错已记录", () => {
  const banned =
    /contractual|contractuel|合同保障|stays? in Canada|restent? au Canada|留在加拿大|complian|conforme|合规|made in Canada|product of Canada|fabriqué au Canada|加拿大制造|100\s?%|guarantee|garantissons|保证效果|have recorded|avons enregistré|已记录/i;
  for (const copy of [PUBLIC_PAGE_COPY, ERROR_PAGE_COPY]) {
    for (const locale of LOCALES) {
      for (const [path, text] of texts(copy[locale])) assert.doesNotMatch(text, banned, `${locale} ${path}`);
    }
  }
});

test("打不开的追踪链接：回一页手机上看得清的小网页，还是 404，不让缓存也不让收录", async () => {
  const response = await openTrackedLink(new NextRequest("https://aivora.test/t/abc"), { params: Promise.resolve({ code: "abc" }) });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-robots-tag"), "noindex");
  const html = await response.text();
  assert.match(html, /<html lang="en-CA">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<h1[^>]*>This link is no longer active<\/h1>/);
});

test("法文的排版：! ? ; 前不空格，: % $ 前和 « » 里面用不换行空格", () => {
  for (const [path, text] of [...texts(PUBLIC_PAGE_COPY["fr-CA"]), ...texts(ERROR_PAGE_COPY["fr-CA"])]) {
    const prose = text.replaceAll("https:", "");
    assert.doesNotMatch(prose, /\s[!?;]/, path);
    assert.doesNotMatch(prose, /[^\u00a0][:%$]/, path);
    assert.doesNotMatch(prose, /«[^\u00a0]|[^\u00a0]»/, path);
  }
});
