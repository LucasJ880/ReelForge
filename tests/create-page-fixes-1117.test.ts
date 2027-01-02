/**
 * 2026-11-17 线上实测发现的创作页问题：
 * 1. 上一轮没走完的故事板晚到，把刚填的内容整个换掉（其中一次带回来的还是一天前失败的一轮）；
 * 2. 有故事板之后贴底的操作条是透明的（bg-surface 在主题里没有定义），滚动时和下面的镜头清单叠在一起。
 *
 * 2027-01-02：第 1 条换了一种守法。以前靠一张判断表决定晚到的那一轮要不要带回表单；现在「新建视频」打开的永远是空白页，
 * 只有地址里点名的那一份脚本才会打开，等着的脚本在表单上面提一句。晚到的答复再也碰不到商家正在填的东西。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { ProductPhotoField } from "../src/components/video-generation/product-photo-field";
import type { ProductPhotos } from "../src/components/video-generation/use-product-photos";
import { renderApp, renderCreatePage, textOf } from "./helpers/create-page";

test("没走完的脚本不会自己跑回表单：只接地址里点名的那一份；没点名时回头看到的那一轮一概不动表单", () => {
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  const looked = studio.slice(studio.indexOf("const onLookedBack = useEffectEvent("), studio.indexOf("const onFormOpened = useEffectEvent("));
  assert.match(looked, /case "round":\s+\/\/\/[^\n]*\n\s+if \(!resumeRunId \|\| run !== null\) return;\s+if \(last\.round\.run\.director\) return openRound\(last\.round\);/);
  assert.equal(looked.split("openRound(").length - 1, 1, "打开一份脚本只有这一个口子");
  assert.match(studio, /wantedRunId: resumeRunId,/);
  /// 点名的那一份已经不在了：说一声，地址回到空白页
  assert.match(looked, /case "closed":\s+showInAddress\(null\);\s+return setAside\("closed"\);/);
  /// 等着的脚本在空白页上提一句，点了才去
  assert.match(textOf(renderCreatePage("zh-CN", { waitingScripts: [{ id: "run-1", title: "手工陶瓷马克杯" }] })), /有 1 份脚本在等你： 手工陶瓷马克杯/);
  const page = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  assert.match(page, /resumeRunId=\{machinePrefill\?\.storyboardRunId \?\? resume \?\? null\}/);
  /// 成品库「接着做」带 1 过来 = 最近的那一份：服务端换成它的编号，地址里从此是它
  assert.match(page, /if \(resume === "1"\) redirect\(waiting\[0\] \? `\/app\/create\?resume=\$\{encodeURIComponent\(waiting\[0\]\.id\)\}` : "\/app\/create"\);/);
  /// 表单现状：描述、商品图（正在传的也算），都没有才是空的
  assert.match(readFileSync("src/components/video-generation/use-create-form.ts", "utf8"), /empty: prompt\.trim\(\) === "" && photos\.slots\.length === 0,/);
});

test("脚本开着的时候地址里一直带着它；点菜单上的「新建视频」回到空白页，那份脚本留在成品库里", () => {
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /address\.search = runId \? `\?resume=\$\{encodeURIComponent\(runId\)\}` : "";\s+window\.history\.replaceState\(null, "", address\);/);
  assert.match(studio, /else if \(inAddress\.current && addressRunId === null\) leaveRound\(null\);/);
});

test("最底下那一条有不透明的底色：用主题里真有的颜色，顶上一条细线，不压大影子", () => {
  const bar = /data-testid="make-bar"[\s\S]*?className="([^"]+)"/.exec(readFileSync("src/components/video-generation/make-bar.tsx", "utf8"));
  assert.ok(bar, "找不到最底下那一条");
  assert.match(bar[1]!, /\bfixed\b/);
  assert.match(bar[1]!, /\bbg-surface\b/);
  assert.match(bar[1]!, /\bborder-t\b/);
  assert.doesNotMatch(bar[1]!, /shadow/);
  assert.match(bar[1]!, /pb-\[max\(0\.75rem,env\(safe-area-inset-bottom\)\)\]/);
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  /// 主题里每一个写得出来的面板色工具类都要有定义：bg-surface 之前漏了，五处卡片因此是透明的
  assert.match(tokens, /--color-surface: var\(--surface\);/);
  assert.match(tokens, /--surface: #[0-9a-f]{6};/i);
});

test("刷新之后草稿接回来了，没传完的照片回不来：在放照片的地方说清差几张", () => {
  const photos = { slots: [], assets: [], uploading: false, leftOut: 0, news: null, add() {}, retry() {}, remove() {}, replace() {} } as ProductPhotos;
  const note = (locale: "zh-CN" | "en-US" | "fr-CA", lostPhotos: number) =>
    textOf(renderApp(locale, React.createElement(ProductPhotoField, { photos, locale, disabled: false, missing: false, lostPhotos })));
  for (const [locale, one, several] of [
    ["zh-CN", "有 1 张照片当时还没传完，重新加一下。", "有 3 张照片当时还没传完，重新加一下。"],
    ["en-US", "1 photo hadn't finished uploading. Add it again.", "3 photos hadn't finished uploading. Add them again."],
    ["fr-CA", "1 photo n'était pas encore téléversée", "3 photos n'étaient pas encore téléversées"],
  ] as const) {
    assert.ok(note(locale, 1).includes(one), note(locale, 1));
    assert.ok(note(locale, 3).includes(several), note(locale, 3));
    assert.ok(!note(locale, 0).includes(one.slice(-8)), locale);
  }
});
