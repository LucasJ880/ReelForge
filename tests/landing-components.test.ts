import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AiGeneratedLabel } from "../src/components/compliance/ai-generated-label";
import { HeroDesk } from "../src/components/landing/hero-desk";
import { ShowFilm } from "../src/components/landing/show-film";
import { PilotApplicationForm, pilotDraftExists } from "../src/components/leads/pilot-application-form";
import { LOCALES, type Locale } from "../src/i18n/config";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { LANDING_HERO, LANDING_SCRIPT_SAMPLE, torontoSeason } from "../src/lib/config/landing-media";

/** 公开首页的几个零件：打开页面那一刻的 HTML（脚本还没跑，爬虫和慢手机看到的就是这一份）。 */
const render = (locale: Locale, children: ReactNode) =>
  renderToStaticMarkup(createElement(I18nProvider, { initialLocale: locale } as ComponentProps<typeof I18nProvider>, children));

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

test("AI 标签：眼睛看到两个字母，读屏听到全文，都是访客的语言", () => {
  const expected: Record<Locale, [string, string]> = {
    "en-US": ["AI", "AI-generated"],
    "fr-CA": ["IA", "Généré par IA"],
    "zh-CN": ["AI", "AI 生成"],
  };
  for (const locale of LOCALES) {
    const [badge, full] = expected[locale];
    const compact = render(locale, createElement(AiGeneratedLabel, { compact: true }));
    assert.ok(compact.includes(`<span aria-hidden="true">${badge}</span><span class="sr-only">${full}</span>`), compact);
    assert.ok(render(locale, createElement(AiGeneratedLabel)).endsWith(`>${full}</span>`), locale);
  }
});

test("首屏的木桌：打开那一刻就是一张完整的图；手机里的广告是访客的语言，片子没露面之前不下载；谁都能停", () => {
  const pause: Record<Locale, RegExp> = { "en-US": /aria-label="Pause /, "fr-CA": /aria-label="Mettre /, "zh-CN": /aria-label="暂停/ };
  for (const locale of LOCALES) for (const season of ["winter", "summer"] as const) {
    const { heroAlt, sceneLabel } = getGrowthCopy(locale).landing.showroom;
    const html = render(locale, createElement(HeroDesk, { alt: heroAlt, note: sceneLabel, season })).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
    assert.ok(html.includes(`alt="${heroAlt}"`), `${locale}：读屏听得到画面里有什么`);
    const picture = LANDING_HERO.picture[season];
    for (const file of [picture.avif, picture.jpg, LANDING_HERO.film[locale].video]) assert.ok(html.includes(`"${file}"`), `${locale} ${file}`);
    assert.equal(count(html, /<video/g), 1);
    for (const part of ["muted", "playsInline", 'preload="none"']) assert.ok(html.includes(part), `${locale} ${part}`);
    assert.doesNotMatch(html, /autoplay/i, "由脚本来放：系统要求减少动态时不放");
    assert.ok(html.includes(`<span>${sceneLabel}</span>`), `${locale}：哪些是 AI 生成的，写在画面上`);
    assert.match(html, pause[locale]);
    assert.match(html, /<img [^>]*fetchPriority="high"/, "首屏最大的一张图先下载");
    assert.match(html, /<noscript><style>[^<]*\.show-phone video[^<]*button[^<]*display: none/, "没有脚本就放不了片子：不留一颗按了没反应的按钮");
  }
  /// 登录页窄屏上整块藏掉：藏着就不下载照片
  const gate = render("en-US", createElement(HeroDesk, { alt: "", note: "", season: "winter", lazy: true }));
  assert.match(gate, /<img [^>]*loading="lazy"/);
  assert.doesNotMatch(gate, /fetchPriority/);
});

test("窗外的季节照多伦多的月份走：12 月到 3 月有雪", () => {
  const season = (iso: string) => torontoSeason(new Date(iso));
  assert.deepEqual(["2027-01-02T12:00:00Z", "2027-03-31T12:00:00Z", "2027-04-01T12:00:00Z", "2027-11-30T12:00:00Z", "2027-12-01T12:00:00Z"].map(season), ["winter", "winter", "summer", "summer", "winter"]);
  /// 月份按多伦多的日历算：UTC 已经是 4 月 1 日，那边还是 3 月 31 日晚上
  assert.equal(season("2027-04-01T03:00:00Z"), "winter");
  assert.equal(season("2027-04-01T05:00:00Z"), "summer");
});

test("样片：点了才放。打开时只有封面和一颗叫得出名字的按钮，先不下载；每种语言放自己的那一份", () => {
  for (const locale of LOCALES) {
    const film = LANDING_SCRIPT_SAMPLE.film[locale];
    const html = render(locale, createElement(ShowFilm, { film, label: "Blanket ad", play: "Play" }));
    for (const part of ["playsInline", 'preload="none"', film.video, film.poster]) assert.ok(html.includes(part), `${locale} ${part}`);
    assert.doesNotMatch(html, /autoplay|controls/i, "没点之前不放，也不摆播放条");
    assert.doesNotMatch(html, /<video[^>]*poster=/, "封面写在片子上的话，一打开页面就下载");
    assert.match(html, /<img[^>]*loading="lazy"/, "封面快滚到才取");
    assert.match(html, /<button type="button" aria-label="Play · Blanket ad"/, "三条样片的按钮各有各的名字");
    assert.match(html, /aspect-ratio:\s*720\s*\/\s*1280/, "封面没到之前也按片子的长宽比占位");
  }
  assert.equal(new Set(LOCALES.map((locale) => LANDING_SCRIPT_SAMPLE.film[locale].video)).size, LOCALES.length);
});

test("英文、法文样片的字幕烧在画面里：脚本上写的台词要和片子里的一字不差", () => {
  const burned: Partial<Record<Locale, Array<string | null>>> = {
    "en-US": [
      "Feel how soft that is.",
      "Smooth as velvet on this side.",
      "Flip it over: it's sherpa.",
      null,
      "Wrap up, and you're warm.",
      "Bring one home.",
    ],
    "fr-CA": [
      "La toucher, c'est l'adopter!",
      "D'un côté, tout velours.",
      "De l'autre côté\u00a0: du sherpa.",
      null,
      "Emmitouflez-vous, le sofa devient un nid.",
      "Elle est à vous dès aujourd'hui!",
    ],
  };
  for (const [locale, lines] of Object.entries(burned)) {
    const shots = getGrowthCopy(locale as Locale).landing.showroom.scriptSample.shots;
    assert.deepEqual(shots.map((shot) => shot.line), lines, "改了台词要重做片子，做法写在 landing-media.ts 的 LANDING_SCRIPT_SAMPLE 上面");
  }
});

test("试点申请表：只有中文页问微信，缺联系方式时的提示也跟着", () => {
  for (const locale of LOCALES) {
    const html = render(locale, createElement(PilotApplicationForm, { locale, fallbackEmail: null, privacyHref: "/privacy" }));
    const chinese = locale === "zh-CN";
    assert.equal(html.includes('id="pilot-wechat"'), chinese, locale);
    assert.equal(/微信|WeChat/.test(getGrowthCopy(locale).pilotForm.contactRequired), chinese, locale);
    for (const id of ["pilot-email", "pilot-phone", "pilot-whatsapp"]) assert.ok(html.includes(`id="${id}"`), `${locale} ${id}`);
  }
});

test("试点申请表：看得出哪几格要填。店名和一种联系方式必填，其余都写着选填；不再问城市、网站和广告花费", () => {
  const optional: Record<Locale, string> = { "en-US": "(optional)", "fr-CA": "(facultatif)", "zh-CN": "（选填）" };
  for (const locale of LOCALES) {
    const copy = getGrowthCopy(locale).pilotForm;
    const html = render(locale, createElement(PilotApplicationForm, { locale, fallbackEmail: null, privacyHref: "/fr/privacy" }));
    assert.match(html, /<input[^>]*id="pilot-company"[^>]*required/, locale);
    for (const label of [copy.name, copy.industry, copy.message]) assert.ok(label.endsWith(optional[locale]), `${locale} ${label}`);
    for (const label of [copy.company, copy.contactGroup]) assert.ok(!label.includes(optional[locale]), `${locale} ${label}`);
    for (const gone of ["pilot-city", "pilot-website", "pilot-spend"]) assert.ok(!html.includes(gone), `${locale} ${gone}`);
    /// 同意那一句里写明存在哪里，旁边是隐私政策的链接（当前语言的地址）
    assert.match(copy.consent, /United States|États-Unis|美国/, locale);
    assert.ok(html.includes(`<a class="text-accent underline underline-offset-4" href="/fr/privacy">${copy.privacy}</a>`), locale);
  }
});

/// 2027-01-02：换语言会整页重开，申请表里打过的字全没了。现在记在这个标签页里，重开之后还在
test("试点申请表：填到一半换语言，打过的字还在；别的键和不是字的值不认", () => {
  const stored = new Map<string, string>();
  const browser = globalThis as { window?: unknown };
  browser.window = { sessionStorage: { getItem: (key: string) => stored.get(key) ?? null } };
  try {
    const form = () => render("fr-CA", createElement(PilotApplicationForm, { locale: "fr-CA", fallbackEmail: null, privacyHref: "/fr/privacy", accountEmail: "moi@exemple.ca" }));
    assert.equal(pilotDraftExists(), false);
    assert.match(form(), /id="pilot-email"[^>]*value="moi@exemple.ca"/, "没有草稿：只有登录账号的邮箱");
    stored.set("aivora:pilot-draft", JSON.stringify({ company: "Savonnerie du Cap", phone: "819 555-0142", email: "", password: "x", message: 7 }));
    assert.equal(pilotDraftExists(), true);
    const html = form();
    assert.match(html, /id="pilot-company"[^>]*value="Savonnerie du Cap"/);
    assert.match(html, /id="pilot-phone"[^>]*value="819 555-0142"/);
    assert.match(html, /id="pilot-email"[^>]*value=""/, "他自己清空的邮箱不再填回去");
    assert.doesNotMatch(html, /password|value="7"/);
    stored.set("aivora:pilot-draft", "not json");
    assert.match(form(), /id="pilot-company"[^>]*value=""/, "读不出来就当没有");
  } finally {
    delete browser.window;
  }
});

/// 2027-01-02：浏览器禁了网站数据（或 App 里自带的浏览器给的存储是 null），首页画到这颗按钮就抛错，整页变成「出错了」
test("浏览器禁了网站数据：申请表当作没有草稿，首页照常画", () => {
  const browser = globalThis as { window?: unknown };
  const refused = { get sessionStorage(): never { throw new DOMException("The operation is insecure.", "SecurityError"); } };
  try {
    for (const window of [refused, { sessionStorage: null }]) {
      browser.window = window;
      assert.equal(pilotDraftExists(), false);
      assert.match(
        render("en-US", createElement(PilotApplicationForm, { locale: "en-US", fallbackEmail: null, privacyHref: "/en/privacy" })),
        /id="pilot-company"[^>]*value=""/,
      );
    }
  } finally {
    delete browser.window;
  }
  /// 打字时往里存的那一步也要接住：存满了、不让存，都只是不记
  const form = readFileSync("src/components/leads/pilot-application-form.tsx", "utf8");
  const save = form.slice(form.indexOf("const untouched"), form.indexOf("}, [form, state, accountEmail]);"));
  assert.match(save, /try \{[\s\S]*removeItem[\s\S]*setItem[\s\S]*\} catch/);
});

test("首页第一屏以下：看片 → 一个例子 → 多少钱 → 该知道的事 → 联系；每月免费几条从额度表里取，不写死在句子里", () => {
  const landing = readFileSync("src/components/landing/showroom-landing.tsx", "utf8");
  const order = ['id="samples"', 'id="how"', 'id="cost-title"', 'id="trust-title"', 'id="pilot-apply"', '<footer className="show-foot">'].map((mark) => landing.indexOf(mark));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1])), String(order));
  assert.match(landing, /const free = \{ n: QUOTA_LIMITS\.trial\.VIDEO_DISPATCH \};/);
  for (const locale of LOCALES) {
    const show = getGrowthCopy(locale).landing.showroom;
    for (const text of [show.trialNote, show.cost.free.name, show.cost.team.body]) assert.ok(text.includes("{n}"), `${locale}: ${text}`);
    /// 这几句里剩下的数字只有「30 天」和「每月 1 日」
    for (const text of [show.trialNote, ...Object.values(show.cost).flatMap((row) => [row.name, row.body])]) {
      assert.doesNotMatch(text.replaceAll("{n}", "").replace(/30|1er|1st|1 日/g, ""), /\d/, `${locale}: ${text}`);
    }
    /// 没有定价：价目那一栏写的是字，不是数字
    for (const row of Object.values(show.cost)) assert.doesNotMatch(row.price, /\d|\$/, `${locale}: ${row.price}`);
    assert.equal(show.trust.length, 5, locale);
    assert.ok(show.scriptSample.allShots.includes("{n}"), locale);
  }
  /// 关联公司那一句跟着联系邮箱走，不写死在页面里
  assert.match(landing, /contactAffiliateNote\(fallbackEmail, locale\)/);
  assert.doesNotMatch(JSON.stringify(LOCALES.map((locale) => getGrowthCopy(locale).landing.showroom.contactBody)), /SunnyShutter/);
});
