import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { storyboardRequestBody } from "../src/lib/create/creation-request";
import { attemptFor } from "../src/lib/create/stored-attempt";
import { SHOT_CARD_LINE_PREFIX, readShotCardFromFramePrompt } from "../src/lib/video-generation/shot-cards";
import {
  NEGATIVE_CONSTRAINTS_SEPARATOR,
  STORYBOARD_BEATS_LONG,
  STORYBOARD_BEATS_SHORT,
  groundSegmentPromptInStoryboard,
} from "../src/lib/video-generation/storyboard-beats";
import {
  STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK,
  applyStoryboardReferenceRoles,
} from "../src/lib/video-generation/storyboard-frame-inputs";
import { buildRegeneratedStoryboardFramePrompt } from "../src/lib/video-generation/storyboard-service";
import { oldStoryboardFrames } from "./helpers/old-storyboard-frames";

/**
 * 镜头卡（2026-10-28 ~ 11-17，焦段 / 机位与运镜幅度 / 前中后景 / 动作 / 结束状态 / 同步声）存在旧故事板的帧提示词里：
 * 重做旧的一帧沿用同一张卡，派发视频时读回接到镜头行。写卡的代码已经下线，这里的卡都是当年存下的原文。
 * 没有卡时出帧与派发逐字节不变（旧行为由 storyboard-grounded-video-prompt / video-reference-layout 锁着）。
 */

const CARDS = STORYBOARD_BEATS_SHORT.map(
  (_, index) =>
    `Action: one adult raises a hand 20cm to shield their eyes over two seconds. Ends on: family squints at the washed-out TV screen. Shot: ${24 + index * 10}mm shot ${index + 1}. Camera: chest-high beside the sofa, locked off. Composition: family foreground; glare-covered TV midground; zebra blind background left. Sound: quiet room tone, faint TV audio.`,
);

test("read：镜头卡从帧提示词读回；没有卡 → null", () => {
  assert.equal(readShotCardFromFramePrompt(`line\n${SHOT_CARD_LINE_PREFIX}${CARDS[0]}\nmore`), CARDS[0]);
  assert.equal(readShotCardFromFramePrompt("no card here"), null);
  assert.equal(readShotCardFromFramePrompt(null), null);
});

test("出帧：有卡时帧按卡构图并落一行 SHOT CARD；重做沿用同一张卡；无卡与旧输出逐字节一致", () => {
  const story = "午后客厅太刺眼，拉一下斑马帘就柔和了。";
  const plain = oldStoryboardFrames({ prompt: story, productImageCount: 2 });
  const nulls = oldStoryboardFrames({ prompt: story, productImageCount: 2, shotCards: [null, null, null, null] });
  assert.deepEqual(nulls, plain);
  const carded = oldStoryboardFrames({ prompt: story, productImageCount: 2, shotCards: CARDS });
  for (const [index, plan] of carded.entries()) {
    const lines = plan.prompt.split("\n");
    assert.match(lines[1], /framed exactly as the shot card below at the moment its action begins\.$/);
    assert.equal(lines[2], `${SHOT_CARD_LINE_PREFIX}${CARDS[index]}`);
    assert.match(plan.prompt, /SINGLE SHOT LOCK/);
    assert.ok(plan.prompt.length <= 5000);
    assert.equal(readShotCardFromFramePrompt(plan.prompt), CARDS[index]);
  }
  const regenerated = buildRegeneratedStoryboardFramePrompt({
    story,
    durationSec: 15,
    aspectRatio: "9:16",
    ordinal: 2,
    beat: carded[2].beat,
    shotCard: readShotCardFromFramePrompt(carded[2].prompt),
    inputs: [],
  });
  assert.equal(readShotCardFromFramePrompt(regenerated), CARDS[2]);
  assert.match(regenerated, /REGENERATION/);
});

const TEMPLATE = [
  "9:16 vertical UGC-style short video shot on a phone, 15s continuous story told in 5 quick cuts.",
  "LOCATION: real lived-in home environment",
  "PRODUCT SHAPE LOCK: keep the product.",
  "0-3s: tight close-up.",
  "Audio: generate native speech for the approved voice-only dialogue below, with subtle real room ambience.",
  'Spoken dialogue (voice only, exact wording, zh-CN, warm confident): "拉一下，客厅就柔和了。"',
  "Do not render subtitles, captions, readable text, or a music bed.",
].join("\n");

test("派发：有卡 → 镜头行带卡与硬切、加 LOOK / 产品不变量 / 旁白时间窗；无卡 → 与旧格式一致", () => {
  const base = { aspectRatio: "9:16", story: "午后客厅太刺眼，拉一下斑马帘就柔和了。", beats: STORYBOARD_BEATS_SHORT, productPhotoCount: 2, totalDurationSec: 15, fromSec: 0, toSec: 15 };
  const plain = groundSegmentPromptInStoryboard(TEMPLATE, base);
  assert.equal(groundSegmentPromptInStoryboard(TEMPLATE, { ...base, shotCards: [null, null, null, null] }), plain);
  assert.doesNotMatch(plain, /LOOK:|PRODUCT INVARIANTS|SPEECH TIMING|shot 1/);

  const out = groundSegmentPromptInStoryboard(TEMPLATE, { ...base, shotCards: CARDS });
  assert.match(out, /^0-4s · shot 1: from storyboard keyframe 1 \(reference image 3\)\. Action: one adult raises a hand .* Shot: 24mm shot 1\. Camera: /m);
  assert.match(out, /^4-8s · shot 2 \(hard cut\): from storyboard keyframe 2 \(reference image 4\)\. /m);
  assert.match(out, /^Each shot opens on its keyframe and then moves; never hold a keyframe still\.$/m);
  assert.doesNotMatch(out, /recreate storyboard keyframe|— immediate problem or desire hook/, "卡模式不再「复刻关键帧」、不写通用节奏句");
  assert.match(out, /^LOOK: photoreal live-action commercial footage/m);
  assert.match(out, /^PRODUCT INVARIANTS: .* of images 1-2;/m);
  assert.match(out, /^SPEECH TIMING: one narrator only; .* by 14s;/m);
  assert.match(out, /Spoken dialogue .*"拉一下，客厅就柔和了。"/);
  assert.match(out, /^PRODUCT SHAPE LOCK/m);

  const textOnly = groundSegmentPromptInStoryboard(TEMPLATE.replace(/^Spoken dialogue.*$/m, ""), { ...base, productPhotoCount: 0, shotCards: CARDS });
  assert.doesNotMatch(textOnly, /PRODUCT INVARIANTS|SPEECH TIMING/);
  assert.match(textOnly, /^LOOK:/m);
});

test("派发预算：超长故事 + 超长卡 + 长负面词，整段仍在 5000 字内；故事保底、卡被均匀压短而不是整段丢", () => {
  const longCards = CARDS.map(
    (_, index) =>
      `Action: ${"z".repeat(150)}. Ends on: ${"w".repeat(150)}. Shot: ${24 + index * 10}mm shot ${index + 1}. Camera: chest-high beside the sofa, locked off. Composition: ${"y".repeat(150)}. Sound: quiet room tone, faint TV audio.`,
  );
  const negativePrompt = "n".repeat(600);
  const out = groundSegmentPromptInStoryboard(TEMPLATE, {
    aspectRatio: "9:16",
    story: "很长".repeat(2000),
    beats: STORYBOARD_BEATS_SHORT,
    productPhotoCount: 3,
    totalDurationSec: 15,
    fromSec: 0,
    toSec: 15,
    negativePrompt,
    shotCards: longCards,
  });
  assert.ok(out.length + NEGATIVE_CONSTRAINTS_SEPARATOR.length + negativePrompt.length <= 4900, `length ${out.length}`);
  assert.match(out, /STORY \(the merchant's own description[^\n]*很长很长/);
  assert.equal((out.match(/· shot \d[^\n]*Camera: /g) ?? []).length, 4);
});

test("派发预算：连一张卡都放不下时整段退回旧格式（不留只加 LOOK / 不变量行、没有卡的半成品）", () => {
  const base = {
    aspectRatio: "9:16",
    story: "午后客厅太刺眼，拉一下斑马帘就柔和了。",
    beats: STORYBOARD_BEATS_SHORT,
    productPhotoCount: 2,
    totalDurationSec: 15,
    fromSec: 0,
    toSec: 15,
    negativePrompt: "n".repeat(3900),
  };
  const plain = groundSegmentPromptInStoryboard(TEMPLATE, base);
  const carded = groundSegmentPromptInStoryboard(TEMPLATE, { ...base, shotCards: CARDS });
  assert.equal(carded, plain);
  assert.doesNotMatch(carded, /LOOK:|PRODUCT INVARIANTS/);
});

/**
 * 2026-10-29 · 镜头导演 P0（计划 docs/superpowers/plans/2026-10-29-shot-direction-p0.md）：
 * 镜头卡加首态 / 地点 / 谁说话；拆掉互相打架的锁；参考图写清只取什么。地点和上一张不同的卡以 New location 开头。
 */
const DIRECTED = [
  "Starts on: woman at the counter, pot in her right hand, open empty cup. Action: she pours hot coffee into the cup. Ends on: cup full and steaming, pot set down. Voice: off-screen narrator only. Shot: 35mm medium shot. Camera: chest height, locked off. Composition: pot foreground, woman midground. Sound: coffee pouring.",
  "Starts on: cup full and steaming, pot set down. Action: her right hand twists the lid shut. Ends on: lid closed, hand resting on it. Voice: off-screen narrator only. Shot: 85mm close-up. Camera: counter height, slow 10cm push-in. Composition: cup centered. Sound: lid clicks.",
  "New location: office desk. Action: she unscrews the lid. Ends on: lid in her right hand, steam rising. Voice: off-screen narrator only. Shot: 50mm medium shot. Camera: eye level, locked off. Composition: laptop foreground. Sound: office tone.",
  "Starts on: lid in her right hand, steam rising. Action: steam drifts up. Ends on: whole cup centered. Voice: no narration in this shot. Shot: 100mm macro. Camera: low angle, locked off. Composition: cup centered. Sound: quiet office.",
];

const LOCKED_TEMPLATE = [
  "CHARACTER IDENTITY LOCK: keep the cast.",
  "SCENE GEOMETRY LOCK: keep one physically coherent location with unchanged windows.",
  "PRODUCT SHAPE LOCK: keep the product.",
  "LIP-SYNC LOCK: lips match the words.",
  "Audio: generate native speech for the approved voice-only dialogue below, with subtle real room ambience.",
  'Spoken dialogue (voice only, exact wording, zh-CN, warm confident): "早上一杯热咖啡。"',
  "Do not render subtitles, captions, on-screen text, or a music bed.",
].join("\n");

test("P0 出帧：换地点那一帧换用「换地点版」连续性锁，前帧只管人、衣着与光线；提交时重排入参、重做都沿用", () => {
  const plans = oldStoryboardFrames({ prompt: "通勤保温杯", productImageCount: 2, shotCards: DIRECTED });
  const [, kitchen, office, desk] = plans.map((plan) => plan.prompt);
  assert.ok(office.includes(STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK));
  assert.doesNotMatch(office, /CONTINUITY LOCK: keep the same room/);
  assert.match(office, /image 3 = previous storyboard keyframe — same person, wardrobe and light only; this frame is a new location, not its room/);
  for (const prompt of [kitchen, desk]) {
    assert.match(prompt, /CONTINUITY LOCK: keep the same room/);
    assert.match(prompt, /previous approved storyboard keyframe — continuity only \(same room/);
  }
  const inputs = [
    { url: "p1", role: "product" as const },
    { url: "f2", role: "prior_frame" as const },
  ];
  assert.match(applyStoryboardReferenceRoles(office, inputs), /image 2 = previous storyboard keyframe — same person, wardrobe and light only/);
  const regenerated = buildRegeneratedStoryboardFramePrompt({
    story: "通勤保温杯",
    durationSec: 15,
    aspectRatio: "9:16",
    ordinal: 2,
    beat: plans[2].beat,
    shotCard: readShotCardFromFramePrompt(office),
    inputs,
  });
  assert.ok(regenerated.includes(STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK));
  assert.match(regenerated, /image 2 = previous storyboard keyframe — same person, wardrobe and light only/);
});

test("P0 派发（Shuyu）：画外音段去掉口型锁并写明没人开口；段内换地点时场景锁只管同一地点、镜头标硬切到新地点；参考图写清只取什么", () => {
  const base = { aspectRatio: "9:16", story: "通勤保温杯", beats: STORYBOARD_BEATS_SHORT, productPhotoCount: 2, totalDurationSec: 15, fromSec: 0, toSec: 15 };
  const out = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE, { ...base, shotCards: DIRECTED });
  assert.doesNotMatch(out, /LIP-SYNC LOCK/);
  assert.match(out, /^SPEECH TIMING: one off-screen narrator only, and nobody on screen speaks or moves their lips; .* by 14s;/m);
  assert.match(out, /^SCENE GEOMETRY LOCK: within each location keep/m);
  assert.doesNotMatch(out, /keep one physically coherent location/);
  assert.match(out, /^8-11s · shot 3 \(hard cut to a new location\): from storyboard keyframe 3 \(reference image 5\)\. New location: office desk\. Action: /m);
  assert.doesNotMatch(out, /Voice: /, "谁说话不逐镜写，段里一句写清");
  assert.match(out, /images 1-2 are real photos of the product — copy only the product itself \(shape, colors, printed marks\), not their background, surface, hands, props, price tags or watermarks\./);
  assert.match(out, /each is the first moment of its shot: match its people, location, wardrobe, light and framing, then play the action forward from it\./);
  assert.match(out, /^CHARACTER IDENTITY LOCK/m);

  const kitchenOnly = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE, { ...base, shotCards: [DIRECTED[0], DIRECTED[1], null, null] });
  assert.match(kitchenOnly, /^SCENE GEOMETRY LOCK: keep one physically coherent location/m, "不换地点的段场景锁原样");

  const onCamera = DIRECTED.map((card, index) =>
    card.replace(/Voice: [^.]+\./u, index === 0 ? "Voice: the presenter says it on camera." : "Voice: off-screen narrator only."),
  );
  const presenter = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE, { ...base, personCount: 1, shotCards: onCamera });
  assert.match(presenter, /^LIP-SYNC LOCK/m);
  assert.match(presenter, /SPEECH TIMING: one voice only: the presenter speaks on camera in shot 1 and the same voice continues off screen in the other shots;/);
  assert.match(presenter, /Image 3 is the presenter reference photo — the on-camera person must be this exact person \(same face, hair, skin tone and build\); wardrobe and setting follow the keyframes\./);

  const silent = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE.replace(/^Spoken dialogue.*$/m, ""), { ...base, shotCards: DIRECTED });
  assert.doesNotMatch(silent, /SPEECH TIMING/);
  assert.match(silent, /^LIP-SYNC LOCK/m, "没有口播就不动口型锁");

  const legacy = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE, { ...base, shotCards: CARDS });
  assert.match(legacy, /^SPEECH TIMING: one narrator only;/m, "10-28 的旧卡没写谁说话：旁白时间窗同初版");
  assert.match(legacy, /^LIP-SYNC LOCK/m);
  assert.match(legacy, /^SCENE GEOMETRY LOCK: keep one physically coherent location/m);
});

test("P0 派发：30 秒第二段从换地点那一帧开场——段首换地点不算段内换地点，场景锁原样", () => {
  const five = [
    ...DIRECTED,
    "Starts on: whole cup centered. Action: she sips from the cup. Ends on: whole cup centered. Voice: no narration in this shot. Shot: 100mm macro. Camera: low angle, locked off. Composition: cup centered. Sound: quiet office.",
  ];
  const out = groundSegmentPromptInStoryboard(LOCKED_TEMPLATE, {
    aspectRatio: "9:16", story: "通勤保温杯", beats: STORYBOARD_BEATS_LONG, productPhotoCount: 2,
    totalDurationSec: 30, fromSec: 15, toSec: 30, shotCards: five,
  });
  assert.match(out, /^0-3s · shot 1: from storyboard keyframe 3 \(reference image 5\)\. New location: office desk\./m);
  assert.match(out, /^SCENE GEOMETRY LOCK: keep one physically coherent location/m);
});

/// 2026-12-31 改了：创作台的提交指纹就是整份请求体，口播稿也在里面。以前不算，改了稿子再点，回放的还是照旧稿写的那一份
test("P0 接线：创作台把口播稿带给故事板，改了稿子就是新的一次提交；service 只交给写手，不进幂等哈希", async () => {
  const body = (voiceoverScript: string) =>
    JSON.stringify(storyboardRequestBody({ prompt: "通勤保温杯", photos: [], options: { ...DEFAULT_CREATE_OPTIONS, voiceoverScript }, spokenLanguage: "zh-CN" }, null));
  const first = attemptFor(null, body("早上那口水还是热的。"));
  assert.equal(attemptFor(first, body("早上那口水还是热的。")).key, first.key);
  assert.notEqual(attemptFor(first, body("一路都不漏。")).key, first.key);
  const service = await readFile("src/lib/video-generation/storyboard-service.ts", "utf8");
  assert.match(service, /voiceoverScript: input\.voiceoverScript \?\? null,/);
  const hash = service.slice(service.indexOf("function requestHash("), service.indexOf("function resolveStoryboardPersonImages"));
  assert.ok(hash.length > 0);
  assert.doesNotMatch(hash, /voiceover/);
});
