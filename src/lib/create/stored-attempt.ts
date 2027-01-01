import type { DeviceStorage } from "@/lib/create/device-storage";

/**
 * 一次提交的身份：提交了什么（fingerprint）、用的哪把幂等键、什么时候开始的。还没等到答复的才留着。
 *
 * 存在这台设备上，按账号分开：网断了、页面刷新、标签页关了再打开，同样的内容再提交用的还是同一把键，
 * 服务端就认得出是同一次，不会多出一条片。以前只存在当前标签页里，关掉就没了。
 *
 * 客户端安全：纯函数，存储由调用方传进来。
 */
export interface StoredAttempt {
  fingerprint: string;
  key: string;
  startedAt: number;
}

/// 隔了一天还没下文的提交不再接着用：那时商家想的多半是重新来一次
const MAX_AGE_MS = 24 * 60 * 60_000;

export function loadStoredAttempt(storage: DeviceStorage, storageKey: string, now = Date.now()): StoredAttempt | null {
  try {
    const parsed = JSON.parse(storage.getItem(storageKey) ?? "null") as Partial<StoredAttempt> | null;
    if (
      typeof parsed?.fingerprint === "string"
      && typeof parsed.key === "string"
      && typeof parsed.startedAt === "number"
      && now - parsed.startedAt < MAX_AGE_MS
    ) {
      return { fingerprint: parsed.fingerprint, key: parsed.key, startedAt: parsed.startedAt };
    }
  } catch {
    // 存储不可用或内容坏了：当作没有
  }
  return null;
}

export function persistStoredAttempt(storage: DeviceStorage, storageKey: string, attempt: StoredAttempt | null): void {
  try {
    if (attempt) storage.setItem(storageKey, JSON.stringify(attempt));
    else storage.removeItem(storageKey);
  } catch {
    // 存储写满了：断线重交时会换一把键，多写的那一轮不扣额度；同一份脚本换了键也拍不出第二条片（服务端守着）
  }
}

/** 现在要交这份内容：和上次一样就接着用原来的键，变了就是另一次提交，换一把。 */
export function attemptFor(
  previous: StoredAttempt | null,
  fingerprint: string,
  now = Date.now(),
  newKey: () => string = () => crypto.randomUUID(),
): StoredAttempt {
  return { fingerprint, key: previous?.fingerprint === fingerprint ? previous.key : newKey(), startedAt: now };
}
