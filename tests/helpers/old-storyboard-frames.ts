import {
  STORYBOARD_REGENERATION_LINE,
  composeStoryboardFrameInputImages,
} from "../../src/lib/video-generation/storyboard-frame-inputs";
import { buildRegeneratedStoryboardFramePrompt } from "../../src/lib/video-generation/storyboard-service";

/// 老故事板每一帧上存着的节奏原句：15 秒四帧、30 秒五帧
export const STORYBOARD_BEATS_SHORT = [
  "0–3s · immediate problem or desire hook",
  "3–7s · faithful product reveal",
  "7–11s · simple product demonstration and proof",
  "11–15s · resolved result with clean CTA-safe composition",
] as const;

export const STORYBOARD_BEATS_LONG = [
  "opening hook",
  "faithful product reveal",
  "first demonstration beat",
  "proof and resolved result",
  "clean CTA-safe closing composition",
] as const;

/**
 * 老的分帧故事板（一轮 4 / 5 帧，2026-11-17 起不再新建）在库里存的样子：每一帧的节奏和出帧提示词。
 * 用还在服役的「重做一帧」拼出来，去掉重做才有的那一行，就是当年建故事板时写下的原文。
 */
export function oldStoryboardFrames(input: {
  prompt: string;
  durationSec?: 15 | 30;
  productImageCount?: number;
  personImageCount?: number;
  /// 每一帧存着的镜头卡原文；省略 = 没有镜头卡的那一版
  shotCards?: readonly (string | null)[];
}): Array<{ ordinal: number; beat: string; prompt: string }> {
  const durationSec = input.durationSec ?? 15;
  const beats: readonly string[] = durationSec === 15 ? STORYBOARD_BEATS_SHORT : STORYBOARD_BEATS_LONG;
  const images = (name: string, count = 0) => Array.from({ length: count }, (_, index) => `${name}:${index + 1}`);
  return beats.map((beat, ordinal) => {
    const redone = buildRegeneratedStoryboardFramePrompt({
      story: input.prompt,
      durationSec,
      aspectRatio: "9:16",
      ordinal,
      beat,
      shotCard: input.shotCards?.[ordinal],
      inputs: composeStoryboardFrameInputImages({
        productImages: images("product", input.productImageCount),
        personImages: images("person", input.personImageCount),
        priorFrames: ordinal > 0 ? ["prior:1"] : [],
        isFirstFrame: ordinal === 0,
      }),
    });
    const prompt = redone.split("\n").filter((line) => line !== STORYBOARD_REGENERATION_LINE).join("\n");
    return { ordinal, beat, prompt };
  });
}
