import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { PUT } from "../src/app/api/account/locale/route";
import { POST as register } from "../src/app/api/auth/register/route";
import { LOCALES, LOCALE_COOKIE, type Locale } from "../src/i18n/config";
import { __test__ as authTest, authOptions } from "../src/lib/auth";
import { db } from "../src/lib/db";
import { accountLocale, keepFirstAccountLocale, rememberAccountLocale, storedAccountLocale } from "../src/lib/services/account-locale-service";

/**
 * 账号用哪种语言（AccountSetting.locale，2027-01-01）：界面语言在浏览器的 cookie 里，发邮件时读不到，账号上另记一份。
 * 注册和登录后切换语言是他自己定的，直接写；打开页面只填空着的，不改他选过的。表还没建时什么都不挡。
 */

const require = createRequire(import.meta.url);
const nextAuthRuntime = require("next-auth/next") as Record<string, unknown>;
const nextHeaders = require("next/headers") as Record<string, unknown>;

type Setting = { locale: string | null; filmEmailsOff?: boolean };

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
  Object.assign(record, values);
  t.after(() => void Object.assign(record, originals));
}

/** 内存里的 AccountSetting 表，只认服务用到的四种读写。 */
function settingsTable(t: TestContext, rows: Record<string, Setting> = {}) {
  const table = new Map(Object.entries(rows));
  patch(t, db.accountSetting, {
    findUnique: async ({ where }: { where: { userId: string } }) => {
      const row = table.get(where.userId);
      return row ? { locale: row.locale } : null;
    },
    upsert: async ({ where, create, update }: { where: { userId: string }; create: Setting; update: Partial<Setting> }) => {
      const row = table.get(where.userId);
      table.set(where.userId, row ? { ...row, ...update } : { locale: create.locale });
    },
    updateMany: async ({ where, data }: { where: { userId: string; locale: null }; data: { locale: string } }) => {
      const row = table.get(where.userId);
      if (row && row.locale === where.locale) table.set(where.userId, { ...row, ...data });
    },
    createMany: async ({ data, skipDuplicates }: { data: Array<{ userId: string; locale: string }>; skipDuplicates: boolean }) => {
      assert.equal(skipDuplicates, true, "两个页面同时打开，后到的那个不能报错");
      for (const row of data) if (!table.has(row.userId)) table.set(row.userId, { locale: row.locale });
    },
  });
  return table;
}

function tableNotThereYet(t: TestContext) {
  const missing = async () => {
    throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  };
  patch(t, db.accountSetting, { findUnique: missing, upsert: missing, updateMany: missing, createMany: missing });
  return t.mock.method(console, "warn", () => undefined);
}

function signedInAs(t: TestContext, userId: string | null) {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const user = { id: userId, email: "owner@shop.test", role: "CUSTOMER", userType: "PERSONAL" };
  patch(t, nextAuthRuntime, { getServerSession: async () => (userId ? { user, expires: "2099-01-01T00:00:00.000Z" } : null) });
  patch(t, db.adminUser, { findUnique: async () => ({ ...user, disabledAt: null }) });
}

const switchTo = (body: unknown) =>
  PUT(new Request("https://aivora.test/api/account/locale", { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body) }));

/** 在某种语言的注册页上注册一个新账号。 */
async function signUpIn(t: TestContext, locale: Locale) {
  patch(t, nextHeaders, {
    cookies: async () => ({ get: (name: string) => (name === LOCALE_COOKIE ? { value: locale } : undefined) }),
    headers: async () => new Headers(),
  });
  patch(t, db.adminUser, {
    findUnique: async () => null,
    findFirst: async () => null,
    findMany: async () => [],
    create: async () => ({ id: `new-${locale}` }),
  });
  return register(
    new NextRequest("https://aivora.test/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "new@shop.test",
        password: "long-enough-1",
        businessName: "Savonnerie Belle-Vague",
        industry: "home_goods",
        acceptTerms: true,
      }),
    }),
  );
}

test("注册：注册页是哪种语言，账号就记哪种", async (t) => {
  const table = settingsTable(t);
  for (const locale of LOCALES) {
    assert.equal((await signUpIn(t, locale)).status, 200, locale);
    assert.equal(table.get(`new-${locale}`)?.locale, locale);
  }
});

test("登录后切换语言：以最后选的为准，别的设置不动；认不出的语言和没登录的人写不进去", async (t) => {
  const table = settingsTable(t, { "user-1": { locale: "zh-CN", filmEmailsOff: true } });
  signedInAs(t, "user-1");
  for (const locale of LOCALES) {
    assert.equal((await switchTo({ locale })).status, 200, locale);
    assert.deepEqual(table.get("user-1"), { locale, filmEmailsOff: true });
  }

  const before = table.get("user-1");
  for (const body of [{ locale: "de-DE" }, { locale: null }, {}, "not json"]) {
    const refused = await switchTo(body);
    assert.equal(refused.status, 400);
    assert.equal(((await refused.json()) as { code: string }).code, "VALIDATION_FAILED");
  }
  signedInAs(t, null);
  const anonymous = await switchTo({ locale: "fr-CA" });
  assert.equal(anonymous.status, 401);
  assert.equal(((await anonymous.json()) as { code: string }).code, "AUTH_REQUIRED");
  assert.deepEqual([...table], [["user-1", before]]);
});

test("以前注册的账号：第一次打开页面记下他在用的语言，以后再用别的语言打开也不改", async (t) => {
  const table = settingsTable(t, { "only-turned-off-emails": { locale: null, filmEmailsOff: true } });
  await keepFirstAccountLocale("never-saved", "fr-CA");
  assert.equal(table.get("never-saved")?.locale, "fr-CA");
  await keepFirstAccountLocale("never-saved", "en-US");
  assert.equal(table.get("never-saved")?.locale, "fr-CA");

  await keepFirstAccountLocale("only-turned-off-emails", "fr-CA");
  assert.deepEqual(table.get("only-turned-off-emails"), { locale: "fr-CA", filmEmailsOff: true });
});

test("打开页面和自己切换撞在一起：留下他选的那个", async (t) => {
  const table = settingsTable(t, { "has-row": { locale: null } });
  const read = db.accountSetting.findUnique as unknown as (args: { where: { userId: string } }) => Promise<Setting | null>;
  patch(t, db.accountSetting, {
    findUnique: async (args: { where: { userId: string } }) => {
      const row = await read(args);
      await rememberAccountLocale(args.where.userId, "zh-CN");
      return row;
    },
  });
  for (const userId of ["has-row", "no-row"]) {
    await keepFirstAccountLocale(userId, "fr-CA");
    assert.equal(table.get(userId)?.locale, "zh-CN", userId);
  }
});

test("写邮件用的语言：记过的那种；没记过、记的认不出来都用英文", async (t) => {
  settingsTable(t, {
    ...Object.fromEntries(LOCALES.map((locale) => [locale, { locale }])),
    empty: { locale: null },
    unknown: { locale: "de-DE" },
  });
  for (const locale of LOCALES) assert.equal(await accountLocale(locale), locale);
  for (const userId of ["nobody", "empty", "unknown"]) assert.equal(await accountLocale(userId), "en-US", userId);
});

test("登录时把账号上记着的语言带进会话：换一台设备，页面跟着账号走（middleware 读它）", async (t) => {
  settingsTable(t, { french: { locale: "fr-CA" }, empty: { locale: null }, unknown: { locale: "de-DE" } });
  assert.equal(await storedAccountLocale("french"), "fr-CA");
  for (const userId of ["nobody", "empty", "unknown"]) assert.equal(await storedAccountLocale(userId), null, userId);
  const jwt = authOptions.callbacks!.jwt!;
  const signIn = (locale: string | null) =>
    jwt({ token: {}, user: { id: "french", email: "owner@example.test", locale }, account: null, trigger: "signIn" });
  assert.equal((await signIn("fr-CA")).locale, "fr-CA");
  assert.equal((await signIn(null)).locale, null);
  /// authorize 把它读出来交给这里：tests/auth-login-email.test.ts 走的是真的 authorize
});

test("表还没建：注册、切换语言、打开页面都照常，也不刷日志", async (t) => {
  const warned = tableNotThereYet(t);
  assert.equal((await signUpIn(t, "fr-CA")).status, 200);
  signedInAs(t, "user-1");
  assert.equal((await switchTo({ locale: "fr-CA" })).status, 200);
  await keepFirstAccountLocale("user-1", "fr-CA");
  assert.equal(await accountLocale("user-1"), "en-US");
  assert.equal(warned.mock.callCount(), 0);
});

test("数据库出别的错：一样不挡人，只在日志里留一行，不带原始报错", async (t) => {
  settingsTable(t);
  const warned = t.mock.method(console, "warn", () => undefined);
  const broken = async () => {
    throw new Error("could not connect to ep-internal-host");
  };
  patch(t, db.accountSetting, { findUnique: broken, upsert: broken });
  await rememberAccountLocale("user-1", "fr-CA");
  await keepFirstAccountLocale("user-1", "fr-CA");
  assert.equal(await accountLocale("user-1"), "en-US");
  assert.equal(warned.mock.callCount(), 3);
  assert.doesNotMatch(JSON.stringify(warned.mock.calls.map((call) => call.arguments)), /ep-internal-host/);
});

test("接线：工作区每次打开都补一次（在页面发出去之后）；登录着切换语言才往账号上写", () => {
  const layout = readFileSync("src/app/(platform)/app/layout.tsx", "utf8");
  assert.match(layout, /runAfterResponse\(\(\) => keepFirstAccountLocale\(userId, locale\)\);/);
  const provider = readFileSync("src/i18n/I18nProvider.tsx", "utf8");
  assert.match(provider, /if \(signedIn\) saveAccountLocale\(next\);/);
  assert.match(provider, /fetch\("\/api\/account\/locale", \{\s+method: "PUT",/);
  assert.match(provider, /keepalive: true/, "页面马上要重开，请求得发得完");
});
