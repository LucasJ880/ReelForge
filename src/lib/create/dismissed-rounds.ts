import type { DeviceStorage } from "@/lib/create/device-storage";

/**
 * 商家在这台设备上说过「不用了」、先放着去做别的、退出过、或者已经拿去出片的那几轮故事板：打开创作页不再自动提。
 * 客户端安全：纯函数，存储由调用方传进来。
 */
const DISMISSED_STORYBOARDS_STORAGE_KEY = "aivora.dismissed-storyboards.v1";
const KEEP = 20;

export function loadDismissedStoryboardRunIds(storage: DeviceStorage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(DISMISSED_STORYBOARDS_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function markStoryboardRunDismissed(storage: DeviceStorage, runId: string): void {
  save(storage, [runId, ...others(storage, runId)]);
}

/** 又接着做它了：以后打开创作页照常带回来。 */
export function unmarkStoryboardRunDismissed(storage: DeviceStorage, runId: string): void {
  save(storage, others(storage, runId));
}

const others = (storage: DeviceStorage, runId: string) => loadDismissedStoryboardRunIds(storage).filter((id) => id !== runId);

function save(storage: DeviceStorage, runIds: string[]): void {
  try {
    storage.setItem(DISMISSED_STORYBOARDS_STORAGE_KEY, JSON.stringify(runIds.slice(0, KEEP)));
  } catch {
    // 存储不可用：那一轮下次打开还会再提一次
  }
}
