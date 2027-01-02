import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { BRAND_END_CARD_ENTRY_ENABLED } from "../src/lib/brand/brand-end-card-policy";
import { LOCALES } from "../src/i18n/config";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { filmRequest } from "../src/lib/create/creation-request";
import { guideArticles } from "../src/lib/guide/guide-articles";
import { PHOTO, renderCreatePage, textOf } from "./helpers/create-page";

/**
 * 2026-10-28 商品主体轮 P0：品牌尾卡和整条片子脱节（CEO 拍保温杯，片尾冒出窗帘厂尾卡），入口 A 级下线。
 * 守住三件事：创作页默认干净视频且那一步不渲染、成品库不再给封装入口、任何对外文案不再承诺品牌尾卡。
 */

const END_CARD_PROMISE =
  /品牌片尾|品牌尾卡|结尾的联系卡|brand end card|contact card at the end|carte de coordonnées/i;

test("尾卡入口关着：创作页默认干净视频，那一步与摘要行都不渲染", async () => {
  assert.equal(BRAND_END_CARD_ENTRY_ENABLED, false);
  const studio = await readFile("src/components/video-generation/create-studio.tsx", "utf8");
  /// 2027-01-02：重做的创作页没有把那一步接回来（brand-end-card-field.tsx 还留着，等单独的删除 PR）；提交时一律不带品牌包
  assert.doesNotMatch(studio, /BrandEndCardField|endCardPackageId/);
  assert.match(studio, /filmRequest\(content, \{ logoAssetId: logo\?\.assetId \?\? null, endCardPackage: null \}\)/);
  for (const locale of LOCALES) {
    const html = renderCreatePage(locale);
    assert.ok(html.includes('data-testid="create-form"'), "表单渲染出来了");
    assert.ok(!html.includes('data-testid="streamlined-brand-package"'), locale);
    assert.doesNotMatch(textOf(html), new RegExp(`${END_CARD_PROMISE.source}|联系方式帧|contact end frame|branded[ -]ending`, "iu"), locale);
  }
  /// 没选品牌包 = 干净视频
  const clean = filmRequest(
    { prompt: "婴儿纱布口水巾，三条一包。", photos: [PHOTO], options: DEFAULT_CREATE_OPTIONS, spokenLanguage: "zh-CN" },
    { logoAssetId: "logo-1", endCardPackage: null },
  );
  assert.equal(clean.selectedBrandEndingMode, "none");
});

test("成品库：不再给封装入口，以前封装过的成片照旧能下载", async () => {
  const library = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  /// 2027-01-02：封装按钮连同入口一起拿掉；封装过的那一版在那一格的菜单里照旧能下
  assert.doesNotMatch(library, /BrandPackageButton|brandPackageId/);
  assert.match(library, /branded: row\.brandedVideoUrl && !row\.isShowcase \? getCustomerDownloadUrl\(row\.brandedVideoUrl\) : null,/);
  const wall = await readFile("src/components/library/finished-wall.tsx", "utf8");
  assert.match(wall, /\{tile\.branded \? \(\s*<DropdownMenuItem render=\{<a href=\{tile\.branded\} download=\{`\$\{fileName\}-brand\.mp4`\} \/>\}/);
});

test("对外文案不再承诺品牌尾卡：首页、登录页、使用指南的上手篇", async () => {
  const [growth, platform] = await Promise.all([
    readFile("src/i18n/growth-copy.ts", "utf8"),
    readFile("src/i18n/platform-copy.ts", "utf8"),
  ]);
  assert.doesNotMatch(growth, END_CARD_PROMISE);
  assert.doesNotMatch(platform, END_CARD_PROMISE);
  const facts = { videos: 3, scripts: 10, filming: 6, frames: 2, redraws: 3, framesPerDay: 20, photosUsed: 6, keepDays: 14 };
  for (const locale of LOCALES) {
    const guide = guideArticles(locale, facts);
    assert.doesNotMatch(JSON.stringify(guide), END_CARD_PROMISE, locale);
    /// 品牌那一题讲的是片尾落款和角上的 Logo（叠在画面上的那两样），去的是存它们的那一页
    assert.equal(guide.find((article) => article.slug === "brand")?.action?.href, "/app/brands");
  }
});
