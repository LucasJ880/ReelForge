import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { openingFramesAnnouncement } from "../src/components/video-generation/opening-frames";
import { redrawsLeft, type StoryboardFrameView, type StoryboardRunView } from "../src/components/video-generation/round-view";
import type { Locale } from "../src/i18n/config";
import { count, openingFrame as frame, renderScriptStep, storyboardRun, tagOf, textOf } from "./helpers/create-page";

const render = (run: Partial<StoryboardRunView>, over: { pickedOrdinal?: number | null; locale?: Locale; busyFrameId?: string | null } = {}) =>
  renderScriptStep(run, { locale: over.locale ?? "zh-CN", round: { pickedOrdinal: over.pickedOrdinal ?? null, busyFrameId: over.busyFrameId ?? null } });

/**
 * 开场画面两张里挑一张（2026-11-17）的面板：两张并排、画好的能选；选定之后只剩一张——
 * 留下的可能是第 2 张候选（序号 1），面板要照样把它画出来（真机验证时按序号去找，画成了一个空的「正在绘制」）。
 *
 * 不替商家默认选中第一张：最底下那颗「生成视频」一下就确认并开拍、用掉一条，所以选哪一张得商家自己点
 *（那颗按钮怎么判断见 tests/create-next-step.test.ts）。
 * 2027-01-02：点图就是选；图角上另有一颗「放大看」，全屏把两张摆在一起比。重画写明还能重画几次。
 */

test("两张候选：一张画好一张在画 → 两格都在，画好的那张点得动，没点之前谁也不算选中", () => {
  const frames = [
    frame({ id: "f0", ordinal: 0 }),
    frame({ id: "f1", ordinal: 1, status: "PROCESSING", imageUrl: null, canRegenerate: false, waitedSec: 40 }),
  ];
  const html = render({ status: "GENERATING", frames });
  assert.equal(count(html, 'data-testid="opening-candidate"'), 2);
  assert.equal(count(html, 'data-testid="opening-candidate-pick"'), 1, "在画的那一格没有可点的按钮");
  assert.doesNotMatch(tagOf(html, 'data-testid="opening-candidate-pick"'), /disabled=""/);
  assert.equal(count(html, 'data-chosen="true"'), 0);
  assert.match(html, /一张画好了，另一张还在画。可以现在就用这一张/);
  /// 放大看是另一颗按钮，不和「选它」抢同一下
  assert.equal(count(html, 'data-testid="opening-candidate-look"'), 1);
  assert.match(tagOf(html, 'data-testid="opening-candidate-look"'), /aria-label="放大看 · 第 1 张开场画面"/);
  /// 还没画好的那一格也有名字，读屏听得出是第几张
  assert.match(html, /<article aria-label="第 2 张开场画面"/);

  const picked = render({ status: "GENERATING", frames }, { pickedOrdinal: 0 });
  assert.equal(count(picked, 'data-chosen="true"'), 1);
  assert.match(tagOf(picked, 'data-testid="opening-candidate-pick"'), /aria-pressed="true"/);
  assert.match(picked, /已选这一张/);
  /// 选中的那一张又去重画了：还没有新图，不能算选中
  assert.equal(count(render({ status: "GENERATING", frames }, { pickedOrdinal: 1 }), 'data-chosen="true"'), 0);
});

test("两张候选：一张都没画好 → 没有能选的", () => {
  const html = render({
    status: "GENERATING",
    canApprove: false,
    frames: [
      frame({ id: "f0", ordinal: 0, status: "PROCESSING", imageUrl: null }),
      frame({ id: "f1", ordinal: 1, status: "QUEUED", imageUrl: null }),
    ],
  }, { pickedOrdinal: 0 });
  assert.equal(count(html, 'data-testid="opening-candidate"'), 2);
  assert.equal(count(html, 'data-testid="opening-candidate-pick"'), 0);
  assert.equal(count(html, 'data-chosen="true"'), 0);
  assert.match(html, /两张正在画，一般一两分钟。现在什么都还没定：先看看脚本。/);
});

test("没画成的三种说法：能重画的给重画；在核对的说不用管；都不能重画的请商家重新写一份", () => {
  const failed = (over: Parameters<typeof frame>[0]) => frame({ status: "FAILED", imageUrl: null, ...over });
  const board = (errorCode: StoryboardFrameView["errorCode"], canRegenerate: boolean) =>
    render({
      status: "FAILED",
      canApprove: false,
      frames: [failed({ errorCode, canRegenerate }), failed({ id: "f1", ordinal: 1, errorCode, canRegenerate })],
    }, { locale: "en-US" });

  const again = board("FRAME_FAILED", true);
  assert.match(again, /redraw one to continue/);
  assert.equal(count(again, 'id="create-redraw-'), 2);

  const checking = board("FRAME_CHECKING", true);
  assert.match(checking, /We’re still checking on the frames\. This page updates by itself\./);
  assert.equal(count(checking, 'id="create-redraw-'), 0, "说了不用管，就不摆重画按钮");
  /// 以前每张下面还挂着「Pending billing check」，手机上截成半截：我们在核对的是画好没有，不是商家的钱
  assert.doesNotMatch(checking, /billing|>Failed</i);

  const stuck = board("BILLING_STATE_UNCONFIRMED", false);
  assert.match(stuck, /Change the description to get a new script\. That doesn’t use up a video\./);
  assert.equal(count(stuck, 'id="create-redraw-'), 0);
  for (const html of [again, checking, stuck]) assert.match(html, /data-testid="change-description"/, "哪一种都退得出去");
});

test("读屏听得到进展：画好一张说一次，都好了说可以挑了；还没画好、已经确认的不说", () => {
  const done = frame({ id: "f0", ordinal: 0 });
  const drawing = frame({ id: "f1", ordinal: 1, status: "PROCESSING", imageUrl: null });
  const say = (over: Parameters<typeof storyboardRun>[0]) => openingFramesAnnouncement(storyboardRun(over), "en-US");
  assert.equal(say({ status: "GENERATING", frames: [{ ...done, status: "PROCESSING" }, drawing] }), "");
  assert.match(say({ status: "FAILED", frames: [{ ...done, status: "FAILED" }, { ...drawing, status: "FAILED" }] }), /redraw one to continue/);
  assert.equal(say({ frames: [done, drawing] }), "Opening frame 1 of 2 is ready.");
  assert.equal(say({ frames: [done, { ...drawing, status: "SUCCEEDED" }] }), "Your 2 opening frames are ready. Pick one.");
  assert.equal(say({ openingCandidates: 1, frames: [done] }), "Your opening frame is ready.");
  assert.equal(say({ status: "APPROVED", openingCandidates: 1, frames: [done] }), "");
});

test("选定之后只剩一张：留下的是第 2 张候选（序号 1）也照样画出来，不出现空的「正在绘制」", () => {
  const html = render({
    status: "APPROVED",
    canApprove: false,
    openingCandidates: 1,
    frames: [frame({ id: "f1", ordinal: 1, imageUrl: "https://blob.example/opening-1.png" })],
  });
  assert.match(html, /https:\/\/blob\.example\/opening-1\.png/);
  assert.doesNotMatch(html, /正在绘制此分镜|正在画这一张|排队中/);
  assert.equal(count(html, 'data-testid="opening-candidate"'), 0, "选定之后不再是挑选状态");
  assert.match(textOf(html), /成片从这一张开始。/);
  assert.doesNotMatch(html, /id="create-redraw-/, "定了就不再重画");
});

test("11-17 之前的轮次（响应里没有候选张数）：按一张开场画面显示", () => {
  const html = render({ status: "AWAITING_APPROVAL", openingCandidates: undefined, frames: [frame({})] });
  assert.equal(count(html, 'data-testid="opening-candidate"'), 0);
  assert.match(html, /成片从这一张开始/);
});

test("重画：每张另有三次，用掉几次就少几次；画好的那张下面摆着「重画」", () => {
  assert.equal(redrawsLeft({ attempt: 1 }), 3);
  assert.equal(redrawsLeft({ attempt: 3 }), 1);
  assert.equal(redrawsLeft({ attempt: 9 }), 0);
  const html = render({});
  assert.equal(count(html, 'id="create-redraw-'), 2);
  assert.match(tagOf(html, 'id="create-redraw-1"'), /aria-label="重画 · 第 2 张开场画面"/);
  /// 正在重画的那一张当作还没画好：不能选，也不摆「重画」
  const busy = render({}, { busyFrameId: "f1", pickedOrdinal: 1 });
  assert.equal(count(busy, 'data-testid="opening-candidate-pick"'), 1);
  assert.equal(count(busy, 'data-chosen="true"'), 0);
});

test("键盘走到一张画面上看得见：圈画在外框上，离选中的那一圈更远；放大看的那颗有自己的圈", () => {
  const html = render({}, { pickedOrdinal: 0 });
  const wrapper = html.match(/<div[^>]*has-\[\[data-pick\]:focus-visible\]:outline-2[^>]*>/u)?.[0] ?? "";
  assert.match(wrapper, /has-\[\[data-pick\]:focus-visible\]:outline-offset-\[6px\]/);
  assert.match(wrapper, /ring-3 ring-accent ring-offset-2/, "选中的是另一圈，两样分得清");
  assert.match(tagOf(html, 'data-testid="opening-candidate-pick"'), /data-pick="true"/);
  assert.match(tagOf(html, 'data-testid="opening-candidate-look"'), /focus-visible:outline-2/);
  /// 「用这一张」和「重画」在每张下面排一行（法语放不下就折行）；选中的样子是全站那一种
  assert.match(html, /aria-pressed="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?已选这一张</);
  assert.doesNotMatch(readFileSync("src/components/video-generation/opening-frames.tsx", "utf8"), /pressed (?:\?|&&) "[^"]*(?:text-accent|border-accent)/, "不另写一套「选中」的颜色");
});

test("放大看：打开的是她点的那一张，每张上面写着第几张，手机上旁边那张露个边", () => {
  const source = readFileSync("src/components/video-generation/opening-frames.tsx", "utf8");
  assert.match(source, /onClick=\{\(\) => setComparing\(ordinal\)\}/);
  /// 每次重画都换一个新函数的话，React 每次都再叫它一遍：她划到第 1 张，页面一更新又被拽回第 2 张
  assert.match(source, /^const centre = \(node: HTMLElement \| null\) => node\?\.scrollIntoView\(\{ inline: "center", block: "nearest" \}\);$/m);
  assert.match(source, /ref=\{ordinal === comparing \? centre : undefined\}/);
  assert.doesNotMatch(source, /ref=\{\((?:node)?\) =>/, "ref 里不现写函数");
  assert.match(source, /total > 1 \? "basis-\[80%\]" : "basis-full"/);
  /// 图照自己的比例摆：不铺满一个深色的格子，上下不留黑边；窗口跟着图走，图最高到上下那几行还留在窗口里
  const dialog = source.slice(source.indexOf('data-testid="compare-frames"'));
  assert.match(dialog, /\{\.\.\.\(SHAPE\[run\.aspectRatio\] \?\? SHAPE\["1:1"\]\)\}/);
  assert.match(dialog, /className="mx-auto h-auto max-h-\[calc\(100dvh-12\.5rem\)\] w-auto max-w-full rounded-\(--radius-lg\)"/);
  /// 窗口定死一屏高时，里面多出十几像素，一打开就滚下去、切掉标题的上半截
  assert.doesNotMatch(tagOf(source, 'data-testid="compare-frames"'), /\sh-\[/);
  assert.doesNotMatch(dialog.slice(0, dialog.indexOf("</Dialog>")), /bg-stage|object-contain|\bfill\b/);
  assert.match(source, /interpolate\(copy\.optionOf, \{ n: ordinal \+ 1, total \}\)/);
  assert.match(source, /optionOf: "Opening frame \{n\} of \{total\}"/);
});

test("画好了、图却没取到：不再一直说「正在画」。说一句，给一颗「再试一次」，它不在「选它」那颗里面；看不见的图下面不摆「用这一张」", () => {
  const source = readFileSync("src/components/video-generation/opening-frames.tsx", "utf8");
  const tile = source.slice(source.indexOf("{picture && !shown ? ("), source.indexOf(") : picture ? ("));
  assert.match(tile, /<ImageOff [^>]*\/>\s+<p>\{copy\.unloaded\}<\/p>\s+<Button/);
  /// 和「选它」同一个 id：底下那条的「挑一张开场画面」找得到它
  assert.match(tile, /id=\{framePickId\(ordinal\)\}\s+variant="outline"/);
  assert.match(tile, /aria-label=\{`\$\{copy\.loadAgain\} · \$\{label\(ordinal\)\}`\}/);
  assert.match(tile, /setUnloaded\(\(current\) => current\.filter\(\(url\) => url !== picture\)\);\s+reveal\(framePickId\(ordinal\), \{ focus: true, block: "nearest" \}\);/);
  assert.doesNotMatch(tile, /data-pick/);
  assert.match(source, /onFailed=\{\(\) => setUnloaded\(\(current\) => \[\.\.\.current, picture\]\)\}/);
  assert.match(source, /\{choosing && shown \? \(/);
  /// 图都取到的时候和以前一样
  const html = render({});
  assert.equal(count(html, 'data-testid="frame-unloaded"'), 0);
  assert.equal(count(html, 'data-testid="opening-candidate-pick"'), 2);
  for (const locale of ["en-US", "fr-CA", "zh-CN"] as const) assert.match(source.slice(source.indexOf(`"${locale}": {`)), /unloaded: "[^"]+[.。]",\n    loadAgain: "[^"]+",/);
  /// 小图没取到先换原图；原图也没取到（或者本来就不是自己存储里的图）才算没取到
  const stored = readFileSync("src/components/ui/stored-picture.tsx", "utf8");
  assert.match(stored, /const original = failed === src \|\| !inOwnStore\(src\);/);
  assert.match(stored, /onError=\{original \? onFailed : \(\) => setFailed\(src\)\}/);
});

test("画面的大小跟着窗口：宽屏上两张连同按钮都在最底下那一条上面；横的一张在上一张在下；图到了才淡进来", () => {
  const step = readFileSync("src/components/video-generation/step-script.tsx", "utf8");
  assert.match(step, /"9:16": "xl:grid-cols-\[minmax\(0,1fr\)_minmax\(24rem,min\(34rem,calc\(\(100svh-27rem\)\*9\/8_\+_0\.75rem\)\)\)\]"/);
  assert.match(step, /"1:1": "xl:grid-cols-\[minmax\(0,1fr\)_minmax\(24rem,min\(34rem,calc\(\(100svh-27rem\)\*2_\+_0\.75rem\)\)\)\]"/);
  assert.match(step, /lg:grid-cols-\[minmax\(0,1fr\)_21rem\]/);
  assert.match(tagOf(render({ aspectRatio: "16:9" }), 'data-testid="frame-grid"'), /grid-cols-1/);
  assert.match(tagOf(render({}), 'data-testid="frame-grid"'), /grid-cols-2/);
  const source = readFileSync("src/components/video-generation/opening-frames.tsx", "utf8");
  assert.match(source, /onLoad=\{\(\) => setArrived\(true\)\}/);
  /// 图赶在页面接上之前就到了，那一声 onLoad 没人听见：接上时自己看一眼
  assert.match(source, /if \(picture\?\.complete && picture\.naturalWidth > 0\) setArrived\(true\);/);
  assert.match(source, /<span ref=\{look\} className="contents">/);
  assert.match(source, /transition-opacity duration-base[^"]*", arrived \? "opacity-100" : "opacity-0"/);
});

test("重画没画成：之前那张回来了，下面说一句；还能重画几次听服务端的", () => {
  assert.equal(redrawsLeft({ attempt: 1, redrawsLeft: 0 }), 0);
  assert.equal(redrawsLeft({ attempt: 3, redrawsLeft: 2 }), 2, "没画成的那一次不算，服务端数的才对");
  const html = render({ frames: [frame({ redrawFailed: true }), frame({ id: "f1", ordinal: 1 })] });
  assert.equal(count(html, 'data-testid="redraw-failed"'), 1);
  assert.match(textOf(html), /新的一张没画成，这是之前那一张。这次重画不算次数。/);
  assert.match(textOf(render({ frames: [frame({ redrawFailed: true })], openingCandidates: 1 }, { locale: "en-US" })), /The new picture didn’t come out, so this is the earlier one\. That redraw doesn’t count\./);
});
