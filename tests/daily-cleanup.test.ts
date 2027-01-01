import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { db } from "../src/lib/db";
import { runDailyCleanup } from "../src/lib/services/daily-cleanup-service";
import { cleanCopyPathname, recordIssuedUpload } from "../src/lib/services/direct-upload-service";
import { assertRegisterRateLimit, RateLimitExceededError } from "../src/lib/services/quota-service";

/**
 * 每日清理：没人登记的上传、过期的限流计数。表放内存里，条件按 Prisma 的写法真的过一遍。
 */

type Row = { id: string; bucketKey: string; windowKey: string; count: number; createdAt: Date; updatedAt: Date };
type Condition = { bucketKey?: { startsWith: string }; createdAt?: { lt: Date }; updatedAt?: { lt: Date }; id?: { in: string[] } };

const NOW = new Date("2027-02-10T08:17:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 60 * 60 * 1000);

function matches(row: Row, where: Condition): boolean {
  return (
    (!where.bucketKey || row.bucketKey.startsWith(where.bucketKey.startsWith)) &&
    (!where.createdAt || row.createdAt < where.createdAt.lt) &&
    (!where.updatedAt || row.updatedAt < where.updatedAt.lt) &&
    (!where.id || where.id.in.includes(row.id))
  );
}

function install(t: TestContext, seed: Array<[bucketKey: string, hours: number]>, assets: string[] = []) {
  const rows: Row[] = [];
  const add = (bucketKey: string, at: Date, windowKey = "w") => {
    const row = { id: `row-${rows.length}-${bucketKey}`, bucketKey, windowKey, count: 1, createdAt: at, updatedAt: at };
    rows.push(row);
    return row;
  };
  for (const [bucketKey, hours] of seed) add(bucketKey, hoursAgo(hours));
  const fakes: Array<[object, Record<string, unknown>]> = [
    [
      db.rateLimitBucket,
      {
        upsert: async ({ where }: { where: { bucketKey_windowKey: { bucketKey: string; windowKey: string } } }) => {
          const key = where.bucketKey_windowKey;
          const found = rows.find((row) => row.bucketKey === key.bucketKey && row.windowKey === key.windowKey);
          if (!found) return add(key.bucketKey, NOW, key.windowKey);
          found.count += 1;
          return found;
        },
        findMany: async ({ where, take }: { where: Condition; take: number }) =>
          rows.filter((row) => matches(row, where)).slice(0, take),
        deleteMany: async ({ where }: { where: Condition & { OR?: Condition[] } }) => {
          const before = rows.length;
          const conditions = where.OR ?? [where];
          const kept = rows.filter((row) => !conditions.some((condition) => matches(row, condition)));
          rows.splice(0, rows.length, ...kept);
          return { count: before - kept.length };
        },
      },
    ],
    [
      db.mediaAsset,
      {
        findMany: async ({ where }: { where: { storageKey: { in: string[] } } }) =>
          assets.filter((key) => where.storageKey.in.includes(key)).map((storageKey) => ({ storageKey })),
      },
    ],
  ];
  for (const [target, values] of fakes) {
    const record = target as Record<string, unknown>;
    const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
    Object.assign(record, values);
    t.after(() => void Object.assign(record, originals));
  }
  t.mock.method(console, "info", () => undefined);
  return { keys: () => rows.map((row) => row.bucketKey), rows };
}

test("干净副本的路径：加在扩展名前面，没有扩展名的加在最后", () => {
  assert.equal(cleanCopyPathname("uploads/unified-input/0f-1.jpg"), "uploads/unified-input/0f-1-clean.jpg");
  assert.equal(cleanCopyPathname("uploads/a.b/file"), "uploads/a.b/file-clean");
});

test("拿了凭证一天没来登记的文件删掉；登记过的、刚签出去的不动", async (t) => {
  const table = install(
    t,
    [
      ["upload-issued:uploads/x/abandoned.jpg", 30],
      ["upload-issued:uploads/x/kept.png", 30],
      ["upload-issued:uploads/x/photo.jpg", 30],
      ["upload-issued:uploads/x/today.jpg", 3],
    ],
    /// photo.jpg 登记的是去掉元数据的副本：原图若还在（当时没删掉）也一起删
    ["uploads/x/kept.png", "uploads/x/photo-clean.jpg"],
  );
  const deleted: string[] = [];
  const result = await runDailyCleanup(NOW, async (pathnames) => void deleted.push(...pathnames));
  assert.deepEqual(deleted.sort(), [
    "uploads/x/abandoned-clean.jpg",
    "uploads/x/abandoned.jpg",
    "uploads/x/kept-clean.png",
    "uploads/x/photo.jpg",
  ]);
  assert.equal(result?.abandonedUploads, 4);
  assert.deepEqual(table.keys(), ["upload-issued:uploads/x/today.jpg", "daily-cleanup"]);
});

test("限流计数：超过 31 天没动过的删掉（大月里的月度次数不会提前清零），旧格式里带原始 IP 与邮箱的不论新旧都删，其余留着", async (t) => {
  const day = 24;
  const table = install(t, [
    ["paid:prompt-draft:user:u1", 32 * day],
    ["sign-in:known:abc:def", 31 * day],
    ["register:ip:203.0.113.9", 1],
    ["register:email:someone@example.com", 400 * day],
    ["register:net:5f1c", 1],
  ]);
  const result = await runDailyCleanup(NOW, async () => assert.fail("nothing to delete in storage"));
  assert.equal(result?.rateLimitRows, 3);
  assert.deepEqual(table.keys(), ["sign-in:known:abc:def", "register:net:5f1c", "daily-cleanup"]);
});

test("注册限流新写下的计数里没有原始 IP，也没有邮箱；同一个邮箱换大小写算同一个", async (t) => {
  const previous = process.env.QUOTA_ENFORCE;
  process.env.QUOTA_ENFORCE = "true";
  t.after(() => {
    if (previous === undefined) delete process.env.QUOTA_ENFORCE;
    else process.env.QUOTA_ENFORCE = previous;
  });
  const table = install(t, []);
  await assertRegisterRateLimit({ ip: "203.0.113.9", email: "Someone@Example.com" });
  await assertRegisterRateLimit({ ip: "198.51.100.7", email: "someone@example.com" });
  assert.equal(table.rows.length, 3, "两个网络各一行，邮箱一行");
  assert.doesNotMatch(table.keys().join("\n"), /203\.0|198\.51|someone|example/iu);
  await assertRegisterRateLimit({ ip: "192.0.2.8", email: "someone@example.com" });
  await assert.rejects(assertRegisterRateLimit({ ip: "192.0.2.9", email: "someone@example.com" }), RateLimitExceededError);
});

test("一天只干一次：当天后面的调用直接返回，第二天再干", async (t) => {
  const table = install(t, []);
  assert.ok(await runDailyCleanup(NOW));
  table.rows.push({ ...table.rows[0], id: "late", bucketKey: "register:ip:203.0.113.9" });
  assert.equal(await runDailyCleanup(new Date("2027-02-10T23:59:00Z")), null);
  assert.ok(table.keys().includes("register:ip:203.0.113.9"));
  assert.equal((await runDailyCleanup(new Date("2027-02-11T00:00:00Z")))?.rateLimitRows, 1);
});

test("存储删不掉：台账留着下次再试，计数行照清，不往外抛", async (t) => {
  const logged = t.mock.method(console, "error", () => undefined);
  const table = install(t, [
    ["upload-issued:uploads/x/abandoned.jpg", 30],
    ["register:ip:203.0.113.9", 1],
  ]);
  const result = await runDailyCleanup(NOW, async () => {
    throw new Error("storage down");
  });
  assert.deepEqual(result, { abandonedUploads: null, rateLimitRows: 1 });
  assert.deepEqual(table.keys(), ["upload-issued:uploads/x/abandoned.jpg", "daily-cleanup"]);
  assert.equal(logged.mock.callCount(), 1);
});

test("签凭证时记台账：同一路径重复记只有一行", async (t) => {
  const table = install(t, []);
  await recordIssuedUpload("uploads/x/a.jpg");
  await recordIssuedUpload("uploads/x/a.jpg");
  assert.deepEqual(table.keys(), ["upload-issued:uploads/x/a.jpg"]);
});
