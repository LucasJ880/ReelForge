/**
 * 故事板镜头节奏：英文原句存在每一帧上（出图提示词里也有），界面按语言显示译名（客户读）。四帧、五帧那两套是
 * 2026-11-17 之前的老故事板用的，只为读旧记录。
 * 纯数据模块——服务端 storyboard-service 与客户端分镜面板共用，不得引入服务端依赖。
 */
import type { Locale } from "@/i18n/config";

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

/** 导演线路的故事板只有一帧：开场画面（主动作发生之前的那一刻）。 */
export const DIRECTOR_OPENING_FRAME_BEAT = "opening frame · the moment before the action starts";

type KnownBeat =
  | (typeof STORYBOARD_BEATS_SHORT)[number]
  | (typeof STORYBOARD_BEATS_LONG)[number]
  | typeof DIRECTOR_OPENING_FRAME_BEAT;

const BEAT_LABELS: Record<Locale, Record<KnownBeat, string>> = {
  "en-US": {
    "0–3s · immediate problem or desire hook": "0–3s · Hook: the problem or the want",
    "3–7s · faithful product reveal": "3–7s · Product reveal",
    "7–11s · simple product demonstration and proof": "7–11s · Demo and proof",
    "11–15s · resolved result with clean CTA-safe composition": "11–15s · Payoff, with room for the call to action",
    "opening hook": "Opening hook",
    "faithful product reveal": "Product reveal",
    "first demonstration beat": "First demo beat",
    "proof and resolved result": "Proof and payoff",
    "clean CTA-safe closing composition": "Closing frame, with room for the call to action",
    [DIRECTOR_OPENING_FRAME_BEAT]: "Opening frame · the moment before the action starts",
  },
  "fr-CA": {
    "0–3s · immediate problem or desire hook": "0–3\u00a0s · Accroche\u00a0: le problème ou l'envie",
    "3–7s · faithful product reveal": "3–7\u00a0s · Le produit apparaît",
    "7–11s · simple product demonstration and proof": "7–11\u00a0s · Démonstration et preuve",
    "11–15s · resolved result with clean CTA-safe composition": "11–15\u00a0s · Résultat, avec de la place pour l'appel à l'action",
    "opening hook": "Accroche",
    "faithful product reveal": "Le produit apparaît",
    "first demonstration beat": "Première démonstration",
    "proof and resolved result": "Preuve et résultat",
    "clean CTA-safe closing composition": "Image de fin, avec de la place pour l'appel à l'action",
    [DIRECTOR_OPENING_FRAME_BEAT]: "Image d'ouverture · juste avant que l'action commence",
  },
  "zh-CN": {
    "0–3s · immediate problem or desire hook": "0–3 秒 · 开场钩子：痛点或期待",
    "3–7s · faithful product reveal": "3–7 秒 · 产品亮相（忠于实物）",
    "7–11s · simple product demonstration and proof": "7–11 秒 · 使用演示与效果证明",
    "11–15s · resolved result with clean CTA-safe composition": "11–15 秒 · 效果收尾（留出行动号召位置）",
    "opening hook": "开场钩子",
    "faithful product reveal": "产品亮相（忠于实物）",
    "first demonstration beat": "第一段使用演示",
    "proof and resolved result": "效果证明与收尾",
    "clean CTA-safe closing composition": "收尾画面（留出行动号召位置）",
    [DIRECTOR_OPENING_FRAME_BEAT]: "开场画面 · 主动作发生之前的那一刻",
  },
};

/** 已知节奏给译名；未知的（旧数据或自定义）原样显示。 */
export function storyboardBeatLabel(beat: string, locale: Locale): string {
  const labels: Partial<Record<string, string>> = BEAT_LABELS[locale];
  return labels[beat] ?? beat;
}

/// 旧镜头卡（存在老故事板的帧提示词里）：地点和上一张不同的卡以这个前缀开头，重做那一帧时换「换地点版」连续性锁。
export const SHOT_CARD_NEW_LOCATION_PREFIX = "New location: ";

/// 视频 provider（providers/shuyu-video-provider.ts）发出的是 `${prompt}\nNegative constraints: ${negativePrompt}`。
/// 重做一段时算提示词还装得下多少字，要把这条尾巴算进去；分隔符在这里定一份，测试读 provider 源码盯它不漂移。
export const NEGATIVE_CONSTRAINTS_SEPARATOR = "\nNegative constraints: ";

/**
 * 单条视频参考图的分组布局：派发时把各组张数和用的张数上限随 directorPlan 写回（`referenceLayout`），
 * 重试 / 重做按同一个上限截断——不靠位置猜。切片、主播两组只有老片子才有。
 */
export interface StoryboardReferenceLayout {
  productPhotoCount: number;
  anchorCount: number;
  personCount: number;
  frameCount: number;
  limit: number;
}

function layoutCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** 从持久化的 directorPlan（任意 JSON）读 referenceLayout；没有或坏数据 → null。 */
export function readStoryboardReferenceLayout(directorPlan: unknown): StoryboardReferenceLayout | null {
  if (!directorPlan || typeof directorPlan !== "object" || Array.isArray(directorPlan)) return null;
  const raw = (directorPlan as { referenceLayout?: unknown }).referenceLayout;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const productPhotoCount = layoutCount(record.productPhotoCount);
  const anchorCount = layoutCount(record.anchorCount);
  const personCount = layoutCount(record.personCount);
  const frameCount = layoutCount(record.frameCount);
  const limit = layoutCount(record.limit);
  if (
    productPhotoCount === null ||
    anchorCount === null ||
    personCount === null ||
    frameCount === null ||
    limit === null ||
    limit < 1
  ) {
    return null;
  }
  return { productPhotoCount, anchorCount, personCount, frameCount, limit };
}
