import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { PASSWORD_BCRYPT_COST, passwordPolicyViolation } from "@/lib/config/password-policy";
import { isMissingTableError } from "@/lib/prisma-errors";
import { bumpRateLimit, hourlyWindowKey, RateLimitExceededError } from "@/lib/services/rate-limit-service";
import { forgetSessionCutoff, writeSessionCutoff } from "@/lib/services/session-cutoff-service";
import { SignInThrottledError, beginSignInAttempt } from "@/lib/services/sign-in-throttle-service";

/**
 * 账号页（/app/account）上商家自己能改的两样：登录密码、店名。
 * 「片子做好了发邮件」的开关在 video-notification-service，界面语言在 account-locale-service。
 */

export const SHOP_NAME_MAX_LENGTH = 80;
/// 改名不花钱，限速只为挡住脚本
export const SHOP_RENAME_LIMIT_PER_HOUR = 20;

export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; reason: "weak_password" | "same_password" | "wrong_password" | "throttled" | "account_gone" };

type PasswordAccount = { email: string; hashedPassword: string };

export type ChangePasswordDeps = {
  findAccount?: (userId: string) => Promise<PasswordAccount | null>;
  /** 旧密码的哈希还是那一个才换（两处同时改，只成一处）；返回换成了没有 */
  savePassword?: (input: { userId: string; previousHash: string; hashedPassword: string; now: Date }) => Promise<boolean>;
  beginAttempt?: typeof beginSignInAttempt;
  verify?: (password: string, hash: string) => Promise<boolean>;
  hash?: (password: string) => Promise<string>;
  now?: () => Date;
};

async function findPasswordAccount(userId: string): Promise<PasswordAccount | null> {
  const user = await db.adminUser.findUnique({
    where: { id: userId },
    select: { email: true, hashedPassword: true, disabledAt: true },
  });
  return user && !user.disabledAt ? { email: user.email, hashedPassword: user.hashedPassword } : null;
}

export async function savePasswordAndEndSessions(
  input: { userId: string; previousHash: string; hashedPassword: string; now: Date },
  client: Pick<PrismaClient, "$transaction"> = db,
): Promise<boolean> {
  const save = (endSessions: boolean) =>
    client.$transaction(async (tx) => {
      const updated = await tx.adminUser.updateMany({
        where: { id: input.userId, disabledAt: null, hashedPassword: input.previousHash },
        data: { hashedPassword: input.hashedPassword },
      });
      if (updated.count !== 1) return false;
      /// 还没用的找回密码链接一并作废：换密码常常就是因为怕别人拿到了邮箱
      await tx.passwordResetToken.updateMany({ where: { userId: input.userId, usedAt: null }, data: { usedAt: input.now } });
      if (endSessions) await writeSessionCutoff(tx, input.userId, input.now);
      return true;
    });
  const saved = await save(true).catch((error: unknown) => {
    /// AccountSetting 表还没建：上面那一笔整体回滚了，不带「别的设备退出」再来一次，不能因此换不了密码
    if (!isMissingTableError(error)) throw error;
    return save(false);
  });
  if (saved) forgetSessionCutoff(input.userId);
  return saved;
}

/**
 * 登录着换密码：先核对现在的密码，再存新的，并记下这一刻——早于它的登录（别的设备）一分钟内失效。
 * 这台设备上的登录也早于这一刻，页面拿新密码马上重新登录一次。
 * 核对旧密码和登录用同一套限速、同一份计数：输错算登录输错，超了要等 15 分钟。
 */
export async function changeAccountPassword(
  input: { userId: string; currentPassword: string; newPassword: string; ip: string | null },
  deps: ChangePasswordDeps = {},
): Promise<ChangePasswordResult> {
  /// 规则先查：不碰库就能答复
  if (passwordPolicyViolation(input.newPassword)) return { ok: false, reason: "weak_password" };
  if (input.newPassword === input.currentPassword) return { ok: false, reason: "same_password" };

  const account = await (deps.findAccount ?? findPasswordAccount)(input.userId);
  if (!account) return { ok: false, reason: "account_gone" };

  let attempt: Awaited<ReturnType<typeof beginSignInAttempt>>;
  try {
    attempt = await (deps.beginAttempt ?? beginSignInAttempt)({ email: account.email, ip: input.ip });
  } catch (error) {
    if (error instanceof SignInThrottledError) return { ok: false, reason: "throttled" };
    throw error;
  }
  if (!(await (deps.verify ?? bcrypt.compare)(input.currentPassword, account.hashedPassword))) {
    return { ok: false, reason: "wrong_password" };
  }
  await attempt.succeeded();

  const hashedPassword = await (deps.hash ?? ((password: string) => bcrypt.hash(password, PASSWORD_BCRYPT_COST)))(input.newPassword);
  const saved = await (deps.savePassword ?? savePasswordAndEndSessions)({
    userId: input.userId,
    previousHash: account.hashedPassword,
    hashedPassword,
    now: (deps.now ?? (() => new Date()))(),
  });
  /// 没换成只有一种情况：这几百毫秒里密码已经被另一处改掉、或者账号停用了。那一处的「现在的密码」就不是这一个
  return saved ? { ok: true } : { ok: false, reason: "wrong_password" };
}

export type RenameShopResult = { ok: true; name: string } | { ok: false; reason: "invalid_name" | "rate_limited" };

/** 店名：去掉首尾空白、连着的空白并成一个；空的、太长的不收。 */
export function cleanShopName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= SHOP_NAME_MAX_LENGTH ? name : null;
}

/** 改店名（工作区的名字：侧栏、账号页显示它）。 */
export async function renameShop(userId: string, rawName: string, now = new Date()): Promise<RenameShopResult> {
  const name = cleanShopName(rawName);
  if (!name) return { ok: false, reason: "invalid_name" };
  try {
    await bumpRateLimit(`shop-rename:${userId}`, hourlyWindowKey(now), SHOP_RENAME_LIMIT_PER_HOUR);
  } catch (error) {
    if (error instanceof RateLimitExceededError) return { ok: false, reason: "rate_limited" };
    throw error;
  }
  await db.workspace.updateMany({ where: { ownerId: userId }, data: { name } });
  return { ok: true, name };
}
