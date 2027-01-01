/// 第 1 次没写进去之后，隔这么久各再试一次，一共要撑过 15 秒：Prisma 的连接池每 15 秒才核对一次连接还活不活着，
/// 数据库把连接断掉之后，坏连接在那之前会一直被递出来，试得再密也没用（2027-01-01 用真 Postgres 量过，最长 14.7 秒）
let delaysMs: readonly number[] = [100, 400, 1_500, 3_000, 3_500, 4_000, 4_000];

/**
 * 关键的一笔写库：数据库抖一下就会丢片子或丢额度的地方用（供应商已受理的任务号、已扣额度的标记）。
 * 写入必须可以重复执行（条件更新）：上一次可能其实已经写进去了，只是没等到回音。
 */
export async function retryWrite<T>(label: string, write: () => Promise<T>): Promise<T> {
  for (const delayMs of delaysMs) {
    try {
      return await write();
    } catch (error) {
      console.warn(`[retry-write] ${label} failed, retrying in ${delayMs}ms:`, error instanceof Error ? error.name : "error");
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return write();
}

/** 测试里不真的等。 */
export function setRetryWriteDelaysForTests(delays: readonly number[]): () => void {
  const previous = delaysMs;
  delaysMs = delays;
  return () => {
    delaysMs = previous;
  };
}
