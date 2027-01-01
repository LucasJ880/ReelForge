import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { retryWrite } from "../src/lib/services/retry-write";

/**
 * 供应商已经接了单，任务号却没写进库，这条片就找不回来了。数据库重启会把连接一起断掉，而 Prisma 的连接池
 * 15 秒才核对一次连接还活不活着，在那之前每一次都撞在坏连接上（2027-01-01 用真 Postgres 量过）。
 */

/** 定时器换成假的：记下一共等了多久，不真的等。 */
function fakeWaits(t: TestContext): { total: () => number } {
  let waited = 0;
  t.mock.method(globalThis, "setTimeout", ((run: () => void, ms: number) => {
    waited += ms;
    queueMicrotask(run);
    return 0;
  }) as unknown as typeof setTimeout);
  t.mock.method(console, "warn", () => undefined);
  return { total: () => waited };
}

test("dead connections are handed out for fifteen seconds: the write still gets through", async (t) => {
  const waits = fakeWaits(t);
  const value = await retryWrite("task number", async () => {
    if (waits.total() < 15_000) throw new Error("Server has closed the connection.");
    return "saved";
  });
  assert.equal(value, "saved");
});

test("a short hiccup costs a fraction of a second", async (t) => {
  const waits = fakeWaits(t);
  let tries = 0;
  await retryWrite("task number", async () => {
    tries += 1;
    if (tries === 1) throw new Error("connection reset");
  });
  assert.ok(waits.total() <= 200, `waited ${waits.total()} ms`);
});

/// 一次派发最坏要连着等两笔（受理没写进去、失败也没写进去），加上提交的 90 秒也要留在机器开拍预留的 150 秒里
test("a database that stays down is reported in time", async (t) => {
  const waits = fakeWaits(t);
  await assert.rejects(
    retryWrite("task number", async () => {
      throw new Error("still down");
    }),
    /still down/,
  );
  assert.ok(waits.total() < 20_000, `waited ${waits.total()} ms`);
});
