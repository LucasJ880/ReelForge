import assert from "node:assert/strict";
import test, { beforeEach, type TestContext } from "node:test";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { LOCALES } from "../src/i18n/config";
import { customerErrorText } from "../src/lib/api/customer-error-text";
import { authOptions } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  KNOWN_NETWORK_DAYS,
  SIGN_IN_FAILURE_LIMITS,
  beginSignInAttempt,
  forgiveSignInFailures,
} from "../src/lib/services/sign-in-throttle-service";
import { POST as register } from "../src/app/api/auth/register/route";

/**
 * 登录：邮箱不分大小写、试密码限速。不连库：账号与计数都放内存里，跑的是真实的 authorize。
 */

const PASSWORD = "right-password";
const HASH = bcrypt.hashSync(PASSWORD, 4);
const IP = "203.0.113.9";

type Account = { id: string; email: string; hashedPassword: string; disabledAt: Date | null };
type Bucket = { count: number; updatedAt: Date };

let accounts: Account[] = [];
let buckets = new Map<string, Bucket>();
let compared = 0;
let savedLocales = new Map<string, string>();

function account(email: string, extra: Partial<Account> = {}): Account {
  return { id: `id-${email}`, email, hashedPassword: HASH, disabledAt: null, ...extra };
}

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
  Object.assign(record, values);
  t.after(() => void Object.assign(record, originals));
}

type BucketKey = { bucketKey: string; windowKey: string };
const bucketId = (key: BucketKey) => `${key.bucketKey}|${key.windowKey}`;

function install(t: TestContext) {
  const row = (item: Account) => ({ ...item, name: null, role: "CUSTOMER", userType: "PERSONAL" });
  const sameEmail = (where: { email: { in: string[]; mode: string } }) => {
    assert.equal(where.email.mode, "insensitive");
    return accounts.filter((item) => where.email.in.some((email) => email.toLowerCase() === item.email.toLowerCase()));
  };
  patch(t, db.adminUser, {
    /// 唯一键区分大小写，和 Postgres 一样
    findUnique: async ({ where }: { where: { email: string } }) => {
      const found = accounts.find((item) => item.email === where.email);
      return found ? row(found) : null;
    },
    findMany: async ({ where, take }: { where: { email: { in: string[]; mode: string } }; take: number }) =>
      sameEmail(where).slice(0, take).map(row),
    findFirst: async ({ where }: { where: { email: { in: string[]; mode: string } } }) => sameEmail(where).map(row)[0] ?? null,
  });
  patch(t, db.accountSetting, {
    findUnique: async ({ where }: { where: { userId: string } }) => (savedLocales.has(where.userId) ? { locale: savedLocales.get(where.userId) } : null),
  });
  patch(t, db.rateLimitBucket, {
    findUnique: async ({ where }: { where: { bucketKey_windowKey: BucketKey } }) =>
      buckets.get(bucketId(where.bucketKey_windowKey)) ?? null,
    upsert: async ({ where }: { where: { bucketKey_windowKey: BucketKey } }) => {
      const id = bucketId(where.bucketKey_windowKey);
      const next = { count: (buckets.get(id)?.count ?? 0) + 1, updatedAt: new Date() };
      buckets.set(id, next);
      return next;
    },
    updateMany: async ({
      where,
      data,
    }: {
      where: Partial<BucketKey> & { windowKey: string; OR?: Array<{ bucketKey: string | { startsWith: string } }> };
      data: { count: number | { decrement: number } };
    }) => {
      const conditions = where.OR ?? [{ bucketKey: where.bucketKey ?? "" }];
      for (const [id, bucket] of buckets) {
        const [bucketKey, windowKey] = id.split("|");
        const hit = conditions.some(({ bucketKey: wanted }) =>
          typeof wanted === "string" ? bucketKey === wanted : bucketKey.startsWith(wanted.startsWith),
        );
        if (!hit || windowKey !== where.windowKey) continue;
        bucket.count = typeof data.count === "number" ? data.count : bucket.count - data.count.decrement;
      }
      return { count: 1 };
    },
  });
  const realCompare = bcrypt.compare.bind(bcrypt);
  patch(t, bcrypt, {
    compare: async (password: string, hash: string) => {
      compared += 1;
      /// 真哈希 12 轮要四分之一秒一次，这里只认测试账号的那一个
      return hash === HASH ? realCompare(password, hash) : false;
    },
  });
}

const provider = authOptions.providers[0] as unknown as {
  options: {
    authorize(
      credentials: Record<string, string>,
      req: { headers: Record<string, string> },
    ): Promise<{ id: string; email: string; locale?: string | null } | null>;
  };
};

function signIn(email: string, password = PASSWORD, ip = IP) {
  return provider.options.authorize({ email, password }, { headers: { "x-forwarded-for": ip } });
}

/// 登录的结果压成一个词，方便成批比较
async function outcome(email: string, password?: string, ip?: string): Promise<string> {
  try {
    return (await signIn(email, password, ip))?.email ?? "refused";
  } catch (error) {
    return (error as Error).message;
  }
}

beforeEach(() => {
  savedLocales = new Map();
  accounts = [];
  buckets = new Map();
  compared = 0;
});

/* ── 邮箱不分大小写 ─────────────────────────────────────────────────── */

test("注册存的是小写：带大写、带空格的写法都能登录", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  for (const typed of ["jane@shop.ca", "Jane@Shop.ca", " JANE@SHOP.CA "]) {
    assert.equal(await outcome(typed), "jane@shop.ca", typed);
  }
});

test("早年带大写存下来的账号：怎么写都能登录", async (t) => {
  install(t);
  accounts = [account("Jane@Shop.ca")];
  for (const typed of ["Jane@Shop.ca", "jane@shop.ca", "JANE@shop.ca"]) {
    assert.equal(await outcome(typed), "Jane@Shop.ca", typed);
  }
});

test("同一个邮箱存着两种写法：各进各的；分不清是谁就不放行，不替人挑一个", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca"), account("Jane@Shop.ca")];
  assert.equal(await outcome("Jane@Shop.ca"), "Jane@Shop.ca");
  assert.equal(await outcome("jane@shop.ca"), "jane@shop.ca");
  accounts = [account("Jane@Shop.ca"), account("JANE@shop.ca")];
  assert.equal(await outcome("jane@shop.ca"), "refused");
});

test("注册查重不分大小写：已经有 Jane@Shop.ca 就不再建 jane@shop.ca；连点两下也回「已注册」", async (t) => {
  install(t);
  const { Prisma } = await import("@prisma/client");
  let created = 0;
  patch(t, db.adminUser, {
    create: async () => {
      created += 1;
      throw new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "test" });
    },
  });
  const post = async (email: string) => {
    const response = await register(
      new NextRequest("https://aivora.test/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": IP },
        body: JSON.stringify({
          email,
          password: "long-enough-1",
          businessName: "Jane's",
          industry: "home_goods",
          acceptTerms: true,
        }),
      }),
    );
    return [response.status, ((await response.json()) as { code?: string }).code];
  };
  accounts = [account("Jane@Shop.ca")];
  assert.deepEqual(await post("jane@shop.ca"), [409, "EMAIL_TAKEN"]);
  assert.equal(created, 0);
  assert.deepEqual(await post("new@shop.ca"), [409, "EMAIL_TAKEN"]);
  assert.equal(created, 1);
});

/* ── 试密码限速 ─────────────────────────────────────────────────────── */

test("同一账号同一网段：十次之后连对的密码也先拦下，换账号不受影响", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca"), account("bob@shop.ca")];
  for (let index = 0; index < SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork; index += 1) {
    assert.equal(await outcome("jane@shop.ca", "wrong"), "refused");
  }
  const before = compared;
  assert.equal(await outcome("Jane@shop.ca"), "SIGN_IN_THROTTLED", "another spelling is the same account");
  assert.equal(compared, before, "a blocked attempt never reaches the password");
  assert.equal(await outcome("bob@shop.ca"), "bob@shop.ca");
});

test("有没有这个账号，看到的一模一样：同样核对一次密码，同样在第十一次被拦", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca"), account("gone@shop.ca", { disabledAt: new Date() })];
  const attempts = SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork + 1;
  const seen = [];
  for (const [index, email] of ["jane@shop.ca", "nobody@shop.ca", "gone@shop.ca"].entries()) {
    compared = 0;
    const answers = [];
    for (let round = 0; round < attempts; round += 1) answers.push(await outcome(email, "wrong", `198.51.10${index}.1`));
    seen.push({ answers, compared });
  }
  assert.deepEqual(seen[1], seen[0]);
  assert.deepEqual(seen[2], seen[0]);
});

test("密码对了：之前输错的不算数，也不占这个网段的名额", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  const tries = SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork - 1;
  for (let round = 0; round < 6; round += 1) {
    for (let index = 0; index < tries; index += 1) await outcome("jane@shop.ca", "wrong", `192.0.2.${round}`);
    /// 每轮之后本人输对一次：下一轮从零算起。网段计数照样累加，到顶之后靠「登录成功过的网段」放行
    assert.equal(await outcome("jane@shop.ca", PASSWORD, "192.0.2.7"), "jane@shop.ca", `round ${round}`);
  }
});

test("一台设备一直提交旧密码：只锁它自己，不把同一网段的其他人一起锁住", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca"), account("bob@shop.ca")];
  for (let index = 0; index < SIGN_IN_FAILURE_LIMITS.perNetwork * 2; index += 1) await outcome("jane@shop.ca", "wrong");
  assert.equal(await outcome("bob@shop.ca"), "bob@shop.ca");
});

test("一个网段挨个账号试：到上限就停，不再为每个新邮箱多留一行", async (t) => {
  install(t);
  for (let index = 0; index < SIGN_IN_FAILURE_LIMITS.perNetwork; index += 1) {
    assert.equal(await outcome(`victim-${index}@shop.ca`, "leaked"), "refused");
  }
  const rows = buckets.size;
  for (let index = 0; index < 20; index += 1) {
    assert.equal(await outcome(`more-${index}@shop.ca`, "leaked"), "SIGN_IN_THROTTLED");
  }
  assert.equal(buckets.size, rows);
});

/// 陌生人从第几个网段起，每个网段连着输错几次；返回有几次碰到了密码
async function guessFrom(networks: number[], tries: number) {
  const before = compared;
  for (const network of networks) {
    for (let index = 0; index < tries; index += 1) await outcome("jane@shop.ca", "wrong", `10.${network >> 8}.${network & 255}.1`);
  }
  return compared - before;
}
const networks = (from: number, count: number) => Array.from({ length: count }, (_, index) => from + index);

test("换着网段试同一个账号：三十次之后一个新网段只剩三次；店主换了手机换了网络，第一次输对照样进得去", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  const { perAccount, perAccountAndNetwork, perAccountFromNewNetwork } = SIGN_IN_FAILURE_LIMITS;
  assert.equal(await guessFrom(networks(0, perAccount / perAccountAndNetwork), perAccountAndNetwork), perAccount);
  assert.equal(await guessFrom(networks(50, 1), perAccountAndNetwork), perAccountFromNewNetwork);
  assert.equal(await outcome("jane@shop.ca", PASSWORD, "192.0.2.77"), "jane@shop.ca");
});

test("成百个网段轮着试：没登录成功过的网段全关；登录成功过的不受影响，店主照常进", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  const owner = "203.0.113.9";
  assert.equal(await outcome("jane@shop.ca", PASSWORD, owner), "jane@shop.ca");
  await guessFrom(networks(0, SIGN_IN_FAILURE_LIMITS.perAccountAnywhere), 1);
  assert.equal(await guessFrom(networks(400, 20), 1), 0);
  assert.equal(await outcome("jane@shop.ca", PASSWORD, "192.0.2.77"), "SIGN_IN_THROTTLED", "a network never used before");
  assert.equal(await outcome("jane@shop.ca", PASSWORD, owner), "jane@shop.ca");
});

test("一起涌进来的请求也只有上限那么多碰得到密码", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  await Promise.all(Array.from({ length: 100 }, () => outcome("jane@shop.ca", "wrong")));
  assert.equal(compared, SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork);
});

test("等到下一格就能再试；记住的网段一个月后不再算", async (t) => {
  install(t);
  const at = (time: string) => beginSignInAttempt({ email: "jane@shop.ca", ip: IP, now: new Date(time) });
  for (let index = 0; index < SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork; index += 1) await at("2027-01-04T10:03:00Z");
  await assert.rejects(at("2027-01-04T10:14:59Z"), { message: "SIGN_IN_THROTTLED" });
  await (await at("2027-01-04T10:15:00Z")).succeeded();

  const known = [...buckets].find(([id]) => id.startsWith("sign-in:known:"));
  assert.ok(known);
  const network = [...buckets.keys()].find((id) => id.startsWith("sign-in:net:"))?.split("|")[0];
  buckets.set(`${network}|2027-01-04T10:30`, { count: SIGN_IN_FAILURE_LIMITS.perNetwork, updatedAt: new Date() });
  const day = 24 * 60 * 60 * 1000;
  const now = new Date("2027-01-04T10:31:00Z").getTime();
  known[1].updatedAt = new Date(now - (KNOWN_NETWORK_DAYS - 1) * day);
  await at("2027-01-04T10:31:00Z");
  known[1].updatedAt = new Date(now - (KNOWN_NETWORK_DAYS + 1) * day);
  await assert.rejects(at("2027-01-04T10:31:00Z"), { message: "SIGN_IN_THROTTLED" });
});

test("换完密码马上能登录：哪怕在手机上点的链接、回到输错太多次的电脑上登录", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  const [computer, phone] = ["203.0.113.9", "198.51.100.4"];
  for (let index = 0; index <= SIGN_IN_FAILURE_LIMITS.perAccountAndNetwork; index += 1) {
    await outcome("jane@shop.ca", "wrong", computer);
  }
  assert.equal(await outcome("jane@shop.ca", PASSWORD, computer), "SIGN_IN_THROTTLED");
  await forgiveSignInFailures({ email: "jane@shop.ca", ip: phone });
  assert.equal(await outcome("jane@shop.ca", PASSWORD, computer), "jane@shop.ca");
});

test("有人在换着网络猜密码、新网络全被关上时：店主用邮件里的链接换了密码，换密码的那个网络马上能登录，之后也一直能", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  const phone = "198.51.100.4";
  await guessFrom(networks(0, SIGN_IN_FAILURE_LIMITS.perAccountAnywhere), 1);
  assert.equal(await outcome("jane@shop.ca", PASSWORD, phone), "SIGN_IN_THROTTLED", "没登录过的网络，密码对也进不去");

  await forgiveSignInFailures({ email: "jane@shop.ca", ip: phone });
  /// 猜的人没停：这个账号的总数又过了线
  await guessFrom(networks(1000, SIGN_IN_FAILURE_LIMITS.perAccountAnywhere + 50), 1);
  assert.equal(await outcome("jane@shop.ca", PASSWORD, "192.0.2.77"), "SIGN_IN_THROTTLED", "别的新网络照旧关着");
  assert.equal(await outcome("jane@shop.ca", PASSWORD, phone), "jane@shop.ca");
});

test("登录时把账号上记着的界面语言带进会话（换一台设备，页面跟着账号走）；没记过、记的认不出来就不带", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca"), account("sam@shop.ca"), account("lee@shop.ca")];
  savedLocales.set(accounts[0]!.id, "fr-CA").set(accounts[2]!.id, "de-DE");
  assert.equal((await signIn("jane@shop.ca"))?.locale, "fr-CA");
  assert.equal((await signIn("sam@shop.ca"))?.locale, null);
  assert.equal((await signIn("lee@shop.ca"))?.locale, null);
});

test("计数的表读写不了：照常登录；库整个查不了：说「服务繁忙」，不说密码错，也不带出库的报错", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  t.mock.method(console, "warn", () => undefined);
  t.mock.method(console, "error", () => undefined);
  const down = async () => {
    throw new Error("connection refused at db.internal:5432");
  };
  patch(t, db.rateLimitBucket, { findUnique: down, upsert: down, updateMany: down });
  assert.equal(await outcome("jane@shop.ca"), "jane@shop.ca");
  patch(t, db.adminUser, { findUnique: down });
  assert.equal(await outcome("jane@shop.ca"), "UNAVAILABLE");
});

test("库里只有单向哈希，没有邮箱和 IP", async (t) => {
  install(t);
  accounts = [account("jane@shop.ca")];
  await outcome("jane@shop.ca", "wrong");
  await outcome("jane@shop.ca");
  assert.ok(buckets.size >= 4);
  for (const id of buckets.keys()) assert.doesNotMatch(id, /jane|shop|203\.0\.113/);
});

test("登录页拿到错误码说的是人话，每种语言都有；普通的失败仍是「账号或密码错误」那句", () => {
  for (const locale of LOCALES) {
    for (const code of ["SIGN_IN_THROTTLED", "UNAVAILABLE"] as const) {
      assert.equal(customerErrorText({ code }, locale, "fallback"), CUSTOMER_ERROR_COPY[locale][code]);
    }
    assert.equal(customerErrorText({ code: "CredentialsSignin" }, locale, "fallback"), "fallback");
  }
});
