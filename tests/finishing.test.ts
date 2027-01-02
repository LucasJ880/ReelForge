/**
 * 「画面上加什么」：字幕、右上角 Logo、片尾落款、「AI 生成」小字、发到哪里。创作页（开拍前）和成片页（做好之后免费改）用同一块。
 * 守的是：每样一个开关、打开才有细项；落款的名字先替人填好、没碰过不报错；放不下的字当场说；那一行话说的和片子带的一致。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { Finishing } from "../src/components/finishing/finishing";
import {
  CAPTION_STYLE_OPTIONS,
  captionStyleSelectValue,
  finishingProblem,
  finishingSummary,
  postTarget,
  type FinishingBrand,
  type FinishingValue,
} from "../src/components/finishing/finishing-value";
import { LOCALES } from "../src/i18n/config";
import { DEFAULT_CREATE_OPTIONS, finishingOf } from "../src/lib/create/create-draft";
import { SIGNOFF_BRAND_MAX, SIGNOFF_CTA_MAX } from "../src/lib/video-generation/brand-signoff";
import { renderApp, renderScriptStep, tagOf, textOf } from "./helpers/create-page";

const VALUE: FinishingValue = finishingOf(DEFAULT_CREATE_OPTIONS);
const BRAND: FinishingBrand = { id: "b1", name: "Kiln & Clay", brandName: "Kiln & Clay", cta: "See more on our profile", logoUrl: "https://blob.example/logo.png", logoAssetId: "logo-1", isDefault: true };

type Props = React.ComponentProps<typeof Finishing>;
function render(over: Partial<Props> = {}) {
  const changes: Partial<FinishingValue>[] = [];
  const props: Props = {
    value: VALUE,
    onChange: (patch) => void changes.push(patch),
    locale: "en-US",
    spokenLanguage: "en-CA",
    vertical: true,
    brands: [],
    shopName: "Maple & Clay Studio",
    ...over,
  };
  const element = React.createElement(Finishing, props);
  return { html: renderApp(props.locale, element), element, changes };
}

test("每样一个开关，打开了才有细项；没存过 Logo 就不摆开关，说一句去哪存", () => {
  const { html } = render({ value: { ...VALUE, captionsEnabled: false } });
  assert.match(tagOf(html, 'role="switch"'), /type="checkbox"/);
  assert.equal(html.split('role="switch"').length - 1, 3, "字幕、片尾落款、「AI 生成」小字");
  assert.doesNotMatch(html, /<select/, "字幕关着：样式和位置不摆");
  assert.doesNotMatch(html, /finishing-brand-name/, "落款关着：名字那一格不摆");
  assert.match(textOf(html), /To add your logo, first save one on the Brand page\./);
  assert.match(html, /href="\/app\/brands"/);

  const on = render({ value: { ...VALUE, signoffEnabled: true, signoffBrand: "Kiln & Clay" }, brands: [BRAND] }).html;
  assert.equal(on.split('role="switch"').length - 1, 5, "加上右上角 Logo、落款上的 Logo");
  assert.equal(on.split("<select").length - 1, 2, "字幕样式、字幕位置");
  assert.match(on, /id="finishing-brand-name"[^>]*value="Kiln & Clay"/);
});

test("落款的名字：刚打开不报错，按过按钮才说差名字；放不下的当场说；结尾那句话写着还剩多少", () => {
  const empty = { ...VALUE, signoffEnabled: true, signoffBrand: "" };
  assert.doesNotMatch(render({ value: empty }).html, /role="alert"/);
  assert.match(textOf(render({ value: empty, checked: true }).html), /The end card needs a name\./);
  assert.match(textOf(render({ value: { ...empty, signoffBrand: "N".repeat(SIGNOFF_BRAND_MAX + 1) } }).html), /This name is too long for the end card/);
  const cta = "See more on our profile today";
  const counted = render({ value: { ...empty, signoffBrand: "Norda", signoffCta: cta } }).html;
  assert.match(counted, new RegExp(`data-testid="finishing-cta-count">${cta.length} / ${SIGNOFF_CTA_MAX}<`));
  assert.equal(finishingProblem(empty), "signoff_brand");
  assert.equal(finishingProblem({ ...empty, signoffBrand: "Norda", signoffCta: "c".repeat(SIGNOFF_CTA_MAX + 1) }), "signoff_cta");
  assert.equal(finishingProblem({ ...empty, signoffEnabled: false }), null, "关着就不查");
});

test("打开落款时名字还空着：先填存好的品牌，没有就填店名；已经写了的不动", () => {
  const source = readFileSync("src/components/finishing/finishing.tsx", "utf8");
  assert.match(
    source,
    /// 2027-01-02：填的是选定的那个品牌（chosenBrand），不再一律是排第一的
    /signoffEnabled && !value\.signoffBrand\.trim\(\)\s+\? \{ signoffBrand: brand\?\.brandName \?\? shopName, signoffCta: value\.signoffCta \|\| \(brand\?\.cta \?\? ""\) \}/,
  );
  /// 存了不止一个品牌才摆「品牌」那一格；落款的名字和哪个品牌一样，它就停在哪个上
  const second = { ...BRAND, id: "b2", name: "Second shop", brandName: "Second", isDefault: false };
  const value = { ...VALUE, signoffEnabled: true, signoffBrand: "Second" };
  assert.doesNotMatch(render({ value, brands: [BRAND] }).html, /data-testid="finishing-brand"/);
  assert.match(render({ value, brands: [BRAND, second] }).html, /<option value="b2" selected="">Second shop<\/option>/);
});

test("「发到哪里」只在中文界面或普通话的片子里问，而且只有竖屏；发抖音的一定带「AI 生成」小字", () => {
  assert.doesNotMatch(render().html, /data-testid="post-target"/);
  assert.doesNotMatch(render({ locale: "fr-CA", spokenLanguage: "fr-CA" }).html, /data-testid="post-target"/);
  assert.match(render({ locale: "zh-CN", spokenLanguage: "en-CA" }).html, /data-testid="post-target"/);
  assert.match(render({ spokenLanguage: "zh-CN" }).html, /data-testid="post-target"/);
  assert.doesNotMatch(render({ locale: "zh-CN", vertical: false }).html, /data-testid="post-target"/);
  const douyin = render({ locale: "zh-CN", spokenLanguage: "zh-CN", value: { ...VALUE, platform: "douyin" } }).html;
  assert.match(douyin, /发抖音一定要带，已经打开。/);
  assert.deepEqual(postTarget({ platform: "douyin", aiLabel: false }, true), { platform: "douyin", aiLabel: true });
  assert.deepEqual(postTarget({ platform: "douyin", aiLabel: false }, false), { platform: null, aiLabel: false });
});

test("视频做好之后「AI 生成」小字改不了：不摆开关，只说这条带没带", () => {
  const carried = render({ aiLabel: "carried" }).html;
  assert.equal(carried.split('role="switch"').length - 1, 2);
  assert.match(textOf(carried), /This video carries the “AI-generated” label in the picture\./);
  assert.match(textOf(render({ aiLabel: "absent" }).html), /has no “AI-generated” label in the picture, and one can’t be added now/);
});

test("那一行话：这条片会带上什么，三种语言；没有 Logo 就不说带 Logo", () => {
  const all = { ...VALUE, cornerLogo: true, signoffEnabled: true, signoffBrand: "Kiln & Clay", aiLabel: true };
  assert.equal(finishingSummary(all, { hasLogo: true, vertical: true }, "en-US"), "Captions · logo · end card: Kiln & Clay · “AI-generated” label");
  assert.equal(finishingSummary(all, { hasLogo: false, vertical: true }, "en-US"), "Captions · end card: Kiln & Clay · “AI-generated” label");
  assert.equal(finishingSummary(all, { hasLogo: true, vertical: true }, "zh-CN"), "字幕 · Logo · 片尾落款：Kiln & Clay · 「AI 生成」小字");
  assert.equal(finishingSummary({ ...VALUE, signoffEnabled: true }, { hasLogo: false, vertical: true }, "fr-CA"), "Sous-titres · carte de fin");
  for (const locale of LOCALES) {
    const nothing = finishingSummary({ ...VALUE, captionsEnabled: false }, { hasLogo: true, vertical: true }, locale);
    assert.ok(nothing.length > 0 && !nothing.includes("·"), locale);
  }
});

test("字幕样式只列两档：没有逐词时间戳，旧值 karaoke / word_by_word 折叠到「醒目描边」", () => {
  assert.deepEqual(CAPTION_STYLE_OPTIONS.map((option) => option.value), ["word_by_word", "plain"]);
  assert.equal(captionStyleSelectValue("word_by_word"), "word_by_word");
  assert.equal(captionStyleSelectValue("karaoke"), "word_by_word");
  assert.equal(captionStyleSelectValue("plain"), "plain");
  assert.ok(
    CAPTION_STYLE_OPTIONS.every((option) => !/逐词强调|跟读高亮|Word by word|Mot par mot|Karaok[eé]/i.test(Object.values(option.name).join(" "))),
    "不许诺逐词高亮",
  );
});

test("脚本写好之后：画面上加什么就在最后那颗按钮前面，一直能改；改画面的那几项（风格、开头、尺寸、口播稿）不再摆", () => {
  const html = renderScriptStep({}, { content: { prompt: "软软的盖毯", photos: [], options: { ...DEFAULT_CREATE_OPTIONS, signoffEnabled: true, signoffBrand: "Norda" }, spokenLanguage: "zh-CN" }, brands: [BRAND] });
  for (const kept of ["finishing-captions", "finishing-corner-logo", "finishing-ai-label", "finishing-end-card", "finishing-brand-name", "finishing-closing-line", "finishing-end-card-logo"]) {
    assert.ok(html.includes(kept), kept);
  }
  /// 开关都摆在眼前，旁边是照着开关画出来的画面：这里不再用一行字重复一遍（那行字在最底下那一条里）
  assert.doesNotMatch(html, /data-testid="finishing-summary"/);
  assert.match(html, /<h2 id="create-finishing-title"[^>]*>画面上加什么</);
  for (const gone of ["create-style", "hook-angles", "own-lines", "open-size"]) assert.ok(!html.includes(gone), gone);
  const finishing = html.slice(html.indexOf('data-testid="create-finishing"'));
  assert.doesNotMatch(finishing, /disabled=""/, "一样都没锁");
  assert.match(renderScriptStep({}, { locked: true }).slice(html.indexOf('data-testid="create-finishing"')), /disabled=""/, "只在提交途中锁");
  /// 改这些只动表单，碰不到那份脚本
  assert.doesNotMatch(readFileSync("src/components/video-generation/use-create-form.ts", "utf8"), /storyboard|useStoryboardRound|setRun/i);
});

test("口播、字幕用哪种语言跟着选定的台词语言，不拿界面语言代替；脚本写好之后以脚本为准", () => {
  assert.doesNotMatch(readFileSync("src/lib/create/creation-request.ts", "utf8"), /locale/i, "拼请求的地方根本看不到界面语言");
  assert.match(
    readFileSync("src/components/video-generation/use-create-form.ts", "utf8"),
    /const spokenLanguage = options\.spokenLanguage \?\? lastLanguage \?\? guessSpokenLanguage\(prompt, locale\);/,
  );
  assert.match(
    readFileSync("src/components/video-generation/create-studio.tsx", "utf8"),
    /spokenLanguage: run\?\.director\?\.spokenLanguage \?\? form\.spokenLanguage,/,
  );
});

test("「AI 生成」小字的说明：先说平台自己的开关、成片页会告诉你在哪里，再说这个开关多加什么、开不开都行、之后改不了；缺省关着", () => {
  const hints = {
    "en-US": "TikTok, Instagram and YouTube ask you to turn on their own AI setting when you post; the video’s page shows you where. This switch also puts a small “AI-generated” line in the top-left corner of the picture. It’s optional, and it can’t be changed once the video is made.",
    "fr-CA": "Au moment de publier, TikTok, Instagram et YouTube vous demandent d’activer leur propre mention IA; la page de la vidéo vous montre où. Cette option ajoute aussi une petite ligne «\u00a0Généré par IA\u00a0» en haut à gauche de l’image. Elle est facultative et ne se change plus une fois la vidéo créée.",
    "zh-CN": "发的时候，TikTok、Instagram、YouTube 都会让你打开它们自己的 AI 标签，视频页上会告诉你在哪里开。打开这个开关，画面左上角还会多一行「AI 生成」小字。可开可不开，视频做好之后就改不了了。",
  } as const;
  for (const locale of LOCALES) assert.ok(textOf(render({ locale }).html).replaceAll("\u00a0", " ").includes(hints[locale].replaceAll("\u00a0", " ")), locale);
  assert.doesNotMatch(tagOf(render().html, 'data-testid="finishing-ai-label"'), / checked=""/);
});

test("片子念的不是界面这种语言：结尾那句话下面说一句「照原样显示，用那种语言写」；同一种语言不说", () => {
  const on = { ...VALUE, signoffEnabled: true, signoffBrand: "Kiln & Clay" };
  const note = (over: Partial<Props>) => /<p id="finishing-closing-line-note"[^>]*>([^<]*)<\/p>/u.exec(render({ value: on, ...over }).html)?.[1] ?? null;
  assert.equal(note({ locale: "fr-CA", spokenLanguage: "en-CA" }), "Cette phrase s’affiche telle quelle. Écrivez-la en anglais pour cette vidéo.");
  assert.equal(note({ locale: "en-US", spokenLanguage: "fr-CA" }), "This line is shown as you write it. Write it in French for this video.");
  assert.equal(note({ locale: "zh-CN", spokenLanguage: "en-CA" }), "这句话会照原样显示。这条视频说英语，这里也用英语写。");
  for (const [locale, spokenLanguage] of [["en-US", "en-CA"], ["fr-CA", "fr-CA"], ["zh-CN", "zh-CN"]] as const) assert.equal(note({ locale, spokenLanguage }), null, locale);
  /// 脚本里最后一句写不下「去哪里买」时指到这一块：它有 id，焦点接得住
  assert.match(render().html, /<div id="finishing-end-card" tabindex="-1"/u);
});
