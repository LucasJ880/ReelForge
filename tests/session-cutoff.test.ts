import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import type { JWT } from "next-auth/jwt";

import { getPasswordResetCopy } from "../src/i18n/password-reset-copy";
import { LOCALES, type Locale } from "../src/i18n/config";
import { SessionInvalidatedError, authOptions } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  SESSION_CUTOFF_TTL_MS,
  forgetSessionCutoff,
  loadSessionCutoff,
} from "../src/lib/services/session-cutoff-service";

/**
 * 换密码之后别的设备要重新登录（AccountSetting.sessionsValidAfter）。不连库，跑的是真实的 jwt 回调。
 */

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
  Object.assign(record, values);
  t.after(() => void Object.assign(record, originals));
}

const CUTOFF = new Date("2027-01-04T10:00:00.700Z");
const seconds = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

/// 每个用例用不同的账号：两层缓存都按账号记
let sequence = 0;
function setup(t: TestContext, readSetting: () => Promise<{ sessionsValidAfter: Date | null } | null>) {
  sequence += 1;
  const userId = `user-${sequence}`;
  const reads = { count: 0 };
  patch(t, db.adminUser, { findUnique: async () => ({ role: "CUSTOMER", userType: "PERSONAL", disabledAt: null }) });
  patch(t, db.accountSetting, {
    findUnique: async () => {
      reads.count += 1;
      return readSetting();
    },
  });
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T12:00:00Z") });
  const jwt = (loginAt: number) =>
    authOptions.callbacks!.jwt!({ token: { id: userId, loginAt, release: null } } as unknown as {
      token: JWT;
      user: never;
      account: null;
    });
  return { userId, reads, jwt };
}

test("换密码之前的登录作废，之后的照常；换完同一秒就登录的也算之后", async (t) => {
  const { jwt } = setup(t, async () => ({ sessionsValidAfter: CUTOFF }));
  await assert.rejects(async () => jwt(seconds("2027-01-04T09:59:59Z")), SessionInvalidatedError);
  assert.equal((await jwt(seconds("2027-01-04T10:00:00Z"))).role, "CUSTOMER");
  assert.equal((await jwt(seconds("2027-01-04T11:00:00Z"))).role, "CUSTOMER");
});

test("没换过密码（没有这一行，或只存了语言）：谁也不受影响", async (t) => {
  for (const setting of [null, { sessionsValidAfter: null }]) {
    const { jwt } = setup(t, async () => setting);
    assert.equal((await jwt(seconds("2027-01-04T08:00:00Z"))).role, "CUSTOMER");
    t.mock.timers.reset();
  }
});

test("表还没建、或库读失败：不把人踢下线；之前已经知道的截止时刻继续算", async (t) => {
  const warnings = t.mock.method(console, "warn", () => undefined);
  const missing = new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  const first = setup(t, async () => Promise.reject(missing));
  assert.equal((await first.jwt(seconds("2027-01-04T08:00:00Z"))).role, "CUSTOMER");
  assert.equal(warnings.mock.callCount(), 0, "a table that is not there yet is normal, not worth a log line per minute");
  t.mock.timers.reset();

  let down = false;
  const second = setup(t, async () => {
    if (down) throw new Error("connection reset");
    return { sessionsValidAfter: CUTOFF };
  });
  assert.equal(await loadSessionCutoff(second.userId), seconds("2027-01-04T10:00:00Z"));
  down = true;
  t.mock.timers.tick(SESSION_CUTOFF_TTL_MS);
  assert.equal(await loadSessionCutoff(second.userId), seconds("2027-01-04T10:00:00Z"));
  assert.equal(second.reads.count, 2);
});

test("一分钟内只读一次库；过了一分钟、或本实例刚换完密码，立刻按新值判", async (t) => {
  let setting: { sessionsValidAfter: Date } | null = null;
  const { userId, reads, jwt } = setup(t, async () => setting);
  const earlier = seconds("2027-01-04T09:00:00Z");
  await jwt(earlier);
  await jwt(earlier);
  assert.equal(reads.count, 1);

  setting = { sessionsValidAfter: CUTOFF };
  t.mock.timers.tick(SESSION_CUTOFF_TTL_MS - 1);
  await jwt(earlier);
  assert.equal(reads.count, 1, "another device may stay in for up to a minute");
  t.mock.timers.tick(1);
  await assert.rejects(async () => jwt(earlier), SessionInvalidatedError);

  setting = { sessionsValidAfter: new Date("2027-01-04T12:00:30Z") };
  forgetSessionCutoff(userId);
  await assert.rejects(async () => jwt(seconds("2027-01-04T12:00:00Z")), SessionInvalidatedError);
});

test("换密码的页面说清楚：别的设备会在一分钟内退出登录", () => {
  const phrase: Record<Locale, RegExp> = {
    "zh-CN": /其他设备.*一分钟/,
    "en-US": /other devices.*minute/i,
    "fr-CA": /autres appareils.*une minute/i,
  };
  for (const locale of LOCALES) assert.match(getPasswordResetCopy(locale).reset.lead, phrase[locale]);
});
