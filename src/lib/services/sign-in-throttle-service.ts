import { db } from "@/lib/db";
import { normalizeAccountEmail } from "@/lib/services/account-lookup-service";
import {
  clearRateLimit,
  countRateLimitHit,
  hashVisitorKey,
  hashVisitorNetwork,
  minutesWindowKey,
  readRateLimitCount,
  releaseRateLimit,
} from "@/lib/services/rate-limit-service";

/**
 * 登录试密码的限速。
 *
 * 只有输错才算数：核对之前先占名额（同时涌进来的请求也只放行上限那么多），密码对了再还回去。
 * 十五分钟一格，到点清零——要挡的是脚本，本人输错太多最多等到这一格结束。三道线：
 * - 同一账号 + 同一网段：盯着一个账号试，和本人自己记错，都先碰到这条；
 * - 同一网段、不分账号：拿一批泄露的口令挨个账号试；
 * - 同一账号、不分网段：换着地址试同一个账号。
 * 后两条不拦「这个账号登录成功过的网段」。知道店铺邮箱的人谁都能故意输错，所以最后一条也不拦才输错
 * 三次以内的新网段：店主换了手机、换了网络，第一次就输对，照样进得去。真有成百个地址轮着试，才对新网段全关。
 *
 * 邮箱和 IP 只以单向哈希进桶键。有没有这个账号都走同一条路、同样计数，从结果看不出账号存不存在。
 * 计数的表读写失败时照常登录：限速是附加的保护，不能自己变成登录不了的原因。
 */
export const SIGN_IN_WINDOW_MINUTES = 15;
export const SIGN_IN_FAILURE_LIMITS = {
  perAccountAndNetwork: 10,
  perNetwork: 40,
  perAccount: 30,
  /// 过了上一条，一个新网段还能试几次
  perAccountFromNewNetwork: 3,
  /// 过了这条，没登录成功过的网段都不放行
  perAccountAnywhere: 300,
} as const;
/// 登录成功过的网段记多久
export const KNOWN_NETWORK_DAYS = 30;
const KNOWN_NETWORK_WINDOW = "last-success";

/** message 就是错误码：NextAuth 把它放进回给登录页的 error，登录页按 error-copy 的同名键说话。 */
export class SignInThrottledError extends Error {
  constructor() {
    super("SIGN_IN_THROTTLED");
    this.name = "SignInThrottledError";
  }
}

type SignInSource = { email: string; ip: string | null; now?: Date };

function signInBuckets({ email, ip, now }: SignInSource) {
  const account = hashVisitorKey(`sign-in-email:${normalizeAccountEmail(email)}`);
  const network = hashVisitorNetwork(ip);
  const pairPrefix = `sign-in:pair:${account}:`;
  return {
    window: minutesWindowKey(SIGN_IN_WINDOW_MINUTES, now),
    pairPrefix,
    pair: `${pairPrefix}${network}`,
    network: `sign-in:net:${network}`,
    account: `sign-in:account:${account}`,
    known: `sign-in:known:${account}:${network}`,
  };
}

type SignInBuckets = ReturnType<typeof signInBuckets>;

async function isKnownNetwork(buckets: SignInBuckets, now: Date): Promise<boolean> {
  const row = await db.rateLimitBucket.findUnique({
    where: { bucketKey_windowKey: { bucketKey: buckets.known, windowKey: KNOWN_NETWORK_WINDOW } },
    select: { updatedAt: true },
  });
  return row !== null && now.getTime() - row.updatedAt.getTime() < KNOWN_NETWORK_DAYS * 24 * 60 * 60 * 1000;
}

async function takeAttempt(buckets: SignInBuckets, now: Date): Promise<void> {
  const { perAccountAndNetwork, perNetwork, perAccount, perAccountFromNewNetwork, perAccountAnywhere } = SIGN_IN_FAILURE_LIMITS;
  const refuse = (line: string): never => {
    console.warn("[auth] sign-in throttled", { line });
    throw new SignInThrottledError();
  };
  /// 网段已经超了就别再往下计：不然换着邮箱试的脚本每试一次都会多留一行
  const [known, networkFailures] = await Promise.all([
    isKnownNetwork(buckets, now),
    readRateLimitCount(buckets.network, buckets.window),
  ]);
  if (!known && networkFailures >= perNetwork) refuse("network");
  /// 先数最细的这条：一台老是提交旧密码的设备只锁住它自己，不把整个办公室的名额用光
  const pairHits = await countRateLimitHit(buckets.pair, buckets.window);
  if (pairHits > perAccountAndNetwork) refuse("account+network");
  const [networkHits, accountHits] = await Promise.all([
    countRateLimitHit(buckets.network, buckets.window),
    countRateLimitHit(buckets.account, buckets.window),
  ]);
  if (known) return;
  if (networkHits > perNetwork) refuse("network");
  if (accountHits > perAccount && pairHits > perAccountFromNewNetwork) refuse("account");
  if (accountHits > perAccountAnywhere) refuse("account, everywhere");
}

/** 这个网段最近登录成功过这个账号：找回密码用它认出店主本人。查不到就当不认识。 */
export async function isKnownSignInNetwork(source: SignInSource): Promise<boolean> {
  return isKnownNetwork(signInBuckets(source), source.now ?? new Date()).catch(() => false);
}

/** 记账失败不影响已经成功的登录 / 重置。 */
async function settle(tasks: Promise<unknown>[]): Promise<void> {
  for (const result of await Promise.allSettled(tasks)) {
    if (result.status === "rejected") console.warn("[auth] sign-in throttle bookkeeping failed", result.reason);
  }
}

/**
 * 核对密码之前调用：超了抛 SignInThrottledError；没超返回 succeeded()，密码对了就调用它。
 */
export async function beginSignInAttempt(source: SignInSource): Promise<{ succeeded(): Promise<void> }> {
  const now = source.now ?? new Date();
  const buckets = signInBuckets({ ...source, now });
  try {
    await takeAttempt(buckets, now);
  } catch (error) {
    if (error instanceof SignInThrottledError) throw error;
    console.warn("[auth] sign-in throttle unavailable, not limiting this attempt", error);
  }
  return {
    succeeded: () =>
      settle([
        clearRateLimit(buckets.pair, buckets.window),
        releaseRateLimit(buckets.network, buckets.window),
        releaseRateLimit(buckets.account, buckets.window),
        countRateLimitHit(buckets.known, KNOWN_NETWORK_WINDOW),
      ]),
  };
}

/**
 * 通过邮件换好了密码：这个账号之前输错的全部不算——常常是在手机上点链接、回电脑上登录，
 * 所以不分网段一起清，换密码的这个网段也记成登录成功过的。
 */
export async function forgiveSignInFailures(source: SignInSource): Promise<void> {
  const buckets = signInBuckets(source);
  await settle([
    db.rateLimitBucket.updateMany({
      where: {
        windowKey: buckets.window,
        OR: [{ bucketKey: { startsWith: buckets.pairPrefix } }, { bucketKey: buckets.account }],
      },
      data: { count: 0 },
    }),
    countRateLimitHit(buckets.known, KNOWN_NETWORK_WINDOW),
  ]);
}
