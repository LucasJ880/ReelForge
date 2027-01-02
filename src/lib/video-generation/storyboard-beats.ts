/**
 * 故事板镜头节奏：英文原句存在每一帧上（出图提示词里也有）。2026-11-17 之前的老故事板一轮四帧或五帧，
 * 那两套节奏原句现在只有测试的夹具还要（tests/helpers/old-storyboard-frames.ts）；界面不再显示节奏名。
 * 纯数据模块，不得引入服务端依赖。
 */

/** 导演线路的故事板只有一帧：开场画面（主动作发生之前的那一刻）。 */
export const DIRECTOR_OPENING_FRAME_BEAT = "opening frame · the moment before the action starts";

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
