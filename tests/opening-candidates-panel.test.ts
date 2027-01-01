import assert from "node:assert/strict";
import test from "node:test";
import { openingFramesAnnouncement, type StoryboardFrameView } from "../src/components/video-generation/storyboard-workflow-panel";
import { count, openingFrame as frame, renderStoryboardPanel as render, storyboardRun, tagOf } from "./helpers/create-page";

/**
 * 开场画面两张里挑一张（2026-11-17）的面板：两张并排、画好的能选；选定之后只剩一张——
 * 留下的可能是第 2 张候选（序号 1），面板要照样把它画出来（真机验证时按序号去找，画成了一个空的「正在绘制」）。
 *
 * 2027-01-01：不再替商家默认选中第一张，面板里也没有「确认」按钮了——页面那枚大按钮「用这张画面生成视频」
 * 一下就确认并开拍、用掉一条视频，所以选哪一张得商家自己点（大按钮怎么判断见 tests/create-next-step.test.ts）。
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
  assert.match(html, /一张开场画面已经画好，另一张还在画/);
  /// 还没画好的那一格也有名字，读屏听得出是第几张
  assert.match(html, /<article aria-label="开场画面 · 候选 2"/);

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
  assert.match(html, /两张开场画面正在画、供你挑一张/);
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
  assert.match(again, /redraw one frame to go on/);
  assert.equal(count(again, 'id="create-redraw-'), 2);

  const checking = board("FRAME_CHECKING", true);
  assert.match(checking, /We're still checking on the opening frames\. Nothing to do; this page updates by itself\./);
  assert.equal(count(checking, 'id="create-redraw-'), 0, "说了不用管，就不摆重画按钮");
  /// 以前每张下面还挂着「Pending billing check」，手机上截成半截：我们在核对的是画好没有，不是商家的钱
  assert.doesNotMatch(checking, /billing|>Failed</i);

  const stuck = board("BILLING_STATE_UNCONFIRMED", false);
  assert.match(stuck, /Please start a new script\. Your photos and description stay, and this doesn't count toward your monthly videos\./);
  assert.equal(count(stuck, 'id="create-redraw-'), 0);
  for (const html of [again, checking, stuck]) assert.match(html, /data-testid="discard-round"/, "哪一种都退得出去");
});

test("读屏听得到进展：画好一张说一次，都好了说可以挑了；还没画好、已经确认的不说", () => {
  const done = frame({ id: "f0", ordinal: 0 });
  const drawing = frame({ id: "f1", ordinal: 1, status: "PROCESSING", imageUrl: null });
  const say = (over: Parameters<typeof storyboardRun>[0]) => openingFramesAnnouncement(storyboardRun(over), "en-US");
  assert.equal(say({ status: "GENERATING", frames: [{ ...done, status: "PROCESSING" }, drawing] }), "");
  assert.match(say({ status: "FAILED", frames: [{ ...done, status: "FAILED" }, { ...drawing, status: "FAILED" }] }), /redraw one frame/);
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
  assert.match(html, /脚本已确认/);
  assert.match(html, /1\/1/);
});

test("11-17 之前的轮次（响应里没有候选张数）：按一张开场画面显示", () => {
  const html = render({ status: "AWAITING_APPROVAL", openingCandidates: undefined, frames: [frame({})] });
  assert.equal(count(html, 'data-testid="opening-candidate"'), 0);
  assert.match(html, /成片从这一帧开始/);
});
