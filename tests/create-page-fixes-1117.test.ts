/**
 * 2026-11-17 线上实测发现的三处创作页问题：
 * 1. 上一轮没走完的故事板晚到，把刚填的内容整个换掉（其中一次带回来的还是一天前失败的一轮）；
 * 2. 有故事板之后贴底的操作条是透明的（bg-surface 在主题里没有定义），滚动时和下面的镜头清单叠在一起；
 * 3. 把新的品牌包存成默认后，页面上旧的那个也还标着「默认」。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { DraftRestoredNote, ResumeOffer } from "../src/components/video-generation/resume-notes";
import { addressWithoutResume, decideStoryboardResume, formMatchesRound } from "../src/lib/create/storyboard-resume";
import { renderApp, textOf } from "./helpers/create-page";

const base = {
  runStatus: "AWAITING_APPROVAL",
  formTouched: false,
  formStored: false,
  sameContent: false,
  prefilled: false,
  resumeRequested: false,
  dismissed: false,
  storyboardOnPage: false,
};

test("恢复上一轮故事板：表单是空的、那一轮还在进行中才直接带回来", () => {
  for (const runStatus of ["GENERATING", "AWAITING_APPROVAL", "APPROVED"]) {
    assert.equal(decideStoryboardResume({ ...base, runStatus }), "apply", runStatus);
  }
});

test("恢复上一轮故事板：表单已经有内容就不动表单，只给一条提示——不管那一轮是什么状态、是不是点「回创作页继续」来的", () => {
  for (const runStatus of ["GENERATING", "AWAITING_APPROVAL", "APPROVED", "FAILED"]) {
    assert.equal(decideStoryboardResume({ ...base, runStatus, formTouched: true }), "offer", runStatus);
    assert.equal(decideStoryboardResume({ ...base, runStatus, formTouched: true, resumeRequested: true }), "offer", runStatus);
  }
});

test("恢复上一轮故事板：早就失败的那一轮不自动填回表单；点「回创作页继续」明确过来的才直接带回来", () => {
  assert.equal(decideStoryboardResume({ ...base, runStatus: "FAILED" }), "offer");
  assert.equal(decideStoryboardResume({ ...base, runStatus: "FAILED", resumeRequested: true }), "apply");
});

test("恢复上一轮故事板：已取消、说过不用了、或者页面上已经新做了一轮 → 什么都不做", () => {
  assert.equal(decideStoryboardResume({ ...base, runStatus: "CANCELLED" }), "ignore");
  assert.equal(decideStoryboardResume({ ...base, dismissed: true }), "ignore");
  assert.equal(decideStoryboardResume({ ...base, storyboardOnPage: true }), "ignore");
  /// 说过不用了，之后又点「回创作页继续」明确回来找它：照常带回来（表单有内容就只提示）
  assert.equal(decideStoryboardResume({ ...base, runStatus: "FAILED", resumeRequested: true, dismissed: true }), "apply");
  assert.equal(decideStoryboardResume({ ...base, resumeRequested: true, dismissed: true, formTouched: true }), "offer");
  assert.equal(decideStoryboardResume({ ...base, runStatus: "CANCELLED", resumeRequested: true }), "ignore");
});

/// 2027-01-01 真浏览器里撞到的：同时做两件商品，从成品库点开第一件，页面却摆着第二件的草稿、只问一句要不要换
test("从成品库点名接着做一轮：草稿里是另一轮已经写成脚本的内容就直接换过去，没写成的、刚动过的才先问", () => {
  for (const runStatus of ["GENERATING", "AWAITING_APPROVAL", "APPROVED", "FAILED"]) {
    const asked = { ...base, runStatus, resumeRequested: true, formTouched: true };
    assert.equal(decideStoryboardResume({ ...asked, formStored: true }), "apply", runStatus);
    assert.equal(decideStoryboardResume({ ...asked, formStored: false }), "offer", runStatus);
  }
  /// 没点名：草稿自己那一轮已经不在了，别的一轮不能悄悄把它换掉
  assert.equal(decideStoryboardResume({ ...base, formTouched: true, formStored: true }), "offer");
});

test("网址里点名的那一轮只接一次：拿掉之后别的参数都在；本来就没有就不动网址", () => {
  assert.equal(addressWithoutResume("https://aivora.example/app/create?resume=run-1"), "https://aivora.example/app/create");
  assert.equal(
    addressWithoutResume("https://aivora.example/app/create?guide=open&resume=1#captions"),
    "https://aivora.example/app/create?guide=open#captions",
  );
  assert.equal(addressWithoutResume("https://aivora.example/app/create?retry=order-1"), null);
});

/// 2027-01-01 起草稿会先回来：刷新之后表单不再是空的，但里面就是那一轮的内容——这不算「别的内容」，直接接上
test("恢复上一轮故事板：表单里就是那一轮当初提交的内容 → 直接接上，失败的、从商品页进来的也一样", () => {
  for (const runStatus of ["GENERATING", "AWAITING_APPROVAL", "APPROVED", "FAILED"]) {
    for (const prefilled of [false, true]) {
      assert.equal(decideStoryboardResume({ ...base, runStatus, formTouched: true, sameContent: true, prefilled }), "apply", runStatus);
    }
  }
  assert.equal(decideStoryboardResume({ ...base, sameContent: true, dismissed: true }), "ignore", "放弃过的不再提");

  const context = {
    prompt: "Muslin bibs, three in a pack.",
    durationSec: 15,
    aspectRatio: "9:16",
    sourceAssets: [{ id: "a" }, { id: "b" }],
  };
  assert.equal(formMatchesRound({ prompt: " Muslin bibs, three in a pack. ", photoIds: ["a", "b"] }, context), true);
  assert.equal(formMatchesRound({ prompt: "Muslin bibs, now $19.", photoIds: ["a", "b"] }, context), false);
  assert.equal(formMatchesRound({ prompt: context.prompt, photoIds: ["a"] }, context), false);
  assert.equal(formMatchesRound({ prompt: "", photoIds: [] }, { ...context, prompt: "", sourceAssets: [] }), false, "两边都空不算同一份");
});

test("恢复上一轮故事板：从商品卡、「再做一条」进来是要开始新的一条 → 别的旧故事板不插嘴，点名要的除外", () => {
  for (const formTouched of [false, true]) {
    assert.equal(decideStoryboardResume({ ...base, prefilled: true, formTouched }), "ignore");
  }
  assert.equal(decideStoryboardResume({ ...base, prefilled: true, formTouched: true, resumeRequested: true }), "offer");
});

test("创作页接线：恢复按请求回来那一刻的表单现状判断；提示条两个按钮；成品库入口指名是哪一轮", () => {
  const studio = readFileSync("src/components/video-generation/streamlined-video-studio.tsx", "utf8");
  assert.match(studio, /formTouched: form\.touched \|\| !form\.empty,/);
  /// 表单现状：描述、商品图（正在传的也算），都没有才是空的
  const form = readFileSync("src/components/video-generation/use-create-form.ts", "utf8");
  assert.match(form, /empty: prompt\.trim\(\) === "" && photos\.slots\.length === 0,/);
  /// 页面上已经有一轮、或者新的一轮正在写，都算「已经有新的了」
  assert.match(studio, /storyboardOnPage: run !== null \|\| scriptWait\.current !== null,/);
  assert.match(studio, /if \(decision === "apply"\) resumeRound\(found\);\s+else if \(decision === "offer"\) setResumeOffer\(found\);/);
  assert.match(studio, /onApply=\{\(\) => \{\s+resumeRound\(resumeOffer\);/);
  assert.match(studio, /if \(resumeOffer\) markStoryboardRunDismissed\(deviceStorage\(\), resumeOffer\.run\.id\);\s+setResumeOffer\(null\);/);
  const nothing = () => undefined;
  const offer = renderApp("zh-CN", React.createElement(ResumeOffer, { status: "AWAITING_APPROVAL", description: "手工陶瓷马克杯，枫叶釉面。拍一个慢悠悠的早晨。", locale: "zh-CN", disabled: false, onApply: nothing, onDismiss: nothing }));
  assert.match(offer, /data-testid="storyboard-resume-offer"/);
  assert.match(textOf(offer), /等你挑开场画面。 ?手工陶瓷马克杯，枫叶釉面 ?接着做会把那一次的照片和描述带回来，替换现在填的内容。 接着做那一份 不用了/);
  const page = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  assert.match(page, /resume=\{machinePrefill\?\.storyboardRunId \?\? \(resume === "1" \? "latest" : resume \|\| null\)\}/);
  /// 2026-12-31：成品库把没开拍的几轮都摆出来，点哪一轮就带哪一轮的编号回来
  const rounds = readFileSync("src/components/library/unfinished-rounds.tsx", "utf8");
  assert.match(rounds, /href=\{`\/app\/create\?resume=\$\{encodeURIComponent\(round\.id\)\}`\}/);
});

test("贴底操作条有不透明的底色：用主题里真有的颜色；bg-surface 也补进了主题", () => {
  const studio = readFileSync("src/components/video-generation/streamlined-video-studio.tsx", "utf8");
  const bar = /data-testid="storyboard-sticky-bar"\s+className="([^"]+)"/.exec(studio);
  assert.ok(bar, "找不到贴底操作条");
  assert.match(bar[1]!, /\bsticky\b/);
  /// 操作条浮在面板之上：抬升色（不透明），在主题里有定义
  assert.match(bar[1]!, /\bbg-raised\b/);
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  assert.match(tokens, /--color-raised: var\(--surface-raised\);/);
  assert.match(tokens, /--surface-raised: #[0-9a-f]{6};/i);
  /// 主题里每一个写得出来的面板色工具类都要有定义：bg-surface 之前漏了，五处卡片因此是透明的
  assert.match(tokens, /--color-surface: var\(--surface\);/);
  assert.match(tokens, /--surface: #[0-9a-f]{6};/i);
});

test("品牌包存成默认后，页面上别的工作区品牌包不再标「默认」", () => {
  const manager = readFileSync("src/components/brand/brand-package-manager.tsx", "utf8");
  assert.match(manager, /saved\.isDefault && item\.scope === "workspace" && item\.isDefault \? \{ \.\.\.item, isDefault: false \} : item/);
  assert.match(manager, /return saved\.isDefault \? \[saved, \.\.\.others\] : \[\.\.\.others, saved\];/);
  /// 服务端本来就只留一个默认（同一个事务里先把别的取消）
  const service = readFileSync("src/lib/services/workspace-brand-package-service.ts", "utf8");
  assert.match(service, /where: \{ workspaceId: workspace\.id, isDefault: true \},\s+data: \{ isDefault: false \},/);
});

test("刷新之后草稿接回来了，没传完的照片回不来：说清差几张，别的没带回来就不说带回来了", () => {
  const note = (locale: "zh-CN" | "en-US" | "fr-CA", lostPhotos: number, broughtBack = true) =>
    textOf(renderApp(locale, React.createElement(DraftRestoredNote, { locale, disabled: false, broughtBack, lostPhotos, onStartOver: () => {} })));
  for (const [locale, restored, one, several] of [
    ["zh-CN", "上次没做完的内容已经带回来了。", "有 1 张照片当时还没传完，请重新加上。", "有 3 张照片当时还没传完，请重新加上。"],
    ["en-US", "We brought back what you were working on.", "1 photo hadn't finished uploading. Add it again.", "3 photos hadn't finished uploading. Add them again."],
    ["fr-CA", "Nous avons retrouvé votre travail", "1 photo n'était pas encore téléversée", "3 photos n'étaient pas encore téléversées"],
  ] as const) {
    assert.ok(note(locale, 1).includes(restored) && note(locale, 1).includes(one), note(locale, 1));
    assert.ok(note(locale, 3).includes(several), note(locale, 3));
    assert.ok(!note(locale, 0).includes(one.slice(-12)), locale);
    assert.ok(!note(locale, 1, false).includes(restored) && note(locale, 1, false).includes(one), locale);
  }
});
