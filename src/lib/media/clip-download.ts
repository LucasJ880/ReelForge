import { copyFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { stepTimeout, StitchBudgetExceededError, type MediaBudget } from "@/lib/media/stitch-pipeline";
import { CLIP_SOURCE_GONE } from "@/lib/video-generation/stitch-failure";

/// 断了就地再试，隔这么久各一次：这条片的生成费已经付了，断一秒线不该让整条重来
let retryDelaysMs: readonly number[] = [500, 2_000, 5_000];

/** 测试里不真的等。 */
export function setDownloadRetryDelaysForTests(delays: readonly number[]): () => void {
  const previous = retryDelaysMs;
  retryDelaysMs = delays;
  return () => {
    retryDelaysMs = previous;
  };
}

/// 地址过期、文件被删、不给看：马上再要一次也是一样
const GONE_STATUSES = new Set([401, 403, 404, 410]);
const BUSY_STATUSES = new Set([408, 429]);

/** 片段在对方那边已经拿不到了。 */
export class ClipSourceGoneError extends Error {
  constructor(index: number, status: number) {
    super(`${CLIP_SOURCE_GONE}: clip #${index} is no longer available at its source (${status})`);
    this.name = "ClipSourceGoneError";
  }
}

/** 断线、没收全、对方一时忙：马上再来一次多半就好。 */
class InterruptedDownloadError extends Error {}

type DownloadOptions = {
  index: number;
  budget?: MediaBudget;
  /// 只试一次：Logo 这类点缀没有也能成片，不值得拿成片的时间去等
  once?: boolean;
};

/**
 * 把一个片段（或 Logo）存成本地文件。支持 http(s) 和 file://（尾卡缓存、品牌封装裁尾产物）。
 * 错误信息只带片段序号与 HTTP 状态，不带地址（签名参数不进日志 / 库字段）。
 */
export async function downloadToFile(url: string, dest: string, options: DownloadOptions): Promise<void> {
  if (url.startsWith("file://")) {
    await copyFile(fileURLToPath(url), dest);
    return;
  }
  for (const delayMs of options.once ? [] : retryDelaysMs) {
    try {
      await writeFile(dest, await fetchOnce(url, options));
      return;
    } catch (error) {
      if (!(error instanceof InterruptedDownloadError)) throw error;
      console.warn(`[stitch] ${error.message}; retrying in ${delayMs}ms`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  await writeFile(dest, await fetchOnce(url, options));
}

async function fetchOnce(url: string, { index, budget }: DownloadOptions): Promise<Buffer> {
  const { timeoutMs, capped } = stepTimeout(budget, "download", 1);
  let response: Response;
  let body: Buffer;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    /// 正文也在这里面读：断在半路、少给了字节（fetch 自己会核对长度）、读到一半超时，和连不上是一回事
    body = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const { name, message, cause } = error as Error & { cause?: { code?: string } };
    if (name === "TimeoutError" || name === "AbortError") {
      if (capped) throw new StitchBudgetExceededError("download");
      /// 等满了还没收完：不占着合成的名额原地再等一轮，放回队列过一会儿再来
      throw new Error(`下载段失败：clip #${index} timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    const reason = [message, cause?.code].filter(Boolean).join(" ").replace(/https?:\/\/\S+/g, "<url>");
    throw new InterruptedDownloadError(`下载段失败：clip #${index} ${reason}`);
  }
  if (GONE_STATUSES.has(response.status)) throw new ClipSourceGoneError(index, response.status);
  if (!response.ok) {
    const message = `下载段失败：clip #${index} (${response.status} ${response.statusText})`;
    throw response.status >= 500 || BUSY_STATUSES.has(response.status)
      ? new InterruptedDownloadError(message)
      : new Error(message);
  }
  return body;
}
