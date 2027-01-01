import assert from "node:assert/strict";
import test from "node:test";
import { __test__ as promptIntel } from "../src/lib/video-generation/prompt-intelligence";
import { oldStoryboardFrames } from "./helpers/old-storyboard-frames";

/**
 * 2026-10-28 商品主体轮 P0：品牌跟着商品走。商品自己印的 logo / 标签必须照原样保留；提示词只禁「额外添加」的字和 logo。
 * 任何一处回到一刀切的「no logo / no brand text / no readable text」，模型都会把保温杯上自己印的 logo 抹掉或糊掉
 *（Shuyu 把负面拼成「Negative constraints: …」直接给模型读）。
 */

const BLANKET_BANS = ["no logo", "no logos", "no brand text", "no readable text"];
const items = (negative: string) => negative.split(",").map((item) => item.trim().toLowerCase());
const assertNoBlanketBans = (negative: string) => {
  for (const ban of BLANKET_BANS) assert.ok(!items(negative).includes(ban), `负面里还有一刀切的「${ban}」`);
};

test("默认负面：不再一刀切禁 logo 与可读文字，只禁额外添加，并点名保留商品印字", () => {
  const negative = promptIntel.DEFAULT_NEGATIVE_PROMPT;
  assertNoBlanketBans(negative);
  assert.match(negative, /no logo added and no brand text added \(keep any logo or label printed on the product exactly as in the reference photos\)/);
  assert.match(negative, /no invented or misspelled lettering/);
  assert.match(negative, /no subtitles, no captions, no on-screen text$/);
});

test("故事板出帧：只禁额外添加的字和 logo，商品印字写进身份锁", () => {
  const plans = oldStoryboardFrames({ prompt: "保温杯放在晨光里的书桌上，杯身的字清清楚楚" });
  assert.ok(plans.length > 0);
  for (const frame of plans) {
    assert.doesNotMatch(frame.prompt, /No text, subtitles, logos/);
    assert.match(frame.prompt, /a logo or lettering printed on the product itself stays exactly as in the product photos/);
    assert.match(frame.prompt, /^PRODUCT IDENTITY LOCK:[^\n]*printed logo or label/m);
  }
});
