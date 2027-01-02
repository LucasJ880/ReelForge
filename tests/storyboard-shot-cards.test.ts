import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { storyboardRequestBody } from "../src/lib/create/creation-request";
import { attemptFor } from "../src/lib/create/stored-attempt";
import { SHOT_CARD_LINE_PREFIX, readShotCardFromFramePrompt } from "../src/lib/video-generation/shot-cards";
import {
  STORYBOARD_BEATS_LONG,
  STORYBOARD_BEATS_SHORT,
  storyboardBeatLabel,
} from "../src/lib/video-generation/storyboard-beats";
import {
  STORYBOARD_NEW_LOCATION_CONTINUITY_LOCK,
  STORYBOARD_STORY_CONTEXT_PREFIX,
  applyStoryboardReferenceRoles,
  readStoryContextFromFramePrompt,
} from "../src/lib/video-generation/storyboard-frame-inputs";
import { buildRegeneratedStoryboardFramePrompt } from "../src/lib/video-generation/storyboard-service";
import { oldStoryboardFrames } from "./helpers/old-storyboard-frames";

/**
 * 老故事板（2026-11-17 之前，一轮四帧或五帧）的帧提示词：重做旧的一帧时从里面读回故事和镜头卡。
 * 镜头卡（10-28 ~ 11-17，焦段 / 机位与运镜幅度 / 前中后景 / 动作 / 结束状态 / 同步声）沿用同一张；
 * 写卡的代码已经下线，这里的卡都是当年存下的原文。
 */

const CARDS = STORYBOARD_BEATS_SHORT.map(
  (_, index) =>
    `Action: one adult raises a hand 20cm to shield their eyes over two seconds. Ends on: family squints at the washed-out TV screen. Shot: ${24 + index * 10}mm shot ${index + 1}. Camera: chest-high beside the sofa, locked off. Composition: family foreground; glare-covered TV midground; zebra blind background left. Sound: quiet room tone, faint TV audio.`,
);

test("帧提示词：先写这一帧、故事只作连续性背景、单镜头硬约束；故事读得回来，没有那一行就 null", () => {
  const story = "一只金毛在公园奔跑，主人在手机上看项圈摄像头的第一视角画面。";
  const [first] = oldStoryboardFrames({ prompt: story });
  const lines = first.prompt.split("\n");
  assert.match(lines[0], /single continuous camera shot/);
  assert.match(lines[1], /^THIS FRAME 1\/4: /);
  assert.match(lines[2], /^STORY CONTEXT \(continuity only/);
  assert.match(first.prompt, /SINGLE SHOT LOCK: .*never a grid, panels, collage/);
  assert.equal(readStoryContextFromFramePrompt(first.prompt), story);
  assert.equal(readStoryContextFromFramePrompt("FORMAT: 9:16."), null);
  assert.equal(readStoryContextFromFramePrompt(`${STORYBOARD_STORY_CONTEXT_PREFIX}   `), null);
  assert.equal(readStoryContextFromFramePrompt(null), null);
});

test("界面上的节奏名按语言显示，未知的原样显示", () => {
  assert.equal(storyboardBeatLabel(STORYBOARD_BEATS_SHORT[0], "zh-CN"), "0–3 秒 · 开场钩子：痛点或期待");
  assert.equal(storyboardBeatLabel(STORYBOARD_BEATS_LONG[4], "en-US"), "Closing frame, with room for the call to action");
  assert.equal(storyboardBeatLabel(STORYBOARD_BEATS_LONG[4], "fr-CA"), "Image de fin, avec de la place pour l'appel à l'action");
  assert.equal(storyboardBeatLabel("custom beat", "zh-CN"), "custom beat");
});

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

/// 10-29 起的卡多写首态、地点、谁说话；地点和上一张不同的卡以 New location 开头
const DIRECTED = [
  "Starts on: woman at the counter, pot in her right hand, open empty cup. Action: she pours hot coffee into the cup. Ends on: cup full and steaming, pot set down. Voice: off-screen narrator only. Shot: 35mm medium shot. Camera: chest height, locked off. Composition: pot foreground, woman midground. Sound: coffee pouring.",
  "Starts on: cup full and steaming, pot set down. Action: her right hand twists the lid shut. Ends on: lid closed, hand resting on it. Voice: off-screen narrator only. Shot: 85mm close-up. Camera: counter height, slow 10cm push-in. Composition: cup centered. Sound: lid clicks.",
  "New location: office desk. Action: she unscrews the lid. Ends on: lid in her right hand, steam rising. Voice: off-screen narrator only. Shot: 50mm medium shot. Camera: eye level, locked off. Composition: laptop foreground. Sound: office tone.",
  "Starts on: lid in her right hand, steam rising. Action: steam drifts up. Ends on: whole cup centered. Voice: no narration in this shot. Shot: 100mm macro. Camera: low angle, locked off. Composition: cup centered. Sound: quiet office.",
];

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
