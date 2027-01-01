import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AiGeneratedLabel } from "../src/components/compliance/ai-generated-label";
import { HeroReel } from "../src/components/landing/hero-reel";
import { ShowFilm } from "../src/components/landing/show-film";
import { PilotApplicationForm } from "../src/components/leads/pilot-application-form";
import { LOCALES, type Locale } from "../src/i18n/config";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { LANDING_HERO_SCENES, LANDING_SCRIPT_SAMPLE } from "../src/lib/config/landing-media";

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

test("首屏视频：先只挂两镜，没露面之前不下载片子，手机另有小文件；谁都能停", () => {
  const scenes = LANDING_HERO_SCENES.map(({ scene, ...media }) => ({ ...media, label: scene }));
  const pause: Record<Locale, RegExp> = { "en-US": /aria-label="Pause /, "fr-CA": /aria-label="Mettre /, "zh-CN": /aria-label="暂停/ };
  for (const locale of LOCALES) {
    const html = render(locale, createElement(HeroReel, { scenes, sceneLabel: "AI" }));
    assert.equal(count(html, /<video/g), 2, "第三、第四镜轮到了再下载");
    assert.equal(count(html, /preload="none"/g), 2);
    assert.doesNotMatch(html, /autoplay/i);
    assert.match(html, /media="\(min-width: 641px\)"/);
    assert.ok(html.includes(LANDING_HERO_SCENES[0].phoneVideo));
    assert.match(html, pause[locale]);
  }
  /// 登录页没有手机版（窄屏不显示这一块）：只有一个来源，不带屏幕条件
  const [{ video, poster }] = LANDING_HERO_SCENES;
  const single = render("en-US", createElement(HeroReel, { scenes: [{ video, poster, label: "x" }], sceneLabel: "AI" }));
  assert.equal(count(single, /<source/g), 1);
  assert.doesNotMatch(single, /media=/);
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
      "Velvety smooth, and it doesn't shed.",
      "Flip it over: it's sherpa.",
      null,
      "Wrap up and the sofa turns into a nest.",
      "Take it home today!",
    ],
    "fr-CA": [
      "La toucher, c'est l'adopter!",
      "Poil fin, tout doux, zéro peluche.",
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
