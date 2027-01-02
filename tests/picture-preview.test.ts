import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { finishingSummary, postTarget, type FinishingValue } from "../src/components/finishing/finishing-value";
import { CORNER_MARK, PicturePreview, pictureMarks, type PictureShape } from "../src/components/finishing/picture-preview";
import { aiBadgeGeometry, aiBadgeText, renderAiBadgeAss } from "../src/lib/compliance/ai-generated-badge";
import { planCaptionCues, renderAssCaptions } from "../src/lib/video-generation/audio-post-production";
import { renderSignoffAss, signoffGeometry, signoffLogoGeometry } from "../src/lib/video-generation/brand-signoff";
import { FONT_LINE_HEIGHT_EM } from "../src/lib/video-generation/burned-text";
import { cornerLogoGeometry, topCornersBottom } from "../src/lib/video-generation/corner-logo";
import { cornerLogoFilter } from "../src/lib/video-generation/director-plan";
import type { SpokenLanguage } from "../src/lib/video-generation/spoken-language";

/**
 * 开拍前的那两幅预览画的必须就是成片：位置、字号、断行拿合成器自己写出来的 ASS 和滤镜串来对，不拿预览自己的算法对自己。
 * 真做一条片、逐块量像素的对照在 tmp/preview/（film.ts → shot.mjs → compare.ts）。
 */
const FRAME: Record<PictureShape, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};
const LINES: Record<SpokenLanguage, string> = {
  "en-CA": "Cold feet every single night? This wool blanket is woven in Ontario.",
  "fr-CA": "Seulement 129,99 $ cette semaine : 25 % de rabais sur « Érable et Mousse ».",
  "zh-CN": "每天晚上脚都是冰的？这条羊毛毯在安大略省织成，本周只要129.99加元。",
};
const OFF: FinishingValue = {
  captionsEnabled: false, captionStyle: "word_by_word", captionPosition: "bottom", cornerLogo: false,
  signoffEnabled: false, signoffBrand: "", signoffCta: "", signoffLogo: false, aiLabel: false, platform: null,
};
const SHAPES = Object.keys(FRAME) as PictureShape[];
const LANGUAGES = Object.keys(LINES) as SpokenLanguage[];
const PLATFORMS = [null, "douyin"] as const;

const render = (props: { aspectRatio: PictureShape; spokenLanguage: SpokenLanguage; value: FinishingValue; picture?: string | null; logoUrl?: string | null }) =>
  renderToStaticMarkup(
    createElement(PicturePreview, { picture: "https://example.test/opening.jpg", line: LINES[props.spokenLanguage], logoUrl: null, locale: "en-US", ...props }),
  );
const cq = (px: number, width: number) => `${((px / width) * 100).toFixed(3)}cqw`;
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("'", "&#x27;").replaceAll('"', "&quot;");
/** 样式那一行按 ASS 规定的先后数格子取（不经过预览自己的读法）。 */
const styleCells = (ass: string) => /^Style: (.*)$/mu.exec(ass)![1].split(",");

test("字幕：三种画幅 × 三种语言 × 抖音 × 三个位置 × 两种样式，预览里的字号、落点、断行就是合成器写进 ASS 的那一份", () => {
  let checked = 0;
  for (const aspectRatio of SHAPES) for (const spokenLanguage of LANGUAGES) for (const platform of PLATFORMS)
    for (const captionPosition of ["bottom", "center", "top"] as const) for (const captionStyle of ["word_by_word", "plain"] as const) {
      const value = { ...OFF, captionsEnabled: true, captionPosition, captionStyle, platform };
      const target = postTarget(value, aspectRatio === "9:16");
      const { width, height } = FRAME[aspectRatio];
      const badge = target.aiLabel ? { width, height, platform: target.platform, text: aiBadgeText({ platform: target.platform, language: spokenLanguage }) } : null;
      const [cue] = planCaptionCues({ script: LINES[spokenLanguage], language: spokenLanguage, segments: [], captionSpanSec: 60 }).cues;
      const ass = renderAssCaptions([cue], {
        aspectRatio, position: captionPosition, style: captionStyle, platform: target.platform,
        topInset: topCornersBottom({ badge, cornerLogoAspect: null, width, height }),
      });
      const cells = styleCells(ass);
      const [fontSize, bold, outline, marginL, marginR, marginV] = [cells[2], cells[7], cells[16], cells[19], cells[20], cells[21]].map(Number);
      const [, shrunk, text] = /^Dialogue: (?:[^,]*,){9}(?:\{\\fs(\d+)\})?(.*)$/mu.exec(ass)!;
      const label = `${aspectRatio} ${spokenLanguage} ${platform ?? "any"} ${captionPosition} ${captionStyle}`;
      const html = render({ aspectRatio, spokenLanguage, value });

      assert.ok(html.includes(`>${escaped(text.replaceAll("\\N", "\n"))}</span>`), `${label}: 断行和成片一样`);
      assert.ok(html.includes(`font-size:${cq(Number(shrunk ?? fontSize) / FONT_LINE_HEIGHT_EM, width)}`), `${label}: 字号`);
      assert.ok(html.includes(`left:${cq((marginL + width - marginR) / 2, width)}`), `${label}: 中线让开按钮列`);
      const vertical = { bottom: `bottom:${cq(marginV, width)}`, top: `top:${cq(marginV, width)}`, center: "top:50%" }[captionPosition];
      assert.ok(html.includes(`${vertical};translate:-50% ${captionPosition === "center" ? "-50%" : "0"}`), `${label}: 上下的落点`);
      assert.ok(html.includes(`-webkit-text-stroke:${cq(outline * 2, width)}`), `${label}: 描边`);
      assert.ok(html.includes(`font-weight:${bold ? 700 : 400}`), `${label}: 粗细`);
      assert.equal((html.match(/<figure/gu) ?? []).length, 1, `${label}: 没开落款只有一幅`);
      checked += 1;
    }
  assert.equal(checked, 108);
});

test("「AI 生成」小字：落点、字号、底板读自合成器的 ASS；抖音恒带、写中文；顶部字幕排到它下面", () => {
  for (const aspectRatio of SHAPES) for (const spokenLanguage of LANGUAGES) for (const platform of PLATFORMS) {
    const value = { ...OFF, aiLabel: true, platform, captionsEnabled: true, captionPosition: "top" as const };
    const target = postTarget(value, aspectRatio === "9:16");
    const { width, height } = FRAME[aspectRatio];
    const text = aiBadgeText({ platform: target.platform, language: spokenLanguage });
    const geometry = aiBadgeGeometry({ width, height, platform: target.platform, text });
    const html = render({ aspectRatio, spokenLanguage, value });
    assert.ok(
      html.includes(`left:${cq(geometry.x - geometry.padding, width)};top:${cq(geometry.y - geometry.padding, width)};padding:${cq(geometry.padding, width)}`),
      `${aspectRatio} ${spokenLanguage} ${platform}: 底板的左上角和内边距`,
    );
    assert.ok(html.includes(`font-size:${cq(geometry.fontSize / FONT_LINE_HEIGHT_EM, width)}`));
    assert.ok(html.includes(`>${text}</span>`));
    if (target.platform === "douyin") assert.equal(text, "AI生成");

    const marks = pictureMarks({ aspectRatio, line: LINES[spokenLanguage], spokenLanguage, value, cornerLogoAspect: 3 });
    const inset = topCornersBottom({ badge: { width, height, platform: target.platform, text }, cornerLogoAspect: 3, width, height });
    const plain = Number(styleCells(renderAssCaptions([], { aspectRatio, position: "top", style: "word_by_word", platform: target.platform }))[21]);
    assert.equal(marks.caption?.marginV, Math.max(inset, plain), "顶部字幕排到小字和 Logo 的下面");
    assert.ok(inset > plain || aspectRatio === "9:16", "横片和方片上这两样确实比字幕的上边距低");
  }
  assert.doesNotMatch(render({ aspectRatio: "9:16", spokenLanguage: "en-CA", value: OFF }), /AI-generated/);
  assert.match(render({ aspectRatio: "9:16", spokenLanguage: "en-CA", value: { ...OFF, platform: "douyin" } }), />AI生成</u, "发抖音的不用勾也带");
  assert.doesNotMatch(render({ aspectRatio: "16:9", spokenLanguage: "zh-CN", value: { ...OFF, platform: "douyin" } }), /AI生成/u, "横片不分平台");
});

test("预览只读 ASS 的透明度：字幕和小字在文件里确实是白字、黑边、黑底板；描边垫着阴影，所以比单看描边的透明度黑", () => {
  const captions = styleCells(renderAssCaptions([], { aspectRatio: "9:16", position: "bottom", style: "word_by_word" }));
  assert.deepEqual([captions[3], captions[5].slice(4), captions[6].slice(4), captions[15], captions[17]], ["&H00FFFFFF", "000000", "000000", "1", "1"]);
  const badge = styleCells(renderAiBadgeAss({ width: 1080, height: 1920 }));
  assert.deepEqual([badge[3], badge[5].slice(4), badge[15], badge[17]], ["&H00FFFFFF", "000000", "3", "0"]);

  const html = render({ aspectRatio: "9:16", spokenLanguage: "en-CA", value: { ...OFF, captionsEnabled: true, aiLabel: true } });
  const ink = (colour: string) => Number.parseInt(colour.slice(2, 4), 16) / 255;
  /// 只按描边的透明度画是 44% 的灰边，成片里是接近全黑的一圈（2027-01-02 对着真片看出来的）
  assert.ok(html.includes(`black ${Math.round((1 - ink(captions[5]) * ink(captions[6])) * 100)}%, transparent);paint-order:stroke fill`));
  assert.ok(html.includes(`background:color-mix(in srgb, black ${Math.round((1 - ink(badge[5])) * 100)}%, transparent)`));
});

test("片尾落款：开了才有第二幅；版式就是合成器写进落款 ASS 的那一份，字幕不在这一幅里，小字还在", () => {
  for (const aspectRatio of SHAPES) for (const platform of PLATFORMS) {
    const value = { ...OFF, captionsEnabled: true, aiLabel: true, platform, signoffEnabled: true, signoffBrand: "Maple & Main Home Goods Co.", signoffCta: "Order today at maple-and-main.ca" };
    const target = postTarget(value, aspectRatio === "9:16");
    const { width, height } = FRAME[aspectRatio];
    const geometry = signoffGeometry({ width, height, platform: target.platform, brandName: value.signoffBrand, cta: value.signoffCta });
    const ass = renderSignoffAss({ width, height, geometry, startSec: 12, endSec: 15 });
    const [, x, y, brand, ctaSize, cta] = /\\pos\((\d+),(\d+)\)[^}]*\}\{\\b1\}(.*)\{\\b0\}\\N\{\\fs(\d+)\}(.*)$/mu.exec(ass)!;
    const cells = styleCells(ass);
    const html = render({ aspectRatio, spokenLanguage: "en-CA", value, logoUrl: "https://example.test/logo.png" });
    const [playing, ending] = html.split("<figure").slice(1);
    const label = `${aspectRatio} ${platform ?? "any"}`;

    assert.ok(ending.includes(`left:${cq(Number(x), width)};bottom:${cq(height - Number(y) - Number(cells[17]), width)};padding:${cq(Number(cells[17]), width)}`), `${label}: 底板`);
    assert.ok(ending.includes(`font-size:${cq(Number(cells[2]) / FONT_LINE_HEIGHT_EM, width)}`) && ending.includes(`font-size:${cq(Number(ctaSize) / FONT_LINE_HEIGHT_EM, width)}`), `${label}: 两行的字号`);
    assert.ok(ending.includes(`>${escaped(brand.replaceAll("\\N", "\n"))}</span>`) && ending.includes(`>${escaped(cta.replaceAll("\\N", "\n"))}</span>`), `${label}: 断行`);
    assert.doesNotMatch(ending, /Cold feet/u, "落款出来时字幕已经收掉");
    assert.match(playing, /Cold feet/u);
    assert.doesNotMatch(playing, /Maple/u);
    assert.equal(html.split(target.platform === "douyin" ? ">AI生成<" : ">AI-generated<").length, 3, "小字从头挂到尾，两幅都有");
    assert.doesNotMatch(ending, /<img[^>]*logo\.png/u, "没开「名字上方带 Logo」就不画");

    const logo = signoffLogoGeometry({ width, height, text: geometry });
    const withLogo = render({ aspectRatio, spokenLanguage: "en-CA", value: { ...value, signoffLogo: true }, logoUrl: "https://example.test/logo.png" });
    assert.ok(withLogo.includes(`left:${cq(logo.centreX, width)};bottom:${cq(height - logo.bottomY, width)};padding:${cq(logo.pad, width)}`), `${label}: Logo 的底板`);
    assert.ok(withLogo.includes(`max-width:${cq(logo.maxWidth, width)};max-height:${cq(logo.maxHeight, width)}`));
  }
  const unnamed = render({ aspectRatio: "9:16", spokenLanguage: "en-CA", value: { ...OFF, signoffEnabled: true, signoffBrand: "  " } });
  assert.equal((unnamed.match(/<figure/gu) ?? []).length, 1, "没有画得出来的名字，成片不落款，预览也没有第二幅");
});

test("右上角 Logo：大小和落点是合成器叠图用的那一个；染色的几个数和滤镜串里的一样", () => {
  for (const aspectRatio of SHAPES) for (const aspect of [0.5, 1, 1.6, 16 / 9, 2, 3]) {
    const { width, height } = FRAME[aspectRatio];
    const geometry = cornerLogoGeometry(width, height, "top-right", aspect);
    assert.ok(Math.abs(geometry.logoWidth / geometry.logoHeight / aspect - 1) < 0.03, `${aspectRatio} ${aspect}: 预览和成片都不把 Logo 拉扁`);
    const marks = pictureMarks({ aspectRatio, line: null, spokenLanguage: "en-CA", value: { ...OFF, cornerLogo: true }, cornerLogoAspect: aspect });
    assert.deepEqual(marks.cornerLogo, geometry);
    const pad = 16;
    const luma = cornerLogoFilter({ geometry, tone: "light", mask: "luma" });
    assert.ok(luma.includes(`scale=${geometry.logoWidth}:${geometry.logoHeight}:`) && luma.includes(`[lmark]overlay=x=${geometry.x - pad}:y=${geometry.y - pad}:`), "滤镜先垫 16 像素的边再叠：图本身落在 x, y");
    assert.ok(luma.includes(`clip(val*${CORNER_MARK.lumaGain},0,255)`) && luma.includes(`lutyuv=y='val*${CORNER_MARK.opacity}'`) && luma.includes("color=c=0xFFFFFF"));
    assert.ok(luma.includes(`gblur=sigma=${CORNER_MARK.edgeBlur},lutyuv=y='clip(val*${CORNER_MARK.edgeOpacity},0,255)'`) && luma.includes("color=c=0x000000"));
    assert.ok(luma.includes(`[ledge]overlay=x=${geometry.x - pad}:y=${geometry.y - pad + CORNER_MARK.edgeDrop}:`));
  }
  assert.equal(pictureMarks({ aspectRatio: "9:16", line: null, spokenLanguage: "en-CA", value: OFF, cornerLogoAspect: null }).cornerLogo, null);
});

test("没有画面时是一块空的深色底；读屏只听一句开着哪几样，两幅画本身不念", () => {
  const value = { ...OFF, captionsEnabled: true, signoffEnabled: true, signoffBrand: "Kiln & Clay" };
  const html = render({ aspectRatio: "1:1", spokenLanguage: "en-CA", value, picture: null });
  assert.doesNotMatch(html, /<img/u);
  assert.match(html, /bg-stage/u);
  assert.ok(html.includes(`<p class="sr-only">${escaped(finishingSummary(value, { hasLogo: false, vertical: false }, "en-US"))}</p>`));
  assert.match(html, /<\/p><div[^>]*aria-hidden="true"/u);
  assert.match(html, />While it plays<\/figcaption>/u);
  assert.match(html, />The last two seconds<\/figcaption>/u);
  assert.match(render({ aspectRatio: "9:16", spokenLanguage: "en-CA", value }), /<img alt=""[^>]* src="https:\/\/example\.test\/opening\.jpg"/u);
  assert.equal(pictureMarks({ aspectRatio: "9:16", line: "  ", spokenLanguage: "en-CA", value, cornerLogoAspect: null }).caption, null, "还没有台词就不画字幕");
});
