import { getServerSession, type NextAuthOptions, type Session } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import {
  normalizeUserTypeForRole,
  type AccountRole,
  type AccountUserType,
} from "@/lib/auth-role-policy";
import {
  isDemoAccountEmail,
  isDemoLoginAllowed,
  isReservedTestEmail,
  isTestAccountLoginAllowed,
} from "@/lib/demo-account";
import { storedAccountLocale } from "@/lib/services/account-locale-service";
import { findAccountByEmail } from "@/lib/services/account-lookup-service";
import { loadSessionCutoff } from "@/lib/services/session-cutoff-service";
import { SignInThrottledError, beginSignInAttempt } from "@/lib/services/sign-in-throttle-service";
import { clientIpFromHeaders } from "@/lib/services/tracked-link-service";
import {
  SESSION_IDLE_MAX_AGE_SECONDS,
  evaluateSessionClaims,
  newSessionClaims,
} from "@/lib/session-policy";

/**
 * 闲置超时（秒）：12 小时没有活动就要重新登录；另有 7 天绝对上限与「发布即失效」，
 * 见 src/lib/session-policy.ts。登录页 `sessionHint` 文案按这些值表述，两者必须一致。
 */
export { SESSION_IDLE_MAX_AGE_SECONDS };

/// 一个随机口令的哈希，不属于任何账号：邮箱没注册时也照样核对一次，登录耗时就看不出账号存不存在
const UNKNOWN_ACCOUNT_HASH = "$2b$12$PT7ZhjDZ8eLE4OR.wnsdpevp0colfAJVCeRIeWgKc1mDLfUFjYCZu";

/** 超过绝对上限、不是本次发布签发、或在换密码之前的登录：NextAuth 据此作废会话。 */
export class SessionInvalidatedError extends Error {
  constructor(message = "登录已失效") {
    super(message);
    this.name = "SessionInvalidatedError";
  }
}

/**
 * 停用与角色复核（A4 5.1，取代「删除用户」）。
 *
 * JWT 会话是无状态的：账号停用、角色变更之后，旧 token 在 7 天滚动期内照样有效
 * （bughunt #1 / #25）。所以分两层复核库里的 disabledAt / role / userType：
 * - jwt 回调：每次取会话都会跑，按用户节流到每个实例 5 分钟最多查一次库。
 *   节流放进程内存而不是 token：RSC 里的 getServerSession 写不回 cookie，
 *   token 里的「上次检查时间」永远是旧的。停用 / 账号不存在 → 抛错，
 *   NextAuth 会把这次会话当作无效（getServerSession 返回 null、清 cookie）。
 * - API 守卫（api-auth 的 requireAuth / requireRole）：走 getActiveServerSession，
 *   不吃 5 分钟窗口，付费与写操作在停用那一刻就拒绝。
 * 不放 middleware：middleware 跑在 edge，查不了库，也不该每个静态请求都查。
 */
export const ACCOUNT_RECHECK_TTL_MS = 5 * 60 * 1000;
/// API 守卫的「新鲜度」：同一请求里 jwt 回调刚查过的结果直接复用，不重复查库。
export const API_ACCOUNT_RECHECK_MAX_AGE_MS = 2_000;
const ACCOUNT_STATUS_CACHE_MAX_ENTRIES = 5_000;

export class AccountDisabledError extends Error {
  constructor(message = "账号已停用") {
    super(message);
    this.name = "AccountDisabledError";
  }
}

export type AccountStatus = {
  disabled: boolean;
  role: AccountRole;
  userType: AccountUserType | null;
};

const accountStatusCache = new Map<
  string,
  { checkedAt: number; status: AccountStatus | null }
>();

/**
 * 读账号的停用 / 角色状态。maxAgeMs 内查过就用缓存；null = 账号已不存在。
 */
export async function loadAccountStatus(
  userId: string,
  maxAgeMs: number,
): Promise<AccountStatus | null> {
  const now = Date.now();
  const cached = accountStatusCache.get(userId);
  if (cached && now - cached.checkedAt < maxAgeMs) return cached.status;

  const row = await db.adminUser.findUnique({
    where: { id: userId },
    select: { role: true, userType: true, disabledAt: true },
  });
  const status: AccountStatus | null = row
    ? {
        disabled: row.disabledAt !== null,
        role: row.role,
        userType: normalizeUserTypeForRole(row.userType, row.role),
      }
    : null;
  /// 上限只是防内存无界增长；清空的代价只是下一次多查一次库。
  if (accountStatusCache.size >= ACCOUNT_STATUS_CACHE_MAX_ENTRIES) {
    accountStatusCache.clear();
  }
  accountStatusCache.set(userId, { checkedAt: now, status });
  return status;
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "邮箱", type: "email" },
        password: { label: "密码", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null;
        /// 演示账号：生产环境禁止登录（凭据曾泄露在客户端包里），见 demo-account.ts。
        /// 保留测试域名（*.test / *.invalid …）的账号：真实生产禁止登录。
        const demoLoginBlocked = !isDemoLoginAllowed();
        const testLoginBlocked = !isTestAccountLoginAllowed();
        if (demoLoginBlocked && isDemoAccountEmail(credentials.email)) return null;
        if (testLoginBlocked && isReservedTestEmail(credentials.email)) return null;

        try {
          const attempt = await beginSignInAttempt({
            email: credentials.email,
            ip: clientIpFromHeaders(new Headers(req?.headers)),
          });
          const user = await findAccountByEmail(credentials.email, {
            id: true,
            email: true,
            name: true,
            role: true,
            userType: true,
            hashedPassword: true,
            disabledAt: true,
          });
          const valid = await bcrypt.compare(
            credentials.password,
            user?.hashedPassword ?? UNKNOWN_ACCOUNT_HASH,
          );
          /// 没这个账号、密码不对、已停用：同样返回 null（登录页统一提示），不暴露账号状态。
          if (!user || !valid || user.disabledAt) return null;
          if (demoLoginBlocked && isDemoAccountEmail(user.email)) return null;
          if (testLoginBlocked && isReservedTestEmail(user.email)) return null;

          await attempt.succeeded();
          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            userType: normalizeUserTypeForRole(user.userType, user.role),
            locale: await storedAccountLocale(user.id),
          };
        } catch (error) {
          if (error instanceof SignInThrottledError) throw error;
          /// NextAuth 把 message 原样放进回给浏览器的网址：库的报错留在日志里，
          /// 登录页只收到错误码，说「暂时用不了」而不是「密码错误」。
          console.error("[auth] sign-in failed on our side", error);
          throw new Error("UNAVAILABLE");
        }
      },
    }),
  ],
  pages: {
    signIn: "/login",
  },
  /**
   * 滚动会话：连续 SESSION_IDLE_MAX_AGE_SECONDS 没有活动才失效，活跃用户不会在
   * 干活到一半被踢出去。updateAge 决定「多久续一次签」——设为 1 小时，既不会每次
   * 请求都重签 JWT，又能保证登录页承诺的免登录时长是真的。绝对上限与发布即失效
   * 在 jwt 回调与 middleware 里另判（session-policy）。
   *
   * 注意：改这里等于改所有人的免登录时长，登录页 sessionHint 的文案必须同步，
   * tests/session-lifetime.test.ts 会守住两者一致。
   */
  session: {
    strategy: "jwt",
    maxAge: SESSION_IDLE_MAX_AGE_SECONDS,
    updateAge: 60 * 60,
  },
  secret: process.env.AUTH_SECRET,
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = (
          user as {
            role?: "SUPER_ADMIN" | "OPERATOR" | "REVIEWER" | "CUSTOMER";
          }
        ).role;
        token.userType =
          (user as { userType?: "BUSINESS" | "PERSONAL" | "OPERATOR" | "SUPER_ADMIN" | null })
            .userType ?? null;
        /// 账号上记着的语言：这台设备自己还没选过语言时，middleware 照它定页面语言
        token.locale = user.locale ?? null;
        Object.assign(token, newSessionClaims());
      }

      /// 刚登录（authorize 已查过停用）不用再查；之后每次取会话按 TTL 复核。
      /// 前端主动 update() 时不吃缓存，立刻按库里的角色刷新。
      if (!user && token.id) {
        /// 登录满 7 天、或不是本次发布签发的登录 → 作废（getServerSession 返回 null、清 cookie）
        if (evaluateSessionClaims(token) !== "ok") {
          throw new SessionInvalidatedError();
        }
        let status: AccountStatus | null;
        let cutoff: number | null;
        try {
          [status, cutoff] = await Promise.all([
            loadAccountStatus(
              token.id as string,
              trigger === "update" ? 0 : ACCOUNT_RECHECK_TTL_MS,
            ),
            loadSessionCutoff(token.id as string),
          ]);
        } catch (err) {
          /// 库抖动时不把所有在线用户踢下线；API 守卫还会再查一次。
          console.warn("[auth] account recheck failed, keeping session", err);
          return token;
        }
        if (!status || status.disabled) {
          throw new AccountDisabledError();
        }
        /// 换密码之前的登录（别的设备、或拿到旧密码的人）不再算数
        if (cutoff !== null && (token.loginAt as number) < cutoff) {
          throw new SessionInvalidatedError();
        }
        token.role = status.role;
        token.userType = status.userType;
      }

      return token;
    },
    session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
        session.user.role =
          (token.role as
            | "SUPER_ADMIN"
            | "OPERATOR"
            | "REVIEWER"
            | "CUSTOMER") || "CUSTOMER";
        session.user.userType =
          (token.userType as
            | "BUSINESS"
            | "PERSONAL"
            | "OPERATOR"
            | "SUPER_ADMIN"
            | null
            | undefined) ?? null;
      }
      return session;
    },
  },
};

/**
 * API 守卫专用的会话：getServerSession + 立即查库复核（不吃 5 分钟窗口）。
 * - 停用 / 账号已不存在 → null（守卫回 401，前端走重新登录）；
 * - 角色 / persona 以库里为准写回 session，改角色即时生效；
 * - 查库失败时退回会话原值（与 jwt 回调同一取舍：库抖动不等于账号有问题）。
 */
export async function getActiveServerSession(): Promise<Session | null> {
  return verifyActiveSession(await getServerSession(authOptions));
}

/** getActiveServerSession 的可测核心：拿一个已解出的会话去库里复核。 */
export async function verifyActiveSession(
  session: Session | null,
): Promise<Session | null> {
  const userId = session?.user?.id;
  if (!session?.user || !userId) return session;
  let status: AccountStatus | null;
  try {
    status = await loadAccountStatus(userId, API_ACCOUNT_RECHECK_MAX_AGE_MS);
  } catch (err) {
    console.warn("[auth] api account recheck failed, using session claims", err);
    return session;
  }
  if (!status || status.disabled) return null;
  session.user.role = status.role;
  session.user.userType = status.userType;
  return session;
}

export const __test__ = {
  resetAccountStatusCache(): void {
    accountStatusCache.clear();
  },
  /// 把缓存里的检查时间往前推，模拟「jwt 回调几秒前查过」。
  ageAccountStatusCache(ms: number): void {
    for (const entry of accountStatusCache.values()) entry.checkedAt -= ms;
  },
};
