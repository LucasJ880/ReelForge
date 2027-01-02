/**
 * 写脚本、出开场画面这一步的限流。片子条数（月度额度）要到派发才扣，管不到这里，可这一步同样花真钱。
 *
 * 五道，任何一道没放行，前面已经占的名额都还回去：
 * - 每个账号每月能开几轮（按档位，STORYBOARD_ROUNDS_PER_MONTH）；
 * - 一个试用账号一天能画几张（TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY）——不让几个账号占光合用的那份；
 * - 所有试用账号一天合起来能画几张（TRIAL_OPENING_FRAMES_PER_DAY）——挡批量注册的账号，快用完、用完了都告诉团队；
 * - 每个账号每小时能开几轮、能重画几次——挡浏览器循环和误点。
 *
 * 只数商家在页面上直接点的；机器开拍另有每周上限。按月、按天的和别的月度额度一样：本地不开、内部账号不计。
 */
import {
  STORYBOARD_ROUNDS_PER_MONTH,
  TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY,
  TRIAL_OPENING_FRAMES_PER_DAY,
} from "@/lib/config/quota-tiers";
import { runAfterResponse } from "@/lib/services/notification-service";
import { sendOpsAlert } from "@/lib/services/ops-alert-service";
import {
  currentUsagePeriodKey,
  isQuotaEnforced,
  resolveQuotaPlan,
} from "@/lib/services/quota-service";
import {
  bumpRateLimit,
  dailyWindowKey,
  hourlyWindowKey,
  RateLimitExceededError,
  readRateLimitCount,
  releaseRateLimit,
} from "@/lib/services/rate-limit-service";
import { DIRECTOR_OPENING_CANDIDATES } from "@/lib/video-generation/director-line";
import { StoryboardRequestError } from "@/lib/video-generation/storyboard-request-error";

const CREATE_PER_HOUR_DEFAULT = 10;
const FRAME_REGENERATE_PER_HOUR_DEFAULT = 30;
const TRIAL_FRAMES_BUCKET = "storyboard-trial-frames:all";
const trialFramesBucket = (userId: string) => `storyboard-trial-frames:user:${userId}`;

type StoryboardPaidAction = "create" | "frame-regenerate";

interface Meter {
  bucket: string;
  window: string;
  max: number;
  /// 这一下占几个名额
  units: number;
  /// 数的是画面张数：一张都没去画就还回去
  countsFrames?: true;
  refusal: () => StoryboardRequestError;
  /// 合用的那份才有：记到第几个名额先提醒团队一声，用完了再说一次
  tellTeam?: { nearlyAt: number; about: (state: "nearly" | "used_up") => void };
}

function limitFromEnv(name: string, fallback: number, bounds: { min: number; max: number }): number {
  const configured = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(configured) && configured >= bounds.min ? Math.min(configured, bounds.max) : fallback;
}

function hourlyMeter(action: StoryboardPaidAction, userId: string): Meter {
  const max =
    action === "create"
      ? limitFromEnv("STORYBOARD_CREATE_RATE_LIMIT_PER_HOUR", CREATE_PER_HOUR_DEFAULT, { min: 1, max: 500 })
      : limitFromEnv("STORYBOARD_FRAME_REGEN_RATE_LIMIT_PER_HOUR", FRAME_REGENERATE_PER_HOUR_DEFAULT, { min: 1, max: 500 });
  return {
    bucket: `storyboard-${action}:user:${userId}`,
    window: hourlyWindowKey(),
    max,
    units: 1,
    refusal: () =>
      new StoryboardRequestError(
        action === "create"
          ? `一小时内最多发起 ${max} 轮故事板。已生成的故事板都还在，请稍后再开新的一轮。`
          : `一小时内最多重做 ${max} 次分镜，请稍后再试；已生成的画面都会保留。`,
        "RATE_LIMITED",
        429,
      ),
  };
}

/** 这个账号这个月能写几份脚本（套餐定的，环境变量可以改）。 */
function monthlyRounds(plan: Awaited<ReturnType<typeof resolveQuotaPlan>>): number {
  return limitFromEnv(`STORYBOARD_MONTHLY_LIMIT_${plan.toUpperCase()}`, STORYBOARD_ROUNDS_PER_MONTH[plan], { min: 1, max: 100_000 });
}

const monthlyRoundsBucket = (userId: string) => `storyboard-month:user:${userId}`;

/**
 * 这个月还能写几份脚本：给创作页提前说的（快用完时写在按钮下面，用完了就不让人白填表）。
 * 不限量的时候、读不到的时候 → null，页面什么都不说；真正拦不拦还是 takeStoryboardSlots 说了算。
 */
export async function readStoryboardRoundsLeft(userId: string): Promise<{ left: number; limit: number } | null> {
  if (!isQuotaEnforced()) return null;
  try {
    const limit = monthlyRounds(await resolveQuotaPlan(userId));
    const used = await readRateLimitCount(monthlyRoundsBucket(userId), currentUsagePeriodKey());
    return { left: Math.max(0, limit - used), limit };
  } catch (error) {
    console.warn("[storyboard-limit] monthly count unavailable", error);
    return null;
  }
}

async function longTermMeters(action: StoryboardPaidAction, userId: string): Promise<Meter[]> {
  const plan = await resolveQuotaPlan(userId);
  const meters: Meter[] = [];
  if (action === "create") {
    const max = monthlyRounds(plan);
    meters.push({
      bucket: monthlyRoundsBucket(userId),
      window: currentUsagePeriodKey(),
      max,
      units: 1,
      refusal: () =>
        new StoryboardRequestError(
          `这个月的 ${max} 轮脚本用完了，下个月自动恢复；急用请联系我们。`,
          "STORYBOARD_LIMIT_REACHED",
          429,
        ),
    });
  }
  if (plan === "trial") {
    const window = dailyWindowKey();
    const units = action === "create" ? DIRECTOR_OPENING_CANDIDATES : 1;
    const shared = limitFromEnv("TRIAL_OPENING_FRAMES_PER_DAY", TRIAL_OPENING_FRAMES_PER_DAY, { min: 0, max: 100_000 });
    meters.push(
      {
        bucket: trialFramesBucket(userId),
        window,
        max: TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY,
        units,
        countsFrames: true,
        refusal: () =>
          new StoryboardRequestError(
            "这个试用账号今天的出图名额用完了，没有扣额度。请明天再试；急用请联系我们。",
            "STORYBOARD_LIMIT_REACHED",
            429,
            { reason: "TRIAL_ACCOUNT_DAILY_LIMIT" },
          ),
      },
      {
        bucket: TRIAL_FRAMES_BUCKET,
        window,
        max: shared,
        units,
        countsFrames: true,
        refusal: () =>
          new StoryboardRequestError(
            "试用账号今天合用的出图名额用完了，没有扣额度。请明天再试；急用请联系我们。",
            "STORYBOARD_LIMIT_REACHED",
            429,
            { reason: "TRIAL_DAILY_LIMIT" },
          ),
        /// 0 是自己关的，不用提醒
        ...(shared > 0
          ? { tellTeam: { nearlyAt: Math.ceil(shared * 0.75), about: (state) => alertTrialFrames(state, shared, window) } }
          : {}),
      },
    );
  }
  return meters;
}

/// 用完之后新来的试用客户谁都做不了，要有人看：是真的火了，还是有人在批量注册。用到四分之三先说一声，还来得及调高。
/// 外发最慢十几秒，放到回话之后，不让商家等
function alertTrialFrames(state: "nearly" | "used_up", max: number, day: string): void {
  const usedUp = state === "used_up";
  runAfterResponse(() =>
    sendOpsAlert({
      kind: "trial_frames_used_up",
      dedupeKey: `trial-frames-${state}`,
      window: "day",
      title: `今天所有试用账号合用的开场画面${usedUp ? "用完了" : "用了四分之三"}`,
      lines: [
        `${day}（UTC）一共 ${max} 张。${usedUp ? "到明天之前" : "用完之后到明天之前"}，试用账号写不了脚本、也画不了开场画面；付费账号不受影响`,
        "先看今天新注册的账号多不多、像不像同一批人；是真客户就把 TRIAL_OPENING_FRAMES_PER_DAY 调高，再重新部署",
      ],
    }),
  );
}

/** 名额还不上不能盖住真正要说的话：只记日志。 */
async function giveBack(taken: ReadonlyArray<Pick<Meter, "bucket" | "window">>): Promise<void> {
  for (const { bucket, window } of taken) {
    await releaseRateLimit(bucket, window).catch((error: unknown) => {
      console.warn("[storyboard-limit] failed to give a slot back (ignored)", bucket, (error as Error).message);
    });
  }
}

/**
 * 供应商没画成、出图的钱也退了的那一张：它占的试用名额还回去（账号自己的和大家合用的各一个），按下单那天算，
 * 只减到 0。每月的脚本轮数不还——写手的钱已经花了。只有试用账号占过这两份；不是试用账号、没开额度时什么都不做。
 */
export async function giveBackRefundedTrialFrame(userId: string, orderedAt: Date): Promise<void> {
  if (!isQuotaEnforced() || (await resolveQuotaPlan(userId)) !== "trial") return;
  const window = dailyWindowKey(orderedAt);
  await giveBack([{ bucket: trialFramesBucket(userId), window }, { bucket: TRIAL_FRAMES_BUCKET, window }]);
}

export interface StoryboardSlots {
  /** 这一轮没建成（写库失败、撞上同一次提交的另一个请求）：这一次占的全还。 */
  giveBackAll: () => Promise<void>;
  /**
   * 写手没写成：不是商家的错，页面上让他「再点一次」，这一轮的名额全还。还也有上限——一小时里没写成的次数
   * 超过每小时能开的轮数就不再还，防止有人拿必然失败的请求反复白调模型。
   */
  giveBackAfterFailure: () => Promise<void>;
  /**
   * 一张都没去画（重画被拒、脚本还在写就取消了）：按张数算的两份还回去，不然一个账号反复点，
   * 就能把大家当天的名额占光。这个账号每月、每小时的照数。
   */
  giveBackUndrawnFrames: () => Promise<void>;
}

/** 占名额；放行就返回「还回去」的三种办法，没放行就抛给人看的那句话。 */
export async function takeStoryboardSlots(input: {
  userId: string;
  action: StoryboardPaidAction;
  /// 内部账号（isQuotaExemptSession）：不计每月与试用合计，每小时的照计
  quotaExempt?: boolean;
}): Promise<StoryboardSlots> {
  const { userId, action } = input;
  const hourly = hourlyMeter(action, userId);
  const meters = [
    ...(isQuotaEnforced() && !input.quotaExempt ? await longTermMeters(action, userId) : []),
    hourly,
  ];
  const taken: Meter[] = [];
  for (const meter of meters) {
    for (let unit = 0; unit < meter.units; unit += 1) {
      try {
        const used = await bumpRateLimit(meter.bucket, meter.window, meter.max);
        taken.push(meter);
        if (used === meter.tellTeam?.nearlyAt) meter.tellTeam.about("nearly");
      } catch (error) {
        const refused = error instanceof RateLimitExceededError;
        /// 计数是先加后判：被拒的那一下也已经加上去了，一起还
        await giveBack(refused ? [...taken, meter] : taken);
        if (!refused) throw error;
        console.warn("[storyboard-limit] refused", { bucket: meter.bucket, window: meter.window, max: meter.max, userId });
        meter.tellTeam?.about("used_up");
        throw meter.refusal();
      }
    }
  }
  return {
    giveBackAll: () => giveBack(taken),
    giveBackUndrawnFrames: () => giveBack(taken.filter((meter) => meter.countsFrames)),
    giveBackAfterFailure: async () => {
      try {
        await bumpRateLimit(`storyboard-${action}-failed:user:${userId}`, hourly.window, hourly.max);
      } catch (error) {
        if (!(error instanceof RateLimitExceededError)) {
          console.warn("[storyboard-limit] failed to count a failed round (ignored)", (error as Error).message);
        }
        return;
      }
      await giveBack(taken);
    },
  };
}
