import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { PUT as putFilmEmails } from "../src/app/api/account/film-emails/route";
import { POST as postPassword } from "../src/app/api/account/password/route";
import { PUT as putShopName } from "../src/app/api/account/shop-name/route";
import { getAccountCopy } from "../src/i18n/account-copy";
import { LOCALES } from "../src/i18n/config";
import { __test__ as authTest } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  SHOP_NAME_MAX_LENGTH,
  SHOP_RENAME_LIMIT_PER_HOUR,
  changeAccountPassword,
  cleanShopName,
  type ChangePasswordDeps,
  savePasswordAndEndSessions,
} from "../src/lib/services/account-service";
import { SignInThrottledError } from "../src/lib/services/sign-in-throttle-service";

/**
 * 账号页（/app/account，2027-01-02）：商家自己改店名、换密码、开关成片邮件。
 * 换密码和登录是同一套限速；换好之后别的设备退出。三个接口都要登录，都先校验再动库。
 */

const require = createRequire(import.meta.url);
const nextAuthRuntime = require("next-auth/next") as Record<string, unknown>;

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
  Object.assign(record, values);
  t.after(() => void Object.assign(record, originals));
}

function signedInAs(t: TestContext, userId: string | null) {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const user = { id: userId, email: "owner@shop.test", role: "CUSTOMER", userType: "PERSONAL" };
  patch(t, nextAuthRuntime, { getServerSession: async () => (userId ? { user, expires: "2099-01-01T00:00:00.000Z" } : null) });
  patch(t, db.adminUser, { findUnique: async () => ({ ...user, disabledAt: null, hashedPassword: "hash:old-password" }) });
}

const call = (handler: (req: NextRequest) => Promise<Response>, method: string, body: unknown) =>
  handler(
    new NextRequest("https://aivora.test/api/account/x", {
      method,
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const codeOf = async (response: Response) => ((await response.json()) as { code?: string }).code;

/** 一个账号、一份记账：核对用「hash:<密码>」，不真跑 bcrypt。 */
function passwordWorld(overrides: Partial<ChangePasswordDeps> = {}) {
  const world = { hash: "hash:old-password", attempts: 0, succeeded: 0, saved: [] as Array<{ previousHash: string; hashedPassword: string }> };
  const deps: ChangePasswordDeps = {
    findAccount: async () => ({ email: "owner@shop.test", hashedPassword: world.hash }),
    beginAttempt: async () => {
      world.attempts += 1;
      return { succeeded: async () => void (world.succeeded += 1) };
    },
    verify: async (password, hash) => hash === `hash:${password}`,
    hash: async (password) => `hash:${password}`,
    savePassword: async ({ previousHash, hashedPassword }) => {
      if (previousHash !== world.hash) return false;
      world.hash = hashedPassword;
      world.saved.push({ previousHash, hashedPassword });
      return true;
    },
    ...overrides,
  };
  const change = (currentPassword: string, newPassword: string) =>
    changeAccountPassword({ userId: "user-1", currentPassword, newPassword, ip: "203.0.113.7" }, deps);
  return { world, change };
}

test("换密码：现在的密码对了才换；新的存成哈希，这一次不算登录输错", async () => {
  const { world, change } = passwordWorld();
  assert.deepEqual(await change("old-password", "new-password-1"), { ok: true });
  assert.equal(world.hash, "hash:new-password-1");
  assert.deepEqual([world.attempts, world.succeeded], [1, 1]);
});

test("换密码：现在的密码不对就不换，这一次记在登录的限速里（不还回去）", async () => {
  const { world, change } = passwordWorld();
  assert.deepEqual(await change("not-it", "new-password-1"), { ok: false, reason: "wrong_password" });
  assert.equal(world.hash, "hash:old-password");
  assert.deepEqual([world.attempts, world.succeeded], [1, 0]);
});

test("换密码：输错太多次，和登录一样要等；这时连对的密码也不核对", async () => {
  let verified = 0;
  const { world, change } = passwordWorld({
    beginAttempt: async () => {
      throw new SignInThrottledError();
    },
    verify: async () => {
      verified += 1;
      return true;
    },
  });
  assert.deepEqual(await change("old-password", "new-password-1"), { ok: false, reason: "throttled" });
  assert.equal(verified, 0);
  assert.equal(world.saved.length, 0);
});

test("换密码：太短、太长、和现在的一样，不碰库也不占限速的名额", async () => {
  const { world, change } = passwordWorld();
  assert.deepEqual(await change("old-password", "short"), { ok: false, reason: "weak_password" });
  assert.deepEqual(await change("old-password", "x".repeat(129)), { ok: false, reason: "weak_password" });
  assert.deepEqual(await change("old-password", "old-password"), { ok: false, reason: "same_password" });
  assert.equal(world.attempts, 0);
});

test("换密码：两处同时换，只成一处；账号没了、停用了不换", async () => {
  const { world, change } = passwordWorld();
  const [first, second] = await Promise.all([change("old-password", "new-password-1"), change("old-password", "new-password-2")]);
  assert.deepEqual([first.ok, second.ok].sort(), [false, true]);
  assert.equal(world.saved.length, 1);

  const gone = passwordWorld({ findAccount: async () => null });
  assert.deepEqual(await gone.change("old-password", "new-password-1"), { ok: false, reason: "account_gone" });
});

/** 三张表的替身；事务里抛了错，整笔退回去。 */
function passwordTables(options: { settingsTableMissing?: boolean } = {}) {
  const state = {
    user: { id: "user-1", hashedPassword: "hash-old", disabledAt: null as Date | null },
    links: [
      { id: "link-unused", userId: "user-1", usedAt: null as Date | null },
      { id: "link-used", userId: "user-1", usedAt: new Date("2026-12-01T00:00:00Z") },
      { id: "link-someone-else", userId: "user-2", usedAt: null as Date | null },
    ],
    sessionsValidAfter: null as Date | null,
  };
  const tx = {
    adminUser: {
      updateMany: async ({ where, data }: { where: { id: string; disabledAt: null; hashedPassword: string }; data: { hashedPassword: string } }) => {
        if (where.id !== state.user.id || state.user.disabledAt || state.user.hashedPassword !== where.hashedPassword) return { count: 0 };
        state.user.hashedPassword = data.hashedPassword;
        return { count: 1 };
      },
    },
    passwordResetToken: {
      updateMany: async ({ where, data }: { where: { userId: string; usedAt: null }; data: { usedAt: Date } }) => {
        const open = state.links.filter((link) => link.userId === where.userId && link.usedAt === null);
        for (const link of open) link.usedAt = data.usedAt;
        return { count: open.length };
      },
    },
    accountSetting: {
      upsert: async ({ update }: { update: { sessionsValidAfter: Date } }) => {
        if (options.settingsTableMissing) throw new Prisma.PrismaClientKnownRequestError("table does not exist", { code: "P2021", clientVersion: "test" });
        state.sessionsValidAfter = update.sessionsValidAfter;
      },
    },
  };
  const client = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const before = structuredClone(state);
      try {
        return await work(tx);
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
    },
  } as never;
  return { state, client };
}

test("换密码真的落库时（跑的是线上那个函数）：同一笔里换哈希、作废没用的找回链接、记下「早于这一刻的登录不算」", async () => {
  const now = new Date("2027-01-02T10:00:00Z");
  const input = { userId: "user-1", previousHash: "hash-old", hashedPassword: "hash-new", now };
  const { state, client } = passwordTables();
  assert.equal(await savePasswordAndEndSessions(input, client), true);
  assert.equal(state.user.hashedPassword, "hash-new");
  assert.deepEqual(state.links.map((link) => link.usedAt?.toISOString() ?? null), [now.toISOString(), "2026-12-01T00:00:00.000Z", null], "只作废这个账号还没用的链接");
  assert.equal(state.sessionsValidAfter?.getTime(), now.getTime());

  /// 同时来的第二处：它手里的「现在的密码」已经不是了，什么都不动
  const second = passwordTables();
  second.state.user.hashedPassword = "hash-someone-changed-it";
  assert.equal(await savePasswordAndEndSessions(input, second.client), false);
  assert.deepEqual([second.state.user.hashedPassword, second.state.links[0]!.usedAt, second.state.sessionsValidAfter], ["hash-someone-changed-it", null, null]);

  const disabled = passwordTables();
  disabled.state.user.disabledAt = now;
  assert.equal(await savePasswordAndEndSessions(input, disabled.client), false);
  assert.equal(disabled.state.user.hashedPassword, "hash-old");
});

test("记「别的设备退出」的表还没建：密码照样换成，找回链接照样作废", async () => {
  const { state, client } = passwordTables({ settingsTableMissing: true });
  const now = new Date("2027-01-02T10:00:00Z");
  assert.equal(await savePasswordAndEndSessions({ userId: "user-1", previousHash: "hash-old", hashedPassword: "hash-new", now }, client), true);
  assert.deepEqual([state.user.hashedPassword, state.links[0]!.usedAt?.getTime(), state.sessionsValidAfter], ["hash-new", now.getTime(), null]);
});

test("POST /api/account/password：没登录 401；格式不对 400；原因各有错误码，输错太多是 429", async (t) => {
  signedInAs(t, null);
  assert.equal((await call(postPassword, "POST", { currentPassword: "a", newPassword: "long-enough-1" })).status, 401);

  signedInAs(t, "user-1");
  for (const body of [{}, { currentPassword: "", newPassword: "long-enough-1" }, { currentPassword: "a" }, "not json", "x".repeat(9000)]) {
    const refused = await call(postPassword, "POST", body);
    assert.equal(refused.status, 400);
    assert.equal(await codeOf(refused), "INVALID_INPUT");
  }
  const weak = await call(postPassword, "POST", { currentPassword: "old-password", newPassword: "short" });
  assert.deepEqual([weak.status, await codeOf(weak)], [400, "WEAK_PASSWORD"]);
  const same = await call(postPassword, "POST", { currentPassword: "old-password", newPassword: "old-password" });
  assert.deepEqual([same.status, await codeOf(same)], [400, "SAME_PASSWORD"]);

  /// 登录着的时候账号被停用了（守卫两秒前查过还在）：和没登录一个答复，页面去登录页
  let lookups = 0;
  patch(t, db.adminUser, {
    findUnique: async () => ({ id: "user-1", email: "owner@shop.test", role: "CUSTOMER", userType: "PERSONAL", hashedPassword: "hash:old-password", disabledAt: (lookups += 1) === 1 ? null : new Date() }),
  });
  authTest.resetAccountStatusCache();
  const gone = await call(postPassword, "POST", { currentPassword: "old-password", newPassword: "new-password-1" });
  assert.deepEqual([gone.status, await gone.json()], [401, { ok: false, code: "AUTH_REQUIRED", error: "未登录", retryable: false, action: "sign_in" }]);

  const route = readFileSync("src/app/api/account/password/route.ts", "utf8");
  assert.match(route, /case "throttled":\s*return accountFailure\("SIGN_IN_THROTTLED", [^)]*, 429,/);
  assert.match(route, /case "wrong_password":\s*return accountFailure\("WRONG_PASSWORD"/);
});

test("店名：首尾空白去掉、连着的空白并成一个；空的和太长的不收", () => {
  assert.equal(cleanShopName("  Maple   &\tClay  "), "Maple & Clay");
  assert.equal(cleanShopName("   "), null);
  assert.equal(cleanShopName("x".repeat(SHOP_NAME_MAX_LENGTH)), "x".repeat(SHOP_NAME_MAX_LENGTH));
  assert.equal(cleanShopName("x".repeat(SHOP_NAME_MAX_LENGTH + 1)), null);
});

test("PUT /api/account/shop-name：只改自己的工作区；不合格不写库；一小时改太多次 429", async (t) => {
  const writes: Array<{ where: unknown; data: unknown }> = [];
  let hits = 0;
  patch(t, db.workspace, { updateMany: async (args: { where: unknown; data: unknown }) => void writes.push(args) });
  patch(t, db.rateLimitBucket, { upsert: async () => ({ count: (hits += 1) }) });

  signedInAs(t, null);
  assert.equal((await call(putShopName, "PUT", { name: "Nouveau nom" })).status, 401);

  signedInAs(t, "user-1");
  for (const body of [{ name: "   " }, { name: "x".repeat(SHOP_NAME_MAX_LENGTH + 1) }, { name: 5 }, {}, "not json"]) {
    const refused = await call(putShopName, "PUT", body);
    assert.deepEqual([refused.status, await codeOf(refused)], [400, "INVALID_NAME"]);
  }
  assert.deepEqual(writes, []);

  const saved = await call(putShopName, "PUT", { name: "  Savonnerie  Belle-Vague " });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { ok: true, name: "Savonnerie Belle-Vague" });
  assert.deepEqual(writes, [{ where: { ownerId: "user-1" }, data: { name: "Savonnerie Belle-Vague" } }]);

  hits = SHOP_RENAME_LIMIT_PER_HOUR;
  const tooMany = await call(putShopName, "PUT", { name: "Encore" });
  assert.deepEqual([tooMany.status, await codeOf(tooMany)], [429, "RATE_LIMITED"]);
  assert.equal(writes.length, 1);
});

test("PUT /api/account/film-emails：开 = filmEmailsOff false，只写自己那一行；没登录、不是布尔值都不写", async (t) => {
  const rows: unknown[] = [];
  patch(t, db.accountSetting, { upsert: async (args: unknown) => void rows.push(args) });

  signedInAs(t, null);
  assert.equal((await call(putFilmEmails, "PUT", { on: false })).status, 401);
  signedInAs(t, "user-1");
  for (const body of [{ on: "yes" }, {}, "not json"]) assert.equal((await call(putFilmEmails, "PUT", body)).status, 400);
  assert.deepEqual(rows, []);

  assert.equal((await call(putFilmEmails, "PUT", { on: false })).status, 200);
  assert.equal((await call(putFilmEmails, "PUT", { on: true })).status, 200);
  assert.deepEqual(rows, [
    { where: { userId: "user-1" }, create: { userId: "user-1", filmEmailsOff: true }, update: { filmEmailsOff: true } },
    { where: { userId: "user-1" }, create: { userId: "user-1", filmEmailsOff: false }, update: { filmEmailsOff: false } },
  ]);
});

test("账号页：发信没开通时不摆开关，照实说；邮箱和数据这两行只说「写信给我们」，不许诺做不到的", () => {
  const page = readFileSync("src/app/(platform)/app/account/page.tsx", "utf8");
  assert.match(page, /\{filmEmailsEnabled\(\) \? \(\s*<MailRow initialOn=\{!mailOff\} \/>\s*\) : \(\s*<p[^>]*>\{copy\.mail\.unavailable\}<\/p>/);
  assert.doesNotMatch(page, /<(button|Button|form)\b/, "这一页的服务端部分没有自己的按钮：能做的事都在各行的小岛里");
  for (const locale of LOCALES) {
    const copy = getAccountCopy(locale);
    assert.match(copy.data.body, /\{contact\}/, locale);
    assert.match(copy.data.body, /30/, `${locale}：隐私政策写的是 30 天内答复`);
    assert.match(copy.email.change, /\{contact\}/, locale);
    assert.match(copy.password.next, /\{min\}/, `${locale}：密码长度从规则里取`);
    assert.match(copy.password.errors.WEAK_PASSWORD, /\{min\}.*\{max\}/, locale);
  }
});

test("换密码的表单：换好之后拿新密码在这台设备上重新登录一次；登录过期（401）交给壳层，不清掉打过的字", () => {
  const rows = readFileSync("src/components/platform/account-rows.tsx", "utf8");
  assert.match(rows, /if \(response\.status === 401\) reportSessionEnded\(\);/);
  const password = rows.slice(rows.indexOf("export function PasswordRow"));
  assert.match(password, /if \(failure\?\.status === 401\) return setSaving\(false\);/);
  assert.match(password, /await signIn\("credentials", \{ email, password: next, redirect: false \}\)/);
  assert.equal((password.match(/<PasswordField/g) ?? []).length, 2, "现在的和新的，都能点开看");
});
