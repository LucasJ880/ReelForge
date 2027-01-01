import assert from "node:assert/strict";
import test from "node:test";
import {
  STATUS_GIVE_UP_AFTER_DEADLINE_MIN,
  STATUS_GIVE_UP_ERRORS,
  WATCHDOG_STALLED_PREFIX,
  WATCHDOG_STALLED_USER_ERROR,
  WATCHDOG_TIMEOUT_PREFIX,
  WATCHDOG_TIMEOUT_USER_ERROR,
  detectProviderStall,
  providerStallMin,
  shouldGiveUpOnStatus,
  videoJobDeadlineMin,
} from "../src/lib/services/video-watchdog";

/**
 * Watchdog 双信号纯函数测试（INV-1 判定逻辑本体）。
 *
 * 信号 A（失联太久）：连续很多次问不到供应商，而且早过了 timeoutAt → 超时
 * 信号 B（provider 僵死）：provider 报 running 且 updated_at 距 created_at
 *   从未推进、任务已存在超过 PROVIDER_STALL_MIN → 僵死
 */

const NOW = new Date("2026-07-13T02:00:00Z");
const MIN = 60_000;

/// ---------- 信号 A ----------

/// 2026-12-31 起信号 A 是「失联太久」而不是「过点就判死」：一成多的正常片子在 timeoutAt 之后才出完，
/// 以前那时只要一次查不到就判失败、片子白付。现在要连着很多次问不到，而且早过了点。
const LONG_PAST_DEADLINE = { timeoutAt: new Date(NOW.getTime() - (STATUS_GIVE_UP_AFTER_DEADLINE_MIN + 1) * MIN) };

test("watchdog 信号 A：连着很多次问不到、又早过了 timeoutAt → 放弃", () => {
  assert.equal(shouldGiveUpOnStatus({ ...LONG_PAST_DEADLINE, pollErrors: STATUS_GIVE_UP_ERRORS }, NOW), true);
});

test("watchdog 信号 A：只差一样都不放弃", () => {
  assert.equal(shouldGiveUpOnStatus({ ...LONG_PAST_DEADLINE, pollErrors: STATUS_GIVE_UP_ERRORS - 1 }, NOW), false);
  const recentlyLate = { timeoutAt: new Date(NOW.getTime() - 5 * MIN) };
  assert.equal(shouldGiveUpOnStatus({ ...recentlyLate, pollErrors: 1 }, NOW), false);
  assert.equal(shouldGiveUpOnStatus({ ...recentlyLate, pollErrors: 500 }, NOW), false);
});

test("watchdog 信号 A：timeoutAt 为 null → 不由信号 A 处理（sweep createdAt 兜底）", () => {
  assert.equal(shouldGiveUpOnStatus({ timeoutAt: null, pollErrors: 500 }, NOW), false);
});

test("watchdog 信号 A：deadline 可配置（VIDEO_JOB_DEADLINE_MIN）", () => {
  const prev = process.env.VIDEO_JOB_DEADLINE_MIN;
  process.env.VIDEO_JOB_DEADLINE_MIN = "7";
  try {
    assert.equal(videoJobDeadlineMin(), 7);
  } finally {
    if (prev === undefined) delete process.env.VIDEO_JOB_DEADLINE_MIN;
    else process.env.VIDEO_JOB_DEADLINE_MIN = prev;
  }
});

/// ---------- 信号 B ----------

function unixSec(d: Date): number {
  return Math.floor(d.getTime() / 1000);
}

test("watchdog 信号 B：running + updated_at 从未推进 + 超过阈值 → 判僵死", () => {
  const createdAt = unixSec(
    new Date(NOW.getTime() - (providerStallMin() + 10) * MIN),
  );
  const verdict = detectProviderStall(
    {
      status: "processing",
      rawProviderResponse: {
        status: "running",
        created_at: createdAt,
        updated_at: createdAt,
      },
    },
    NOW,
  );
  assert.equal(verdict.stalled, true);
  assert.ok(verdict.detail, "僵死判定必须带证据 detail");
});

test("watchdog 信号 B：running 但 updated_at 有推进 → 不判僵死", () => {
  const createdAt = unixSec(new Date(NOW.getTime() - 20 * MIN));
  const verdict = detectProviderStall(
    {
      status: "processing",
      rawProviderResponse: {
        status: "running",
        created_at: createdAt,
        updated_at: createdAt + 60,
      },
    },
    NOW,
  );
  assert.equal(verdict.stalled, false);
});

test("watchdog 信号 B：还没到阈值时长 → 不判僵死（避免误杀刚提交任务）", () => {
  const createdAt = unixSec(
    new Date(NOW.getTime() - (providerStallMin() - 1) * MIN),
  );
  const verdict = detectProviderStall(
    {
      status: "processing",
      rawProviderResponse: {
        status: "running",
        created_at: createdAt,
        updated_at: createdAt,
      },
    },
    NOW,
  );
  assert.equal(verdict.stalled, false);
});

test("watchdog 信号 B：终态响应永不判僵死", () => {
  const createdAt = unixSec(new Date(NOW.getTime() - 60 * MIN));
  for (const status of ["completed", "failed"] as const) {
    const verdict = detectProviderStall(
      {
        status,
        rawProviderResponse: {
          created_at: createdAt,
          updated_at: createdAt,
        },
      },
      NOW,
    );
    assert.equal(verdict.stalled, false, `status=${status} 不应判僵死`);
  }
});

test("watchdog 信号 B：响应缺少时间戳字段 → 保守不判僵死", () => {
  const verdict = detectProviderStall(
    { status: "processing", rawProviderResponse: { status: "running" } },
    NOW,
  );
  assert.equal(verdict.stalled, false);
});

test("watchdog 信号 B：阈值可配置（PROVIDER_STALL_MIN）", () => {
  const prev = process.env.PROVIDER_STALL_MIN;
  process.env.PROVIDER_STALL_MIN = "3";
  try {
    const createdAt = unixSec(new Date(NOW.getTime() - 5 * MIN));
    const verdict = detectProviderStall(
      {
        status: "processing",
        rawProviderResponse: {
          status: "running",
          created_at: createdAt,
          updated_at: createdAt,
        },
      },
      NOW,
    );
    assert.equal(verdict.stalled, true, "5 分钟 > 3 分钟阈值应判僵死");
  } finally {
    if (prev === undefined) delete process.env.PROVIDER_STALL_MIN;
    else process.env.PROVIDER_STALL_MIN = prev;
  }
});

/// ---------- 用户文案守门 ----------

test("watchdog 用户文案不含内部术语；errorMessage 前缀机器可读", async () => {
  const { containsBannedPersonalTerm } = await import(
    "../src/lib/video-generation/personal-status"
  );
  assert.equal(containsBannedPersonalTerm(WATCHDOG_TIMEOUT_USER_ERROR), false);
  assert.equal(containsBannedPersonalTerm(WATCHDOG_STALLED_USER_ERROR), false);
  assert.ok(WATCHDOG_TIMEOUT_PREFIX.startsWith("[watchdog:"));
  assert.ok(WATCHDOG_STALLED_PREFIX.startsWith("[watchdog:"));
});
