import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildSegmentSubmitInput,
  segmentReferenceImageLimit,
} from "../src/lib/services/video-service";
import {
  STORYBOARD_BEATS_SHORT,
  groundSegmentPromptInStoryboard,
} from "../src/lib/video-generation/storyboard-beats";
import { groundingMatrixDigest } from "./fixtures/grounding-golden-matrix";

/**
 * P02-F(v)：参考图里有切片 / 主播时，提示词里的帧序号必须跳过它们；
 * 没有切片与主播时改写结果与改动前逐字节一致；重试 / 重做与首派用同一套张数。
 */

/// 改动前（P02-F(v) 之前）的代码跑出的摘要：变了就说明无切片 / 无主播的改写结果被改动了。
const GROUNDING_MATRIX_DIGEST_BEFORE = "a519bf8d93fc3bccaddb6a93ca8d258de8780b3f259aafe0bbfe6f3e0be91f9f";

test("无切片与主播：grounding 48 组输出与改动前逐字节一致（anchorCount / personCount 缺省或 0）", () => {
  assert.equal(groundingMatrixDigest(), GROUNDING_MATRIX_DIGEST_BEFORE);
});

test("grounding：帧序号跳过切片与主播，角色说明按序写清", () => {
  const out = groundSegmentPromptInStoryboard("PRODUCT SHAPE LOCK: keep it.", {
    aspectRatio: "9:16",
    story: "金毛在公园奔跑",
    beats: STORYBOARD_BEATS_SHORT,
    productPhotoCount: 2,
    anchorCount: 1,
    personCount: 1,
    totalDurationSec: 15,
    fromSec: 0,
    toSec: 15,
  });
  assert.match(
    out,
    /REFERENCE IMAGES: images 1-2 are real photos of the product — match it exactly\. Image 3 is a cut-out view of the same product — match it exactly\. Image 4 is the presenter reference photo — the on-camera person must be this exact person \(same face, hair, skin tone and build\)\. Images 5-8 are the approved storyboard keyframes in story order — match their people, location, wardrobe, light and framing\./,
  );
  assert.match(out, /^0-4s: recreate storyboard keyframe 1 \(reference image 5\)/m);
  assert.match(out, /^11-15s: recreate storyboard keyframe 4 \(reference image 8\)/m);

  const personOnly = groundSegmentPromptInStoryboard("PRODUCT SHAPE LOCK: keep it.", {
    aspectRatio: "9:16",
    story: "金毛在公园奔跑",
    beats: STORYBOARD_BEATS_SHORT,
    productPhotoCount: 0,
    personCount: 1,
    totalDurationSec: 15,
    fromSec: 0,
    toSec: 15,
  });
  assert.match(personOnly, /REFERENCE IMAGES: image 1 is the presenter reference photo/);
  assert.match(personOnly, /Images 2-5 are the approved storyboard keyframes in story order — match their people, location, wardrobe, light, framing and the product they show\./);
  assert.match(personOnly, /^0-4s: recreate storyboard keyframe 1 \(reference image 2\)/m);
});

/// 2026-11-17 之前按故事板帧派发的两段片：参考图、段提示词和张数都写在 brief 上，重试 / 重做只读这一份
const STORED_REFERENCES = [
  "https://a.test/real-0.jpg",
  "https://a.test/cutout-0.png",
  "https://a.test/person-p1.jpg",
  "https://a.test/frame-0.png",
  "https://a.test/frame-1.png",
  "https://a.test/frame-2.png",
  "https://a.test/frame-3.png",
  "https://a.test/frame-4.png",
];
const STORED_PROMPTS = [
  "9:16 vertical phone-style short film, 15s.\n0-3s: recreate storyboard keyframe 1 (reference image 4).",
  "9:16 vertical phone-style short film, 15s.\n9-15s: recreate storyboard keyframe 5 (reference image 8).",
];
const STORED_PLAN = {
  language: "zh-CN",
  targetDurationSec: 30,
  platform: "tiktok",
  strategySummary: { targetAudience: "宠物主", corePainPoint: "看不到狗在干嘛", emotionalAngle: "安心", keySellingPoints: ["第一视角"] },
  timelineScript: [{ fromSec: 0, toSec: 30, visual: "公园" }],
  segmentPlan: STORED_PROMPTS.map((seedancePrompt, segmentIndex) => ({
    segmentIndex, durationSec: 15, fromSec: segmentIndex * 15, toSec: (segmentIndex + 1) * 15, role: "hook", seedancePrompt, negativePrompt: "no text",
  })),
  editingPlan: {},
  referenceLayout: { productPhotoCount: 1, anchorCount: 1, personCount: 1, frameCount: 5, limit: 8 },
};

test("重试 / 重做：与首派同一套参考图与提示词（帧序号不错位），上限取首派写回的 limit", () => {
  const brief = {
    aspectRatio: "9:16",
    directorPlan: STORED_PLAN as never,
    referenceImageUrls: STORED_REFERENCES,
    videoGenerationPlan: null,
  };
  for (const segmentIndex of [0, 1]) {
    const retry = buildSegmentSubmitInput({ briefId: "brief-1", brief, segmentIndex, providerRequestKey: "k", model: "m" });
    assert.deepEqual(retry.options.referenceImages?.map((image) => image.url), STORED_REFERENCES);
    assert.equal(retry.options.prompt, STORED_PROMPTS[segmentIndex], "重试直接用首派写回的提示词");
    const redo = buildSegmentSubmitInput({ briefId: "brief-1", brief, segmentIndex, providerRequestKey: "k", model: "m", redoNote: "慢一点" });
    assert.deepEqual(redo.options.referenceImages?.map((image) => image.url), STORED_REFERENCES);
    assert.ok(redo.options.prompt.startsWith(STORED_PROMPTS[segmentIndex].split("\n")[0]));
  }

  // 首派上限 9（P02-F2 接线路值后）→ 重试也按 9 截，不再固定 8 把最后一帧丢掉
  const nine = Array.from({ length: 9 }, (_, i) => `https://a.test/ref-${i}.png`);
  const planWithNine = { ...STORED_PLAN, referenceLayout: { productPhotoCount: 2, anchorCount: 1, personCount: 1, frameCount: 5, limit: 9 } };
  const wide = buildSegmentSubmitInput({
    briefId: "brief-1",
    brief: { ...brief, directorPlan: planWithNine as never, referenceImageUrls: nine },
    segmentIndex: 0,
    providerRequestKey: "k",
    model: "m",
  });
  assert.equal(wide.options.referenceImages?.length, 9);
});

test("张数上限：显式参数 > 首派写回的 limit > 默认 8；旧计划没有 referenceLayout 时与改动前一样截 8", () => {
  assert.equal(segmentReferenceImageLimit(null), 8);
  assert.equal(segmentReferenceImageLimit({ segmentPlan: [] }), 8);
  assert.equal(segmentReferenceImageLimit({ referenceLayout: { productPhotoCount: 1, anchorCount: 0, personCount: 0, frameCount: 4, limit: 6 } }), 6);
  assert.equal(segmentReferenceImageLimit({ referenceLayout: { productPhotoCount: 1, anchorCount: 0, personCount: 0, frameCount: 4, limit: 6 } }, 5), 5);
  assert.equal(segmentReferenceImageLimit({ referenceLayout: { productPhotoCount: -1, limit: 6 } }), 8, "坏数据不采信");
});

test("接线：首派与重试的截断都走 segmentReferenceImageLimit，不再硬编码 slice(0, 8)", async () => {
  const service = await readFile("src/lib/services/video-service.ts", "utf8");
  assert.doesNotMatch(service, /slice\(0,\s*8\)/);
  assert.match(service, /segmentReferenceImageLimit\(brief\.directorPlan, options\.referenceImageLimit\)/);
  assert.match(service, /segmentReferenceImageLimit\(args\.brief\.directorPlan\)/);
});
