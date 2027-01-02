import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LOCALES, type Locale } from "@/i18n/config";
import { quoted } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { QUOTA_LIMITS, STORYBOARD_ROUNDS_PER_MONTH, TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY } from "@/lib/config/quota-tiers";
import { contactAffiliateNote } from "@/lib/config/contact";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { PRODUCT_IMAGES_USED } from "@/lib/create/product-photo";
import { db } from "@/lib/db";
import { GUIDE_GROUPS, GUIDE_PAGE_COPY, guideArticle, guideArticles, type GuideFacts } from "@/lib/guide/guide-articles";
import { guideFacts } from "@/lib/guide/guide-facts";
import { DIRECTOR_OPENING_CANDIDATES } from "@/lib/video-generation/director-line";
import { DIRECTOR_STYLE_GROUPS } from "@/lib/video-generation/director-line-policy";
import { STORYBOARD_FRAME_MAX_REGENERATIONS } from "@/lib/video-generation/storyboard-frame-inputs";

/**
 * 指南是一题一页的问答：答案在最前面，数字来自管它们的代码，点名的按钮和界面一个字不差，三种语言讲的是同一件事。
 * 界面改名、规则改数时这里会先红：指南跟着改，别只改测试。
 */

/// 故意用哪条规则里都没有的数：句子里出现的只能是传进去的这些
const ODD: GuideFacts = { videos: 71, scripts: 113, filming: 137, frames: 19, redraws: 23, framesPerDay: 47, photosUsed: 29, keepDays: 53 };
const textOf = (locale: Locale, facts: GuideFacts = ODD) => guideArticles(locale, facts).map((article) => [article.question, article.answer, ...article.more].join("\n")).join("\n");

/// 新建视频页上那两颗按钮的名字（LOOK 词表），在各自的组件里
const BUTTONS: ReadonlyArray<{ file: string; name: Record<Locale, string> }> = [
  { file: "src/components/video-generation/write-bar.tsx", name: { "en-US": "Write the script", "fr-CA": "Écrire le scénario", "zh-CN": "写脚本" } },
  { file: "src/components/video-generation/make-bar.tsx", name: { "en-US": "Make the video", "fr-CA": "Créer la vidéo", "zh-CN": "生成视频" } },
];
/// 界面上写的出片时间，指南里说的是同一个
const FILM_WAIT: Record<Locale, string> = { "en-US": "10 to 15 minutes", "fr-CA": "10 à 15\u00a0minutes", "zh-CN": "10 到 15 分钟" };

test("数字不写死在句子里：每月几条、几份脚本、重画几次……都是传进来的；读的人是哪一档就是哪一档的数", async (t) => {
  for (const locale of LOCALES) {
    const limits = [guideArticle("limits", locale, ODD)!].map((article) => [article.answer, ...article.more].join(" ")).join();
    for (const key of ["videos", "scripts", "filming", "frames", "redraws", "framesPerDay"] as const) assert.ok(limits.includes(String(ODD[key])), `${locale} limits: ${key}`);
    const all = textOf(locale);
    for (const key of ["photosUsed", "keepDays"] as const) assert.ok(all.includes(String(ODD[key])), `${locale}: ${key}`);
    /// 不是试用账号就没有「一天几张」那半句
    assert.ok(!textOf(locale, { ...ODD, framesPerDay: null }).includes(String(ODD.framesPerDay)), locale);
    /// 换一组数，除了这些数别的一个字都不变：没有哪个数是抄在句子里的
    const blank = (text: string, facts: GuideFacts) => Object.values(facts).reduce<string>((out, value) => out.replaceAll(String(value), "#"), text);
    const other: GuideFacts = { videos: 73, scripts: 127, filming: 139, frames: 17, redraws: 31, framesPerDay: 43, photosUsed: 37, keepDays: 59 };
    assert.equal(blank(textOf(locale, other), other), blank(all, ODD), locale);
  }

  const original = db.workspace.findUnique;
  t.after(() => void Object.assign(db.workspace, { findUnique: original }));
  Object.assign(db.workspace, { findUnique: async () => ({ planId: "starter", owner: { subscriptionTier: "trial" } }) });
  assert.deepEqual(await guideFacts("owner-1"), {
    videos: QUOTA_LIMITS.trial.VIDEO_DISPATCH,
    scripts: STORYBOARD_ROUNDS_PER_MONTH.trial,
    filming: QUOTA_LIMITS.trial.SEEDANCE_SEGMENT,
    frames: DIRECTOR_OPENING_CANDIDATES,
    redraws: STORYBOARD_FRAME_MAX_REGENERATIONS,
    framesPerDay: TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY,
    photosUsed: PRODUCT_IMAGES_USED,
    keepDays: 14,
  });
  Object.assign(db.workspace, { findUnique: async () => ({ planId: "studio", owner: { subscriptionTier: null } }) });
  const studio = await guideFacts("owner-1");
  assert.deepEqual([studio.videos, studio.scripts, studio.framesPerDay], [QUOTA_LIMITS.studio.VIDEO_DISPATCH, STORYBOARD_ROUNDS_PER_MONTH.studio, null]);
});

for (const locale of LOCALES) {
  test(`答案在最前面、够短；点名的按钮、等待时间、风格和开头都和界面一致（${locale}）`, () => {
    const articles = guideArticles(locale, ODD);
    for (const article of articles) {
      assert.ok(Array.from(article.answer).length <= 340, `${article.slug}：答案要两三行读完`);
      assert.ok(article.more.length >= 3 && article.more.length <= 5, article.slug);
    }
    const all = textOf(locale);
    for (const { file, name } of BUTTONS) {
      assert.ok(readFileSync(file, "utf8").replaceAll("\\u00a0", "\u00a0").includes(`"${name[locale]}"`), `页面上没有「${name[locale]}」`);
      assert.ok(all.includes(quoted(locale, name[locale])), `指南里没有「${name[locale]}」`);
    }
    assert.ok(getPlatformCopy(locale).library.waitingGenerating.includes(FILM_WAIT[locale]));
    for (const slug of ["first-video", "waiting"] as const) assert.ok(JSON.stringify(guideArticle(slug, locale, ODD)).includes(FILM_WAIT[locale]), slug);
    const style = JSON.stringify(guideArticle("style", locale, ODD));
    for (const angle of HOOK_ANGLES) assert.ok(style.includes(angle[locale].label), angle.id);
    for (const group of DIRECTOR_STYLE_GROUPS) assert.ok(style.includes(group.name[locale]), group.id);
    /// 以前说「请先别关这一页」，现在写脚本时可以走开；内部叫法和「品牌包」不上指南
    assert.doesNotMatch(all, /keep the page open|gardez la page ouverte|别关这一页|storyboard|dispatch|pipeline|Shuyu|brand kit|trousse|品牌包|故事板|额度|\bcredits?\b/iu);
    assert.doesNotMatch(all, /!|！/u);
  });
}

test("三种语言讲的是同一套：同样的题、同样的分组、同样的段数、同样能直接去的那一步", () => {
  const shape = (locale: Locale) => guideArticles(locale, ODD).map(({ slug, group, more, action }) => ({ slug, group, more: more.length, href: action?.href ?? null }));
  for (const locale of LOCALES) assert.deepEqual(shape(locale), shape("en-US"), locale);
  assert.deepEqual([...new Set(shape("en-US").map((article) => article.group))], [...GUIDE_GROUPS], "三组，照这个顺序");
  assert.equal(guideArticle("billing", "en-US", ODD), null);
});

test("首页只有分三组的问题；每一页最后都能写信，邮箱还在关联公司域名上时旁边说明，再给一条去服务状态的路", () => {
  const index = readFileSync("src/app/(platform)/app/guide/page.tsx", "utf8");
  assert.doesNotMatch(index, /<img|Tag\b|minutes|cover/u, "不摆图、标签、阅读时长");
  assert.match(index, /GUIDE_GROUPS\.map/u);
  const contact = readFileSync("src/app/(platform)/app/guide/guide-contact.tsx", "utf8");
  assert.match(contact, /contactAffiliateNote\(email, locale\)/u);
  assert.match(contact, /href="\/app\/status"/u);
  for (const page of [index, readFileSync("src/app/(platform)/app/guide/[slug]/page.tsx", "utf8")]) assert.match(page, /<GuideContact locale=\{locale\} \/>/u);
  for (const locale of LOCALES) {
    assert.ok(GUIDE_PAGE_COPY[locale].contact.includes("{email}"), locale);
    assert.ok(contactAffiliateNote("lucas@sunnyshutter.ca", locale));
    assert.equal(contactAffiliateNote("hello@aivora.ca", locale), null);
  }
});
