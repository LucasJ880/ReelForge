process.env.LLM_FORCE_MOCK = "true";

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  STORYBOARD_ROUNDS_PER_MONTH,
  TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY,
  TRIAL_OPENING_FRAMES_PER_DAY,
} from "../src/lib/config/quota-tiers";
import { db } from "../src/lib/db";
import { currentUsagePeriodKey } from "../src/lib/services/quota-service";
import { dailyWindowKey } from "../src/lib/services/rate-limit-service";
import { readStoredDirectorScript } from "../src/lib/video-generation/director-line";
import { takeStoryboardSlots } from "../src/lib/video-generation/storyboard-limits";
import {
  __test__ as storyboardTest,
  StoryboardRequestError,
  createStoryboardRun,
  regenerateStoryboardFrame,
} from "../src/lib/video-generation/storyboard-service";

import { approvedStoryboard } from "./helpers/film-dispatch";

/**
 * 写脚本、出开场画面的上限（2026-12-31）：以前只按小时限流，一个免费账号一晚上就能把大家共用的出图余额用完。
 * 这里守：每月按档位封顶、试用账号一天合起来封顶（每个账号另有自己的一份，用完合用的要告诉团队）、
 * 哪道没放行前面占的都还回去、内部账号与没开额度时不计。
 */

const LIMIT_ENV = [
  "QUOTA_ENFORCE", "STORYBOARD_CREATE_RATE_LIMIT_PER_HOUR", "STORYBOARD_FRAME_REGEN_RATE_LIMIT_PER_HOUR",
  "STORYBOARD_MONTHLY_LIMIT_TRIAL", "STORYBOARD_MONTHLY_LIMIT_STARTER", "STORYBOARD_MONTHLY_LIMIT_STUDIO", "TRIAL_OPENING_FRAMES_PER_DAY",
];

function patch(t: TestContext, model: unknown, patches: Record<string, unknown>) {
  const target = model as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(patches).map((key) => [key, target[key]]));
  Object.assign(target, patches);
  t.after(() => Object.assign(target, originals));
}

/** 一张真的会累计的计数表，和一个按档位回答的工作区。每小时的上限放到最大，不挡在前面。 */
function counters(t: TestContext, env: Record<string, string> = {}) {
  const saved = LIMIT_ENV.map((name) => [name, process.env[name]] as const);
  for (const name of LIMIT_ENV) delete process.env[name];
  Object.assign(process.env, { QUOTA_ENFORCE: "true", STORYBOARD_CREATE_RATE_LIMIT_PER_HOUR: "500", ...env });
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const counts = new Map<string, number>();
  const plans: Record<string, { planId: string | null; owner: { subscriptionTier: string } }> = {
    trial: { planId: "starter", owner: { subscriptionTier: "trial" } },
    starter: { planId: "starter", owner: { subscriptionTier: "free" } },
    studio: { planId: "studio", owner: { subscriptionTier: "free" } },
  };
  patch(t, db.workspace, {
    findUnique: async ({ where }: { where: { ownerId: string } }) => plans[where.ownerId.split("-")[0]!] ?? null,
  });
  patch(t, db.rateLimitBucket, {
    upsert: async ({ where }: { where: { bucketKey_windowKey: { bucketKey: string; windowKey: string } } }) => {
      const key = `${where.bucketKey_windowKey.bucketKey}@${where.bucketKey_windowKey.windowKey}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { count: counts.get(key) };
    },
    updateMany: async ({ where }: { where: { bucketKey: string; windowKey: string } }) => {
      const key = `${where.bucketKey}@${where.windowKey}`;
      const count = counts.get(key) ?? 0;
      if (count === 0) return { count: 0 };
      counts.set(key, count - 1);
      return { count: 1 };
    },
    create: async () => ({}),
    deleteMany: async () => ({ count: 1 }),
  });
  return {
    counts,
    month: (userId: string) => counts.get(`storyboard-month:user:${userId}@${currentUsagePeriodKey()}`) ?? 0,
    trialToday: () => counts.get(`storyboard-trial-frames:all@${dailyWindowKey()}`) ?? 0,
    framesToday: (userId: string) => counts.get(`storyboard-trial-frames:user:${userId}@${dailyWindowKey()}`) ?? 0,
    hour: (userId: string, action = "create") =>
      [...counts].filter(([key]) => key.startsWith(`storyboard-${action}:user:${userId}@`)).reduce((sum, [, count]) => sum + count, 0),
  };
}

const isRefusal = (reason?: string) => (error: unknown) => {
  assert.ok(error instanceof StoryboardRequestError, String(error));
  assert.deepEqual([error.code, error.status, error.details.reason], ["STORYBOARD_LIMIT_REACHED", 429, reason]);
  return true;
};

test("每月的轮数按档位封顶：用满之后的一轮被拒，也不多占名额", async (t) => {
  const meter = counters(t, { TRIAL_OPENING_FRAMES_PER_DAY: "100000" });
  for (const plan of ["trial", "starter", "studio"] as const) {
    const userId = `${plan}-1`;
    const max = STORYBOARD_ROUNDS_PER_MONTH[plan];
    for (let round = 0; round < max; round += 1) {
      /// 每小时、每天那两道另外测：这里占一次清一次
      await takeStoryboardSlots({ userId, action: "create" });
      for (const key of meter.counts.keys()) if (/^storyboard-(?:create|trial-frames:user):/.test(key)) meter.counts.delete(key);
    }
    await assert.rejects(takeStoryboardSlots({ userId, action: "create" }), isRefusal());
    assert.equal(meter.month(userId), max);
    assert.equal(meter.hour(userId), 0, "被每月那道拒的，不再占每小时的");
  }
  assert.ok(STORYBOARD_ROUNDS_PER_MONTH.trial < STORYBOARD_ROUNDS_PER_MONTH.starter);
});

test("重画一张不占每月的轮数；每月的上限可以用环境变量改，填得不对就用默认", async (t) => {
  const meter = counters(t, { STORYBOARD_MONTHLY_LIMIT_STARTER: "1" });
  await takeStoryboardSlots({ userId: "starter-1", action: "frame-regenerate" });
  assert.equal(meter.month("starter-1"), 0);
  await takeStoryboardSlots({ userId: "starter-1", action: "create" });
  await assert.rejects(takeStoryboardSlots({ userId: "starter-1", action: "create" }), isRefusal());
  for (const invalid of ["0", "-3", "abc", ""]) {
    process.env.STORYBOARD_MONTHLY_LIMIT_STARTER = invalid;
    await takeStoryboardSlots({ userId: "starter-1", action: "create" });
  }
});

test("试用账号一天合起来的出图上限：一轮算两张、重画算一张；挡住之后前面占的全还，付费账号不受影响", async (t) => {
  const meter = counters(t, { TRIAL_OPENING_FRAMES_PER_DAY: "5" });
  await takeStoryboardSlots({ userId: "trial-1", action: "create" });
  await takeStoryboardSlots({ userId: "trial-2", action: "create" });
  assert.equal(meter.trialToday(), 4);
  /// 只剩一张：一轮要两张，不够。占了一半的也要还
  await assert.rejects(takeStoryboardSlots({ userId: "trial-3", action: "create" }), isRefusal("TRIAL_DAILY_LIMIT"));
  assert.equal(meter.trialToday(), 4);
  assert.equal(meter.month("trial-3"), 0);
  await takeStoryboardSlots({ userId: "trial-1", action: "frame-regenerate" });
  await assert.rejects(takeStoryboardSlots({ userId: "trial-2", action: "frame-regenerate" }), isRefusal("TRIAL_DAILY_LIMIT"));
  await takeStoryboardSlots({ userId: "starter-1", action: "create" });
  assert.equal(meter.trialToday(), 5);

  /// 0 = 试用出图先停；没配或填错 = 默认
  process.env.TRIAL_OPENING_FRAMES_PER_DAY = "0";
  await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action: "frame-regenerate" }), isRefusal("TRIAL_DAILY_LIMIT"));
  await takeStoryboardSlots({ userId: "starter-1", action: "create" });
  process.env.TRIAL_OPENING_FRAMES_PER_DAY = "many";
  meter.counts.set(`storyboard-trial-frames:all@${dailyWindowKey()}`, TRIAL_OPENING_FRAMES_PER_DAY - 2);
  await takeStoryboardSlots({ userId: "trial-3", action: "create" });
  await assert.rejects(takeStoryboardSlots({ userId: "trial-3", action: "create" }), isRefusal("TRIAL_DAILY_LIMIT"));
});

test("一个试用账号一天只能用自己的那份：三个账号占不光大家合用的，别的试用账号照做", async (t) => {
  /// 每月的轮数放宽：这里要量的是每天那道
  const meter = counters(t, { STORYBOARD_MONTHLY_LIMIT_TRIAL: "100" });
  const mine = TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY;
  assert.ok(mine * 5 <= TRIAL_OPENING_FRAMES_PER_DAY, "a handful of accounts can't use up everyone's day");
  assert.ok(mine >= STORYBOARD_ROUNDS_PER_MONTH.trial * 2, "the whole month's rounds can be used on the first day");
  for (let round = 0; round < mine / 2; round += 1) await takeStoryboardSlots({ userId: "trial-1", action: "create" });
  const before = [...meter.counts];
  for (const action of ["create", "frame-regenerate"] as const) {
    await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action }), isRefusal("TRIAL_ACCOUNT_DAILY_LIMIT"));
  }
  assert.deepEqual([meter.framesToday("trial-1"), meter.trialToday()], [mine, mine]);
  assert.deepEqual([...meter.counts].filter(([, count]) => count > 0), before, "被拒的什么都没多占");
  await takeStoryboardSlots({ userId: "trial-2", action: "create" });
  await takeStoryboardSlots({ userId: "starter-1", action: "create" });
  assert.deepEqual([meter.framesToday("trial-2"), meter.framesToday("starter-1")], [2, 0]);
});

test("合用的那份用到四分之三、用完了都告诉团队；账号自己的用完、自己关掉试用出图的不吵", async (t) => {
  const alerts = t.mock.method(console, "error", () => undefined);
  const told = () =>
    alerts.mock.calls
      .map((call) => String(call.arguments[0]))
      .filter((line) => line.includes("trial_frames_used_up"))
      .map((line) => /用了四分之三|用完了/.exec(line)?.[0]);
  const meter = counters(t, { TRIAL_OPENING_FRAMES_PER_DAY: "0" });
  await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action: "create" }), isRefusal("TRIAL_DAILY_LIMIT"));
  process.env.TRIAL_OPENING_FRAMES_PER_DAY = "100";
  meter.counts.set(`storyboard-trial-frames:user:trial-1@${dailyWindowKey()}`, TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY);
  await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action: "create" }), isRefusal("TRIAL_ACCOUNT_DAILY_LIMIT"));
  meter.counts.set(`storyboard-trial-frames:all@${dailyWindowKey()}`, 72);
  await takeStoryboardSlots({ userId: "trial-2", action: "create" });
  assert.deepEqual(told(), []);
  /// 一轮两张，第 75 张落在这一轮中间：也要说，而且只说一次
  await takeStoryboardSlots({ userId: "trial-2", action: "create" });
  await takeStoryboardSlots({ userId: "trial-3", action: "create" });
  assert.deepEqual(told(), ["用了四分之三"]);
  meter.counts.set(`storyboard-trial-frames:all@${dailyWindowKey()}`, 100);
  await assert.rejects(takeStoryboardSlots({ userId: "trial-2", action: "create" }), isRefusal("TRIAL_DAILY_LIMIT"));
  assert.deepEqual(told(), ["用了四分之三", "用完了"]);
});

test("每小时那道没放行：每月与试用合计占的也还回去，说的是「太频繁」不是「用完了」", async (t) => {
  const meter = counters(t, { STORYBOARD_CREATE_RATE_LIMIT_PER_HOUR: "1" });
  await takeStoryboardSlots({ userId: "trial-1", action: "create" });
  await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action: "create" }), (error: unknown) => {
    assert.ok(error instanceof StoryboardRequestError);
    assert.equal(error.code, "RATE_LIMITED");
    return true;
  });
  assert.deepEqual([meter.month("trial-1"), meter.trialToday(), meter.hour("trial-1")], [1, 2, 1]);
});

test("内部账号、没开额度的环境：只计每小时那道", async (t) => {
  const meter = counters(t, { STORYBOARD_MONTHLY_LIMIT_TRIAL: "1", TRIAL_OPENING_FRAMES_PER_DAY: "0" });
  await takeStoryboardSlots({ userId: "trial-1", action: "create", quotaExempt: true });
  process.env.QUOTA_ENFORCE = "false";
  await takeStoryboardSlots({ userId: "trial-1", action: "create" });
  assert.deepEqual([...meter.counts.values()], [2]);
  assert.equal(meter.hour("trial-1"), 2);
});

test("计数表出错：前面占的还回去，错误原样抛（不冒充「用完了」）", async (t) => {
  const meter = counters(t);
  const upsert = db.rateLimitBucket.upsert as unknown as (args: { where: { bucketKey_windowKey: { bucketKey: string } } }) => Promise<unknown>;
  patch(t, db.rateLimitBucket, {
    upsert: async (args: Parameters<typeof upsert>[0]) => {
      if (args.where.bucketKey_windowKey.bucketKey.startsWith("storyboard-create:")) throw new Error("connection reset");
      return upsert(args);
    },
  });
  await assert.rejects(takeStoryboardSlots({ userId: "trial-1", action: "create" }), /connection reset/);
  assert.deepEqual([meter.month("trial-1"), meter.framesToday("trial-1"), meter.trialToday()], [0, 0, 0]);
});

test("没写成脚本：每月、每天、每小时的名额全还；重画被拒、写到一半取消，只还按张数算的那两份", async (t) => {
  const meter = counters(t);
  await (await takeStoryboardSlots({ userId: "trial-1", action: "create" })).giveBackAfterFailure();
  assert.deepEqual([meter.month("trial-1"), meter.framesToday("trial-1"), meter.trialToday(), meter.hour("trial-1")], [0, 0, 0, 0]);

  await (await takeStoryboardSlots({ userId: "trial-1", action: "frame-regenerate" })).giveBackUndrawnFrames();
  assert.deepEqual([meter.framesToday("trial-1"), meter.trialToday(), meter.hour("trial-1", "frame-regenerate")], [0, 0, 1]);

  await (await takeStoryboardSlots({ userId: "trial-1", action: "create" })).giveBackUndrawnFrames();
  assert.deepEqual([meter.month("trial-1"), meter.framesToday("trial-1"), meter.trialToday(), meter.hour("trial-1")], [1, 0, 0, 1]);
});

// ---------------------------------------------------------------------------
// 接到建故事板与重画上
// ---------------------------------------------------------------------------

const ROUND = {
  userId: "trial-1",
  prompt: "Reusable beeswax food wraps, set of three.",
  durationSec: 15,
  aspectRatio: "9:16" as const,
  sourceAssetIds: ["asset-1"],
  userInitiated: true,
};

test("建故事板：名额用完时不叫写手；写手没写成，名额还回来还能再点", async (t) => {
  const meter = counters(t, { STORYBOARD_MONTHLY_LIMIT_TRIAL: "1" });
  let written = 0;
  storyboardTest.__setRuntimeDependenciesForTests({
    writeDirectorScript: async () => {
      written += 1;
      return { ok: false, cause: "model unavailable" };
    },
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
  patch(t, db.mediaAsset, { findMany: async () => [{ id: "asset-1", url: "https://blob.example/a.jpg", mimeType: "image/jpeg", userId: "trial-1" }] });
  patch(t, db.storyboardRun, { findUnique: async () => null });
  patch(t, db.workspaceBrandPackage, { findMany: async () => [] });

  for (const idempotencyKey of ["first", "second"]) {
    await assert.rejects(createStoryboardRun({ ...ROUND, idempotencyKey }), (error: unknown) => (error as StoryboardRequestError).code === "DIRECTOR_SCRIPT_FAILED");
  }
  assert.equal(written, 2, "没写成的不算用掉：上限是一轮，也还能再点一次");
  assert.deepEqual([meter.month("trial-1"), meter.trialToday()], [0, 0]);

  await takeStoryboardSlots({ userId: "trial-1", action: "create" });
  await assert.rejects(createStoryboardRun({ ...ROUND, idempotencyKey: "third" }), isRefusal());
  assert.equal(written, 2, "用完了就不再叫写手");
  /// 内部账号不受这一道管
  await assert.rejects(createStoryboardRun({ ...ROUND, idempotencyKey: "staff", quotaExempt: true }), (error: unknown) => (error as StoryboardRequestError).code === "DIRECTOR_SCRIPT_FAILED");
  assert.equal(written, 3);
});

test("脚本写好了、这一轮却没存下来（数据库出错）：这一次占的名额全还，一张都不会去画", async (t) => {
  const meter = counters(t);
  const stored = approvedStoryboard().visualReference;
  storyboardTest.__setRuntimeDependenciesForTests({
    writeDirectorScript: async () => ({ ok: true, script: readStoredDirectorScript(stored)!, stored }),
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
  patch(t, db.mediaAsset, { findMany: async () => [{ id: "asset-1", url: "https://blob.example/a.jpg", mimeType: "image/jpeg", userId: "trial-1" }] });
  patch(t, db.workspaceBrandPackage, { findMany: async () => [] });
  patch(t, db.storyboardRun, {
    findUnique: async () => null,
    create: async () => { throw new Error("connection terminated unexpectedly"); },
  });
  patch(t, console, { log: () => undefined });

  await assert.rejects(createStoryboardRun({ ...ROUND, idempotencyKey: "lost" }), /connection terminated/u);
  assert.deepEqual([meter.month("trial-1"), meter.framesToday("trial-1"), meter.trialToday(), meter.hour("trial-1")], [0, 0, 0, 0]);
});

test("重画被拒（这一轮已取消）：试用合计的名额还回去，一个账号反复点不会把大家当天的名额占光", async (t) => {
  const meter = counters(t);
  patch(t, db, {
    $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({ storyboardFrame: { findFirst: async () => ({ id: "f0", attempt: 1, status: "FAILED", storyboardRun: { id: "run-1", status: "CANCELLED", frames: [] } }) } }),
  });
  await assert.rejects(
    regenerateStoryboardFrame({ userId: "trial-1", runId: "run-1", frameId: "f0", userInitiated: true }),
    (error: unknown) => (error as StoryboardRequestError).code === "STORYBOARD_CANCELLED",
  );
  assert.deepEqual([meter.trialToday(), meter.hour("trial-1", "frame-regenerate")], [0, 1]);
});
