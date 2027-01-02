/**
 * 没做成的片里，哪几条商家点过「看过了」。没有地方按条存在账号上，就记在这台设备上、按账号分开；
 * 「全部看过了」另有账号上的时刻（Workspace.failuresAckedAt）。存的是逗号隔开的编号：快照是字符串，没变就不重画。
 */
type SeenStorage = Pick<Storage, "getItem" | "setItem">;

const storageKey = (account: string) => `aivora:failed-seen:${account}`;
const CHANGED = "aivora:failed-seen-changed";
/// 只留最近的这么多条：更早的早就过了「新的」那七天，留着没用
const KEPT = 200;

/** 读不到、浏览器不让用存储，都当没有。 */
export function readSeenFailures(storage: () => SeenStorage, account: string): string {
  try {
    return storage().getItem(storageKey(account)) ?? "";
  } catch {
    return "";
  }
}

export function saveSeenFailures(storage: () => SeenStorage, account: string, ids: readonly string[]): void {
  try {
    storage().setItem(storageKey(account), [...new Set(ids)].slice(-KEPT).join(","));
  } catch {
    /* 存不上，这一条就还留在「没做成」里：不丢东西 */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}

/** 这一页里点了、或者别的标签页里点了，都重读。 */
export function subscribeSeenFailures(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
