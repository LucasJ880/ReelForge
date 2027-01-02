import { useEffect, useSyncExternalStore } from "react";
import type { ExchangePulse } from "@/lib/exchange/pulse";

/** 成品库那一项旁边的记号：有片子在做就写几条；没有在做的、上次看过成品库之后又有新做好的，点一个点。没做成的不挂在这里。 */
export type LibraryMark = { kind: "making"; count: number } | { kind: "new" } | null;

export function libraryMark(
  pulse: Pick<ExchangePulse, "generating" | "queued" | "latestReady">,
  seenAt: string | null,
): LibraryMark {
  const making = pulse.generating + pulse.queued;
  if (making > 0) return { kind: "making", count: making };
  /// 时刻都是服务端给的 UTC ISO 串，直接比字符串
  return seenAt !== null && pulse.latestReady && pulse.latestReady.at > seenAt ? { kind: "new" } : null;
}

const KEY = "aivora:library-seen:";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function read(account: string): string | null {
  try {
    return window.localStorage.getItem(KEY + account);
  } catch {
    return null;
  }
}

function write(account: string, at: string) {
  try {
    window.localStorage.setItem(KEY + account, at);
  } catch {
    /* 存不了（隐私模式）：这台设备上就不点那个点 */
  }
  for (const listener of listeners) listener();
}

/** 「上次看过成品库」按账号记在这台设备上；第一次打开只从现在算起。 */
export function useLibraryMark(pulse: ExchangePulse, onLibrary: boolean): LibraryMark {
  const seenAt = useSyncExternalStore(subscribe, () => read(pulse.account), () => null);
  const latest = pulse.latestReady?.at;
  useEffect(() => {
    const seen = read(pulse.account);
    if (seen === null) write(pulse.account, pulse.at);
    else if (onLibrary && latest && latest > seen) write(pulse.account, latest);
  }, [pulse.account, pulse.at, latest, onLibrary]);
  const mark = libraryMark(pulse, seenAt);
  return onLibrary && mark?.kind === "new" ? null : mark;
}
