import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { SignoffPreview } from "../src/components/brand/signoff-preview";
import { SIGNOFF_BRAND_MAX, SIGNOFF_CTA_MAX, signoffGeometry, signoffTextLimit } from "../src/lib/video-generation/brand-signoff";
import { FONT_LINE_HEIGHT_EM } from "../src/lib/video-generation/burned-text";

/**
 * 2026-11-10：品牌页原来只有两列输入框，填完不知道成片上长什么样。
 * 预览按合成器同一套版式画（同一个 signoffGeometry），并如实标注哪些字段会进视频。
 */
const copy = {
  title: "片尾落款预览",
  hint: "示意",
  scene: "最后一个镜头",
  empty: "先填品牌名",
  tooLong: { brand: "品牌名最多 {n} 个字", cta: "行动指引最多 {n} 个字" },
};
const render = (props: { brandName: string; cta: string; logoUrl: string }) =>
  renderToStaticMarkup(createElement(SignoffPreview, { ...props, copy }));

test("预览跟着品牌名、行动指引、Logo 变；没填品牌名就不画落款", () => {
  const empty = render({ brandName: "  ", cta: "免费上门量尺", logoUrl: "" });
  assert.match(empty, /先填品牌名/);
  assert.doesNotMatch(empty, /免费上门量尺/, "没有品牌名时成片不落款，预览也不画");

  const full = render({ brandName: "NORDA 窗饰", cta: "免费上门量尺", logoUrl: "https://example.test/logo.png" });
  assert.match(full, /NORDA 窗饰/);
  assert.match(full, /免费上门量尺/);
  assert.match(full, /src="https:\/\/example\.test\/logo\.png"/);
  assert.match(full, /示意/);

  const noCta = render({ brandName: "NORDA", cta: "", logoUrl: "" });
  assert.match(noCta, /NORDA/);
  assert.doesNotMatch(noCta, /<img/);
});

test("位置和字号用合成器同一套版式，不另起一套数字", () => {
  const html = render({ brandName: "NORDA", cta: "", logoUrl: "" });
  /// 2026-12-31 有意改：落款占底部字幕的位置、避开按钮列，所以不再居中；断行与字号也由 signoffGeometry 给
  const geometry = signoffGeometry({ width: 1080, height: 1920, brandName: "NORDA" });
  assert.ok(html.includes(`bottom:${((1 - (geometry.y + geometry.padding) / 1920) * 100).toFixed(2)}%`), "底板底边按 signoffGeometry 的 y");
  assert.ok(html.includes(`left:${((geometry.x / 1080) * 100).toFixed(2)}%`), "中线按 signoffGeometry 的 x");
  assert.ok(html.includes(`font-size:${((geometry.brand.fontSize / FONT_LINE_HEIGHT_EM / 1080) * 100).toFixed(2)}cqw`), "字号按 signoffGeometry 的品牌行");
  assert.match(render({ brandName: "Maple & Main Home Goods Co.", cta: "", logoUrl: "" }), /Maple &amp; Main\nHome Goods Co\./, "折行和成片一样");
  const source = readFileSync("src/components/brand/signoff-preview.tsx", "utf8");
  assert.match(source, /signoffGeometry\(\{ \.\.\.FRAME, brandName: brand, cta: action \}\)/);
  assert.match(source, /signoffLogoGeometry\(\{ \.\.\.FRAME, text \}\)/);
  assert.match(source, /useLogoPlate\(logoUrl\)/, "底板是白是深，和合成同一条规则（signoffLogoPlate）");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b|rgb\(/, "颜色只用 token");
});

/// 2027-01-01：原来只说「会被截掉」，已经不对——创作页根本收不下超长的字。现在说清是哪一行、最多几个字
test("超过落款字数上限：只画得下的部分，并写明是哪一行、最多几个字；中文和外文各按各的上限", () => {
  const shown = (brandName: string) => {
    const html = render({ brandName, cta: "", logoUrl: "" });
    return {
      characters: Array.from(html).filter((character) => character === brandName[0]).length,
      limit: Number(/品牌名最多 (\d+) 个字/.exec(html)?.[1] ?? 0),
    };
  };
  const chinese = signoffTextLimit("brand", "超");
  assert.deepEqual(shown("超".repeat(chinese + 6)), { characters: chinese, limit: chinese });
  assert.deepEqual(shown("超".repeat(chinese)), { characters: chinese, limit: 0 });
  assert.deepEqual(shown("Ö".repeat(SIGNOFF_BRAND_MAX + 6)), { characters: SIGNOFF_BRAND_MAX, limit: SIGNOFF_BRAND_MAX });

  const longLine = render({ brandName: "NORDA", cta: "a".repeat(SIGNOFF_CTA_MAX + 1), logoUrl: "" });
  assert.match(longLine, new RegExp(`行动指引最多 ${SIGNOFF_CTA_MAX} 个字`));
  assert.doesNotMatch(longLine, /品牌名最多/);
});

test("品牌表单：预览吃的是正在填的草稿；如实写明哪些字段会进视频", () => {
  const manager = readFileSync("src/components/brand/brand-package-manager.tsx", "utf8");
  assert.match(manager, /<SignoffPreview brandName=\{draft\.brandName\} cta=\{draft\.cta\} logoUrl=\{draft\.logoUrl\} copy=\{copy\.preview\} \/>/);
  assert.match(manager, /data-testid="brand-fields-usage"/);
  assert.match(manager, /口号、联系方式、网站和片尾图片目前只是存着/);
  assert.doesNotMatch(manager, /每条视频都能直接套用/);
});
