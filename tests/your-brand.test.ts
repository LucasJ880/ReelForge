import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { BRAND_COPY } from "../src/components/brand/brand-copy";
import { logoFileProblem, YourBrand } from "../src/components/brand/your-brand";
import { LOCALES } from "../src/i18n/config";
import type { ShopBrand } from "../src/lib/services/workspace-brand-package-service";
import { SIGNOFF_BRAND_MAX, SIGNOFF_CTA_MAX } from "../src/lib/video-generation/brand-signoff";
import { renderPage } from "./helpers/render-page";

/**
 * 「你的品牌」这一页就是表单：品牌名、结尾那句话、Logo，旁边是成片最后两秒。
 * 九位试用的人在旧页面上卡住的地方，各有一条守着。
 */
const scene = { url: "/landing/blanket-opening.jpg", own: false };
const brand = (extra: Partial<ShopBrand> = {}): ShopBrand => ({
  id: "pkg-1",
  name: "Maple & Clay",
  brandName: "Maple & Clay",
  closingLine: "Order at mapleandclay.ca",
  logo: { assetId: "logo-1", url: "https://files.test/logo.png", width: 400, height: 200 },
  isDefault: true,
  ...extra,
});
const page = (brands: ShopBrand[], locale: (typeof LOCALES)[number] = "en-US") =>
  renderPage(locale, React.createElement(YourBrand, { initialBrands: brands, shopName: "Maple & Clay Studio", scene }));
const source = readFileSync("src/components/brand/your-brand.tsx", "utf8");

test("还没存过：打开就是表单，品牌名先填上店名，预览里已经是它；Logo 写明可以先空着", () => {
  const html = page([]);
  assert.match(html, /<input[^>]*id="brand-name"[^>]*value="Maple & Clay Studio"/u);
  assert.match(html, /data-testid="brand-preview"[\s\S]*Maple & Clay Studio/u);
  assert.doesNotMatch(html, /newest video/u, "垫的是样片时不说是谁的画面");
  assert.match(html, /Optional\. You can add it later\. PNG, JPG or WebP\. If you have an SVG or PDF, export it as a PNG first\./u);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Save<\/button>/u);
  assert.doesNotMatch(html, /Remove this brand|Add another brand|Name in your list|Use this brand for new videos/u, "只有一个品牌时不摆这些");
});

test("只留视频用得上的三格：口号、联系方式、网站、片尾图片不再问；字数上限写在格子上", () => {
  const html = page([brand()]);
  assert.equal(html.match(/<input(?![^>]*type="file")[^>]*>/gu)?.length, 2, "品牌名、结尾那句话");
  assert.equal(html.match(/<input[^>]*type="file"/gu)?.length, 1, "Logo");
  assert.doesNotMatch(html, /<textarea|Slogan|Website|Contact/iu);
  assert.match(html, new RegExp(`12 / ${SIGNOFF_BRAND_MAX}`, "u"));
  assert.match(html, new RegExp(`24 / ${SIGNOFF_CTA_MAX}`, "u"));
  assert.equal(source.match(/maxLength/gu)?.length, 1, "只有列表里的名字限长；品牌名和结尾那句话贴进来不悄悄剪掉，超了在格子下面说最多几个");
  assert.match(html, /Remove this brand[\s\S]*Add another brand/u);
});

test("放不下的字当场说是哪一格、最多几个；片子画不出来的字点名", () => {
  const html = page([brand({ brandName: "M".repeat(SIGNOFF_BRAND_MAX + 1), closingLine: "See you ☺" })]);
  assert.match(html, /<input[^>]*id="brand-name"[^>]*aria-invalid="true"[^>]*aria-describedby="brand-name-problem"/u);
  assert.match(html, new RegExp(`id="brand-name-problem" role="alert"[^>]*>This name is too long for the end card\\. It can have up to ${SIGNOFF_BRAND_MAX} characters\\.`, "u"));
  assert.match(html, /Can’t be shown in the video, so it is left out:[\s\S]*☺/u);
});

test("好几个品牌：上面一排能换，表单里多出列表里的名字和「新视频用这个」", () => {
  const html = page([brand(), brand({ id: "profile-2", name: "Client: Norda", brandName: "NORDA", logo: null, isDefault: false })]);
  assert.match(html, /<nav aria-label="Your brands"[\s\S]*aria-current="true"[\s\S]*Maple & Clay[\s\S]*Used for new videos[\s\S]*Client: Norda[\s\S]*<\/nav>/u);
  assert.match(html, /Name in your list[\s\S]*Use this brand for new videos/u);
});

test("Logo 用不了，话说在 Logo 这一格里，用说 Logo 的话；说完焦点回到上传那颗按钮", async () => {
  const file = (bytes: number[], name: string, type = "") => new File([new Uint8Array(bytes)], name, { type });
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
  assert.equal(await logoFileProblem(file(png, "logo.png", "image/png")), null);
  assert.equal(await logoFileProblem(file([], "logo.png", "image/png")), "empty", "空文件不说成网络断了");
  assert.equal(await logoFileProblem(file([0, 0, 0, 0x18, ...Buffer.from("ftypheic")], "IMG_1.HEIC")), "heic");
  assert.equal(await logoFileProblem(file([...Buffer.from("<svg xmlns=")], "logo.svg", "image/svg+xml")), "type");
  for (const locale of LOCALES) {
    /// HEIC 那一句说的确实是一张 iPhone 照片，别的都不叫照片
    const others = Object.entries(BRAND_COPY[locale].logoProblems).filter(([problem]) => problem !== "heic");
    assert.doesNotMatch(others.map(([, text]) => text).join(" "), /photo|照片/iu, `${locale}：这里传的是 Logo`);
  }
  const pick = source.slice(source.indexOf("async function pickLogo"), source.indexOf("async function send"));
  assert.match(pick, /finally \{[\s\S]*reveal\(LOGO_BUTTON_ID, \{ focus: true/u);
  assert.match(source, /<p id="brand-logo-problem" role="alert"/u);
  assert.match(source, /LOGO_UNREADABLE: "unreadable", LOGO_ANIMATED: "animated", LOGO_TOO_MANY_PIXELS: "tooManyPixels"/u, "存的时候才查出来的毛病也说在这一格");
  assert.equal(BRAND_COPY["en-US"].logoProblems.tooManyPixels, "This picture is too large. Export it at 4000 px or smaller.");
});

test("存好了说清它管什么、给一颗「新建视频」；有没存的改动，换品牌、撤回之前先问；移除先问", () => {
  /// 手机上「保存」下面就是底栏：那句话和它旁边的按钮一出来就整块滚进视野
  assert.match(source, /\{notice \? \(\s+<div ref=\{bringIntoView\}/u);
  assert.match(source, /setNotice\(\{ tone: "done", text: copy\.saved, offerNewVideo: true \}\)/u);
  /// 从一份开着的脚本过来存 Logo 的（地址里带着它）：存好了回到那份脚本，不是开一张空白的新表
  assert.match(source, /<Link href=\{scriptId \? `\/app\/create\?resume=\$\{encodeURIComponent\(scriptId\)\}` : "\/app\/create"\}[^>]*>\s+\{scriptId \? copy\.backToScript : copy\.newVideo\}\s+<\/Link>/u);
  const brandPage = readFileSync("src/app/(platform)/app/brands/page.tsx", "utf8");
  assert.match(brandPage, /scriptId=\{typeof back === "string" && isPathId\(back\) \? back : null\}/u, "地址里乱写的不收");
  assert.match(readFileSync("src/components/finishing/finishing.tsx", "utf8"), /href=\{scriptId \? `\/app\/brands\?back=\$\{encodeURIComponent\(scriptId\)\}` : "\/app\/brands"\}/u);
  assert.match(readFileSync("src/components/video-generation/step-script.tsx", "utf8"), /scriptId=\{run\.id\}/u);
  assert.deepEqual(LOCALES.map((locale) => BRAND_COPY[locale].backToScript), ["Back to your script", "Retour à votre scénario", "回到刚才的脚本"]);
  assert.match(source, /function leaveFor\(next: Draft\) \{[\s\S]*if \(dirty\) setQuestion\(\{ kind: "discard", then: next \}\);/u);
  assert.match(source, /onClick=\{\(\) => setQuestion\(\{ kind: "remove" \}\)\}/u);
  assert.match(source, /response\.status === 401\) reportSessionEnded\(\)/u, "登录失效就地重新登录，打过的字还在");
  assert.match(source, /<form onSubmit=\{save\}/u, "回车就是保存");
  for (const locale of LOCALES) {
    assert.doesNotMatch(JSON.stringify(BRAND_COPY[locale]), /brand kit|brand package|trousse|品牌包/iu, locale);
  }
  assert.match(BRAND_COPY["en-US"].saved, /Your next videos will end with this card, unless you switch it off\. Videos you already have stay as they are\./u);
});

test("预览吃的是正在填的草稿，画的是全站唯一的那一份片尾落款（新建视频页同一块）；只画最后两秒，垫干净的开场画面", () => {
  assert.match(source, /import \{ PicturePreview \} from "@\/components\/finishing\/picture-preview";/u);
  assert.match(source, /endingOnly=\{\{ width: "w-full" \}\}/u);
  assert.match(source, /signoffBrand: draft\.brandName,\s+signoffCta: draft\.closingLine,\s+signoffLogo: draft\.logo !== null,/u);
  assert.match(source, /cornerLogo: false,/u, "这一页只管片尾：角标每条片自己开，缺省是关的");
  const own = renderPage("en-US", React.createElement(YourBrand, { initialBrands: [brand()], shopName: "", scene: { url: "https://files.test/frame.jpg", own: true } }));
  assert.match(own, /src="https:\/\/files\.test\/frame\.jpg"[\s\S]*On the opening frame of your newest video/u);
  assert.doesNotMatch(own, /While it plays/u);
  const page = readFileSync("src/app/(platform)/app/brands/page.tsx", "utf8");
  assert.match(page, /frames: \{ where: OPENING_FRAME,/u, "不用成片的封面：那上面已经烧着旧字幕");
  assert.match(page, /newestPicture \?\? LANDING_SCRIPT_SAMPLE\.openingFrame/u);
});
