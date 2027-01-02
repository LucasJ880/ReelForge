import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AiGeneratedLabel } from "../src/components/compliance/ai-generated-label";
import { HeroDesk } from "../src/components/landing/hero-desk";
import { ShowFilm } from "../src/components/landing/show-film";
import { PilotApplicationForm } from "../src/components/leads/pilot-application-form";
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
    assert.ok(render(locale, createElement(AiGeneratedLabel)).includes(`${full} · Aivora`), locale);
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

test("样片：有播放条、有封面、先不下载；每种语言放自己的那一份", () => {
  for (const locale of LOCALES) {
    const film = LANDING_SCRIPT_SAMPLE.film[locale];
    const html = render(locale, createElement(ShowFilm, { film, label: "x" }));
    for (const part of ["controls", "playsInline", 'preload="none"', film.video, film.poster]) assert.ok(html.includes(part), `${locale} ${part}`);
    assert.doesNotMatch(html, /autoplay/i);
  }
  assert.equal(new Set(LOCALES.map((locale) => LANDING_SCRIPT_SAMPLE.film[locale].video)).size, LOCALES.length);
});

test("英文、法文样片的字幕烧在画面里：脚本上写的台词要和片子里的一字不差", () => {
  const burned: Partial<Record<Locale, Array<string | null>>> = {
    "en-US": [
      "One touch and you're hooked!",
      "Velvety smooth on one side.",
      "Flip it over: it's sherpa.",
      null,
      "Wrap up and the sofa turns into a nest.",
      "Take it home today!",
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
    const html = render(locale, createElement(PilotApplicationForm, { locale, fallbackEmail: null }));
    const chinese = locale === "zh-CN";
    assert.equal(html.includes('id="pilot-wechat"'), chinese, locale);
    assert.equal(/微信|WeChat/.test(getGrowthCopy(locale).pilotForm.contactRequired), chinese, locale);
    for (const id of ["pilot-email", "pilot-phone", "pilot-whatsapp"]) assert.ok(html.includes(`id="${id}"`), `${locale} ${id}`);
  }
});
