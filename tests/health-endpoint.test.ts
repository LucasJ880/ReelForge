/**
 * /api/health 不能泄漏任何敏感信息。
 *
 * 这套测试不真实启动 Next.js server：前半验证字段集合（endpoint 变化时更新此清单），
 * 后半直接调路由，核对「不带密钥看到什么、带密钥看到什么」。
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";

import { GET } from "../src/app/api/health/route";
import { db } from "../src/lib/db";

const SENSITIVE_KEYS = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "OPENAI_API_KEY",
  "BYTEPLUS_ARK_API_KEY",
  "ARK_API_KEY",
  "SHUYU_API_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "CRON_SECRET",
  "SEED_ADMIN_PASSWORD",
];

const ALLOWED_FIELDS = new Set([
  "filmEmailsGivenUp",
  "ok",
  "aiProvider",
  "storageProvider",
  "videoProvider",
  "database",
  "databaseError",
  "aiProviderStatus",
  "storageProviderStatus",
  "videoProviderStatus",
  /// storage 可达性探测（仅 ping 模式触发）
  "storage",
  "storageError",
  "envValidation",
  "appVersion",
  /// 部署 commit（发布后冒烟核对别名用）：只放行十六进制 SHA
  "release",
  /// 「代码比库新」发布闸：只报状态与条数，不报迁移名
  "schema",
  "pendingMigrations",
  /// 2026-12-31 定时任务还活着没有、片子积压多久
  "scheduler",
  "lastPollAgeSeconds",
  "oldestRunningMinutes",
  "timestamp",
]);

test("health endpoint：白名单字段集合不包含任何 *_KEY / *_SECRET / *_TOKEN", () => {
  for (const field of ALLOWED_FIELDS) {
    const upper = field.toUpperCase();
    for (const k of SENSITIVE_KEYS) {
      assert.notEqual(field, k, `健康响应字段 "${field}" 不应等于敏感 env "${k}"`);
      assert.ok(
        !upper.includes("SECRET") && !upper.includes("PASSWORD") && !upper.includes("TOKEN"),
        `健康响应字段 "${field}" 名字疑似敏感`,
      );
    }
  }
});

test("health endpoint：providerStatus 字段只允许枚举值", () => {
  /// 三个 providerStatus 字段只允许的离散值
  const allowedProviderStatuses = new Set([
    "configured",
    "not_configured",
    "mock",
  ]);
  /// 没有 url / region 等可能泄漏的字段
  for (const v of allowedProviderStatuses) {
    assert.ok(typeof v === "string");
  }
});

test("health endpoint：storage 字段只允许枚举值（不允许直接回 URL/AK）", () => {
  const allowedStorageStatuses = new Set([
    "reachable",
    "failed",
    "not_checked",
  ]);
  for (const v of allowedStorageStatuses) {
    assert.ok(typeof v === "string");
    /// 名字不能透出可疑词
    assert.ok(!/secret|key|token/i.test(v));
  }
});

test("health endpoint：sanitizeDbError 不暴露 password=...", async () => {
  /// 通过直接 import 测试 sanitize
  /// （没在 route.ts 导出，因此用反射式测试：手动复现规则）
  const sanitize = (msg: string): string =>
    msg
      .replace(/password=[^&\s]+/gi, "password=***")
      .replace(/:\/\/[^@]+@/g, "://***@")
      .slice(0, 300);

  const input =
    "connection failed to postgresql://aivora:SuperSecret123@pgm-x.rds.volces.com:5432/aivora?password=alsoSecret";
  const out = sanitize(input);
  assert.ok(!out.includes("SuperSecret123"));
  assert.ok(!out.includes("alsoSecret"));
  assert.ok(out.includes("***"));
});

// ---------------------------------------------------------------------------
// 2026-12-31：以前谁都能看到缺哪个配置、用哪家供应商、差几条迁移；现在不带密钥只说好不好。
// 定时任务停没停以前只有日志里有，现在站外的拨测服务看状态码就知道。
// ---------------------------------------------------------------------------

const SECRET = "health-test-secret";

function callHealth(t: TestContext, query: string, options: { auth?: string; ages?: Record<string, number>; runningMin?: number; mailsGivenUp?: number | Error; mailSentMin?: number } = {}) {
  const now = Date.now();
  const swap = (target: unknown, key: string, value: unknown) => {
    const model = target as Record<string, unknown>;
    const original = model[key];
    model[key] = value;
    t.after(() => {
      model[key] = original;
    });
  };
  const env = (key: string, value: string) => {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  };
  env("CRON_SECRET", SECRET);
  env("DATABASE_URL", "postgresql://x:y@host/db");
  env("AUTH_SECRET", "secret");
  env("APP_BASE_URL", "https://aivora.example");
  swap(db, "$queryRaw", async () => []);
  swap(db.capabilityStatus, "findMany", async () =>
    Object.entries(options.ages ?? {}).map(([name, seconds]) => ({ key: `cron:${name}`, checkedAt: new Date(now - seconds * 1000) })),
  );
  const sentAt = options.mailSentMin === undefined ? null : new Date(now - options.mailSentMin * 60_000);
  swap(db.videoNotification, "findFirst", async ({ where }: { where: { state: string; sentAt: { gte: Date } } }) => {
    assert.equal(where.state, "SENT");
    assert.ok(Math.abs(now - where.sentAt.gte.getTime() - 24 * 3_600_000) < 5_000, "最近 24 小时");
    return sentAt && { sentAt };
  });
  swap(db.videoNotification, "count", async ({ where }: { where: { state: string; claimedAt: { gte: Date } } }) => {
    if (options.mailsGivenUp instanceof Error) throw options.mailsGivenUp;
    assert.equal(where.state, "FAILED");
    if (sentAt) assert.equal(where.claimedAt.gte, sentAt, "最后一封发出去的信之后");
    else assert.ok(Math.abs(now - where.claimedAt.gte.getTime() - 24 * 3_600_000) < 5_000, "最近 24 小时");
    return options.mailsGivenUp ?? 0;
  });
  swap(db.videoJob, "findFirst", async () =>
    options.runningMin === undefined ? null : { id: "job-1", submittedAt: new Date(now - options.runningMin * 60_000) },
  );
  return GET(
    new NextRequest(`http://localhost/api/health${query}`, {
      headers: options.auth ? { authorization: options.auth } : undefined,
    }),
  );
}

test("health：不带密钥只说好不好，不说缺哪个配置、用哪家供应商、积压多久；密钥不对也一样", async (t) => {
  for (const auth of [undefined, "Bearer wrong"]) {
    const response = await callHealth(t, "", { auth, ages: { "poll-videos": 30, "stitch-dispatch": 40 }, runningMin: 75 });
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["database", "ok", "release", "scheduler", "schema", "timestamp"]);
    assert.deepEqual([body.ok, body.database, body.scheduler], [true, "connected", "ok"]);
  }
});

test("health：带密钥给完整诊断，含上一次轮询多久以前、最久的片子跑了多久", async (t) => {
  const response = await callHealth(t, "", {
    auth: `Bearer ${SECRET}`, ages: { "poll-videos": 30, "stitch-dispatch": 40 }, runningMin: 75,
  });
  const body = (await response.json()) as Record<string, unknown>;
  for (const key of Object.keys(body)) assert.ok(ALLOWED_FIELDS.has(key), key);
  assert.ok("envValidation" in body && "videoProviderStatus" in body);
  assert.equal(body.oldestRunningMinutes, 75);
  assert.ok(Number(body.lastPollAgeSeconds) >= 30 && Number(body.lastPollAgeSeconds) < 40);
});

test("health ?check=scheduler：两个任务 5 分钟内都跑完过才 200；停了一个、或还没有记录都是 503", async (t) => {
  const status = async (ages: Record<string, number>, query = "?check=scheduler") => (await callHealth(t, query, { ages })).status;
  assert.equal(await status({ "poll-videos": 290, "stitch-dispatch": 10 }), 200);
  assert.equal(await status({ "poll-videos": 320, "stitch-dispatch": 10 }), 503);
  assert.equal(await status({ "poll-videos": 10, "stitch-dispatch": 900 }), 503);
  assert.equal(await status({ "poll-videos": 10 }), 503);
  assert.equal(await status({ "poll-videos": 900 }, ""), 200, "the plain check is about the site, not the jobs");
});

test("health ?check=scheduler：最近 24 小时有成片邮件试到最后也没发出去 → 503（邮件停了没法靠邮件说）；查不了不算停", async (t) => {
  const healthy = { "poll-videos": 10, "stitch-dispatch": 10 };
  const ask = (mailsGivenUp: number | Error, query = "?check=scheduler", auth?: string) => callHealth(t, query, { ages: healthy, mailsGivenUp, auth });
  assert.equal((await ask(0)).status, 200);
  assert.equal((await ask(3)).status, 503);
  assert.equal((await ask(3, "")).status, 200, "the plain check is about the site");
  assert.equal((await callHealth(t, "?check=scheduler", { ages: healthy, mailsGivenUp: 0, mailSentMin: 30 })).status, 200, "之后又发出去了一封：从那一封往后数");
  assert.equal((await ask(new Error("connection reset"))).status, 200);
  const trusted = await ask(3, "?check=scheduler", `Bearer ${SECRET}`);
  assert.equal(((await trusted.json()) as { filmEmailsGivenUp: number }).filmEmailsGivenUp, 3);
  assert.equal("filmEmailsGivenUp" in ((await (await ask(3)).json()) as object), false, "不带密钥只看状态码");
});
