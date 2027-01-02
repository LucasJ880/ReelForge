import assert from "node:assert/strict";
import test from "node:test";
import {
  STATUS_GIVE_UP_AFTER_DEADLINE_MIN,
  STATUS_GIVE_UP_ERRORS,
  WATCHDOG_TIMEOUT_PREFIX,
  WATCHDOG_TIMEOUT_USER_ERROR,
  shouldGiveUpOnStatus,
  videoJobDeadlineMin,
} from "../src/lib/services/video-watchdog";

/**
 * Watchdog 纯函数测试（INV-1 判定逻辑本体）：
 * 连续很多次问不到供应商，而且早过了 timeoutAt → 超时。供应商说「在跑」的不判卡死。
 */

const NOW = new Date("2026-07-13T02:00:00Z");
const MIN = 60_000;

/// 2026-12-31 起是「失联太久」才放弃，不是「过点就判死」：一成多的正常片子在 timeoutAt 之后才出完，
/// 以前那时只要一次查不到就判失败、片子白付。现在要连着很多次问不到，而且早过了点。
const LONG_PAST_DEADLINE = { timeoutAt: new Date(NOW.getTime() - (STATUS_GIVE_UP_AFTER_DEADLINE_MIN + 1) * MIN) };

test("watchdog 失联太久：连着很多次问不到、又早过了 timeoutAt → 放弃", () => {
  assert.equal(shouldGiveUpOnStatus({ ...LONG_PAST_DEADLINE, pollErrors: STATUS_GIVE_UP_ERRORS }, NOW), true);
});

test("watchdog 失联太久：只差一样都不放弃", () => {
  assert.equal(shouldGiveUpOnStatus({ ...LONG_PAST_DEADLINE, pollErrors: STATUS_GIVE_UP_ERRORS - 1 }, NOW), false);
  const recentlyLate = { timeoutAt: new Date(NOW.getTime() - 5 * MIN) };
  assert.equal(shouldGiveUpOnStatus({ ...recentlyLate, pollErrors: 1 }, NOW), false);
  assert.equal(shouldGiveUpOnStatus({ ...recentlyLate, pollErrors: 500 }, NOW), false);
});

test("watchdog 失联太久：timeoutAt 为 null → 不在这里处理（sweep createdAt 兜底）", () => {
  assert.equal(shouldGiveUpOnStatus({ timeoutAt: null, pollErrors: 500 }, NOW), false);
});

test("watchdog：deadline 可配置（VIDEO_JOB_DEADLINE_MIN）", () => {
  const prev = process.env.VIDEO_JOB_DEADLINE_MIN;
  process.env.VIDEO_JOB_DEADLINE_MIN = "7";
  try {
    assert.equal(videoJobDeadlineMin(), 7);
  } finally {
    if (prev === undefined) delete process.env.VIDEO_JOB_DEADLINE_MIN;
    else process.env.VIDEO_JOB_DEADLINE_MIN = prev;
  }
});

test("watchdog 用户文案不含内部术语；errorMessage 前缀机器可读", async () => {
  const { containsBannedPersonalTerm } = await import(
    "../src/lib/video-generation/personal-status"
  );
  assert.equal(containsBannedPersonalTerm(WATCHDOG_TIMEOUT_USER_ERROR), false);
  assert.ok(WATCHDOG_TIMEOUT_PREFIX.startsWith("[watchdog:"));
});
