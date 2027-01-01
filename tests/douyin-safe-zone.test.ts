/**
 * 竖版成片的界面安全区：抖音一份，TikTok / Reels / Shorts / 不限平台共用一份。
 * 2026-12-31 有意改：以前只有抖音让位，别的平台字幕离底边 150 像素，正好被按钮和文案盖住。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { targetPlatformSchema, unifiedVideoGenerationRequestSchema } from "../src/lib/schemas/unified-input";
import { renderAssCaptions, type CaptionCue } from "../src/lib/video-generation/audio-post-production";
import {
  captionMarginsFor,
  DOUYIN_SAFE_ZONE,
  isDouyinPlatform,
  platformSafeZone,
  safeAreaNotesFor,
  VERTICAL_SAFE_ZONE,
} from "../src/lib/video-generation/platform-safe-zone";

const cues: CaptionCue[] = [{ index: 1, text: "一拧即开，随时补水", startMs: 0, endMs: 2000 }];

function captionStyle(ass: string) {
  const line = ass.split("\n").find((row) => row.startsWith("Style: Captions,"));
  assert.ok(line);
  const fields = line.split(",");
  /// …, Alignment, MarginL, MarginR, MarginV, Encoding
  return {
    alignment: Number(fields.at(-5)),
    marginL: Number(fields.at(-4)),
    marginR: Number(fields.at(-3)),
    marginV: Number(fields.at(-2)),
  };
}

test("[douyin] 平台枚举接受 douyin，创作请求可以带 platform: douyin", () => {
  assert.equal(targetPlatformSchema.parse("douyin"), "douyin");
  assert.deepEqual(targetPlatformSchema.options, [
    "tiktok",
    "instagram_reels",
    "youtube_shorts",
    "generic_vertical",
    "douyin",
  ]);
  const parsed = unifiedVideoGenerationRequestSchema.safeParse({
    userType: "business",
    rawPrompt: "给保温杯拍一条 15 秒的抖音广告",
    attachments: [],
    selectedDuration: 15,
    selectedAspectRatio: "9:16",
    selectedBrandEndingMode: "none",
    platform: "douyin",
  });
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  assert.equal(targetPlatformSchema.safeParse("kuaishou").success, false);
});

test("安全区：抖音用自己的数字；没选平台和其它竖版平台共用盖得最多的那一份", () => {
  assert.deepEqual(DOUYIN_SAFE_ZONE, { topRatio: 0.1, bottomRatio: 0.2, leftRatio: 0.04, rightRatio: 0.14, captionLeftRatio: 0.04 });
  assert.deepEqual(VERTICAL_SAFE_ZONE, { topRatio: 0.15, bottomRatio: 0.35, leftRatio: 0.06, rightRatio: 0.18, captionLeftRatio: 0.18 });
  assert.equal(isDouyinPlatform("douyin"), true);
  assert.equal(isDouyinPlatform("Douyin "), true);
  assert.equal(isDouyinPlatform("tiktok"), false);
  assert.equal(isDouyinPlatform(null), false);
  assert.equal(platformSafeZone("douyin"), DOUYIN_SAFE_ZONE);
  for (const platform of [null, undefined, "generic_vertical", "tiktok", "instagram_reels", "youtube_shorts"]) {
    assert.equal(platformSafeZone(platform), VERTICAL_SAFE_ZONE, String(platform));
  }
});

test("竖版字幕边距：让开底部的文案区和右侧按钮列，顶部让开页签；横版、方版没有界面遮挡", () => {
  const vertical = { width: 1080, height: 1920 };
  /// 官方规范里盖得最多的：YouTube 顶部 288、右侧 192、底部 672 像素；两边留一样宽，字幕居中
  const bottom = captionMarginsFor({ ...vertical, position: "bottom" });
  assert.deepEqual(bottom, { marginL: 195, marginR: 195, marginV: 687 });
  assert.ok(bottom.marginV >= 672 && bottom.marginR >= 192);
  const top = captionMarginsFor({ ...vertical, position: "top" });
  assert.deepEqual(top, { marginL: 195, marginR: 195, marginV: 288 });
  for (const platform of ["generic_vertical", "tiktok", "instagram_reels", "youtube_shorts"]) {
    assert.deepEqual(captionMarginsFor({ ...vertical, platform, position: "bottom" }), bottom, platform);
    assert.deepEqual(captionMarginsFor({ ...vertical, platform, position: "top" }), top, platform);
  }

  assert.deepEqual(captionMarginsFor({ ...vertical, platform: "douyin", position: "bottom" }), { marginL: 80, marginR: 152, marginV: 399 });
  assert.equal(captionMarginsFor({ ...vertical, platform: "douyin", position: "top" }).marginV, 192);

  /// 横版 / 方版在信息流里上下留黑，平台界面盖不到画面：哪个平台都一样
  for (const frame of [{ width: 1920, height: 1080 }, { width: 1080, height: 1080 }]) {
    for (const platform of [null, "douyin", "tiktok"]) {
      assert.deepEqual(captionMarginsFor({ ...frame, platform, position: "bottom" }), { marginL: 80, marginR: 80, marginV: 90 });
    }
  }
});

test("字幕烧录用的就是这些边距；选哪个竖版平台都一样，只有抖音不同", () => {
  const options = { aspectRatio: "9:16" as const, position: "bottom" as const, style: "word_by_word" as const };
  const generic = renderAssCaptions(cues, options);
  assert.deepEqual(captionStyle(generic), { alignment: 2, marginL: 195, marginR: 195, marginV: 687 });
  for (const platform of [null, "tiktok", "instagram_reels", "youtube_shorts", "generic_vertical"]) {
    assert.equal(renderAssCaptions(cues, { ...options, platform }), generic, String(platform));
  }

  const douyin = renderAssCaptions(cues, { ...options, platform: "douyin" });
  const style = captionStyle(douyin);
  assert.deepEqual(style, { alignment: 2, marginL: 80, marginR: 152, marginV: 399 });
  /// 只有边距不同，其余（字号、事件）一样
  assert.equal(douyin.replace(",80,152,399,1", ",195,195,687,1"), generic);
  /// karaoke 样式行同样带安全区边距
  const karaoke = renderAssCaptions(
    [{ ...cues[0], words: [{ text: "一拧即开", startMs: 0, endMs: 1000 }, { text: "随时补水", startMs: 1000, endMs: 2000 }] }],
    { ...options, style: "karaoke", platform: "douyin", language: "zh-CN" },
  );
  const karaokeLine = karaoke.split("\n").find((row) => row.startsWith("Style: Karaoke,"));
  assert.ok(karaokeLine?.endsWith(`,${style.marginL},${style.marginR},${style.marginV},1`));
  /// 横版抖音不改
  assert.equal(
    renderAssCaptions(cues, { ...options, aspectRatio: "16:9", platform: "douyin" }),
    renderAssCaptions(cues, { ...options, aspectRatio: "16:9" }),
  );
});

test("顶部字幕：左上角标、右上 Logo 占了位置时往下排，底部字幕不受影响", () => {
  const options = { aspectRatio: "9:16" as const, style: "word_by_word" as const, topInset: 420 };
  assert.equal(captionStyle(renderAssCaptions(cues, { ...options, position: "top" })).marginV, 420);
  assert.equal(captionStyle(renderAssCaptions(cues, { ...options, position: "top", topInset: 100 })).marginV, 288, "没有安全线低就不用它");
  assert.equal(captionStyle(renderAssCaptions(cues, { ...options, position: "bottom" })).marginV, 687);
});

test("[douyin] 导演方案的安全区说明按平台走，合成器把订单的目标平台交给管线", () => {
  const generic = safeAreaNotesFor("tiktok");
  assert.match(generic, /bottom 35%/);
  assert.match(generic, /top 15%/);
  assert.match(generic, /right-hand 18%/);
  assert.match(generic, /left-hand 6%/);
  assert.equal(safeAreaNotesFor(null), generic);
  const douyin = safeAreaNotesFor("douyin");
  assert.match(douyin, /bottom 20%/);
  assert.match(douyin, /right-hand 14%/);
  assert.match(douyin, /Douyin/);

  const composer = readFileSync("src/lib/services/stitch-composer.ts", "utf8");
  /// 2026-11-10：多取一个 createdById（片尾落款的 Logo 按成片主人取）
  assert.match(composer, /deliveryOrder: \{ select: \{ productInput: true, targetPlatform: true, createdById: true \} \}/);
  /// assembly / legacy 两条分支都带上平台（b-roll 分支 2026-11-16 随线路删除，认出来就明确失败）
  assert.equal(composer.match(/^\s+platform,$/gm)?.length, 2);
  const pipeline = readFileSync("src/lib/media/stitch-pipeline.ts", "utf8");
  assert.match(pipeline, /platform: input\.platform \?\? null/);
  assert.match(pipeline, /shouldBurnAiBadge\(\{ platform: input\.platform, explicit: input\.aiBadge \}\)/);
});
