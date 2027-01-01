import type { UsageResource } from "@prisma/client";

/**
 * starter/studio are the Phase 1 product plans. free/pro remain accepted as
 * aliases for accounts created before those plans existed.
 * trial（D5，2026-10-25）：本轮上线后自助注册的新账号，额度见 TRIAL_LIMITS。
 */
export type QuotaPlanId = "trial" | "starter" | "studio" | "free" | "pro";

const STARTER_LIMITS: Record<UsageResource, number> = {
  VIDEO_DISPATCH: 30,
  PLAN_PREVIEW: 120,
  BLOB_UPLOAD_BYTES: 1024 * 1024 * 1024, // 1 GiB / month
  SEEDANCE_SEGMENT: 60,
  // The sealed digital-human feature cannot consume this compatibility meter.
  DIGITAL_HUMAN_AD: 0,
};

const STUDIO_LIMITS: Record<UsageResource, number> = {
  VIDEO_DISPATCH: 200,
  PLAN_PREVIEW: 600,
  BLOB_UPLOAD_BYTES: 10 * 1024 * 1024 * 1024, // 10 GiB / month
  SEEDANCE_SEGMENT: 400,
  // The sealed digital-human feature cannot consume this compatibility meter.
  DIGITAL_HUMAN_AD: 0,
};

/**
 * 试用档（D5）：只收紧两个真金白银的计量——视频条数与 AI 画面段数；
 * 方案预览与上传流量照 starter，不让试用账号连「看一眼方案」都做不了。
 * 产品图与内容计划不走月度计量，而是按小时限流（paid-action-rate-limit）。
 */
const TRIAL_LIMITS: Record<UsageResource, number> = {
  ...STARTER_LIMITS,
  VIDEO_DISPATCH: 3,
  SEEDANCE_SEGMENT: 6,
};

/** 月度限额（PERSONAL / BUSINESS 共用） */
export const QUOTA_LIMITS: Record<
  QuotaPlanId,
  Record<UsageResource, number>
> = {
  trial: TRIAL_LIMITS,
  starter: STARTER_LIMITS,
  studio: STUDIO_LIMITS,
  free: STARTER_LIMITS,
  pro: STUDIO_LIMITS,
};

/**
 * 每个账号一个月能开几轮脚本（一轮 = 一份镜头脚本 + 两张开场画面，约 100 点）。片子的条数管不到这一步：
 * 以前只按小时限流，一个免费账号一晚上就能把大家共用的出图余额用完。
 * 付费档留足余地（平均每条片三轮），试用 3 条片给 10 轮。可用 STORYBOARD_MONTHLY_LIMIT_<档位> 覆盖。
 */
export const STORYBOARD_ROUNDS_PER_MONTH: Record<QuotaPlanId, number> = {
  trial: 10,
  starter: 90,
  studio: 600,
  free: 90,
  pro: 600,
};

/**
 * 所有试用账号一天合起来最多画几张开场画面（一轮两张，重画一张算一张），约 5,800 点。
 * 挡的是批量注册：单个账号的上限挡不住一百个账号。可用 TRIAL_OPENING_FRAMES_PER_DAY 覆盖，0 = 试用出图先停。
 */
export const TRIAL_OPENING_FRAMES_PER_DAY = 120;

/**
 * 一个试用账号一天最多画几张：第一天就把这个月的十轮全开完也够（一轮两张），正常试用碰不到。
 * 没有这一道，三个账号反复重画就能把上面合用的 120 张占光，当天别的人谁都试不了。
 */
export const TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY = 20;

/**
 * 试用的确定性信号：注册路由把 AdminUser.subscriptionTier 写成 "trial"。
 *
 * 为什么不是 Workspace.planId = "trial"：planId 外键指向 PlanEntitlement，
 * 本轮不加数据迁移就没有 trial 那一行。subscriptionTier 的默认值是 "free"，
 * 所以存量账号（含脚本建的验收账号）一律不受影响。
 * 转正只有超管手工一条路：把该账号的 subscriptionTier 改回 "free"（线上收款 2026-11-16 定了不做）。
 */
export const TRIAL_SUBSCRIPTION_TIER = "trial";

/** resolveQuotaPlan 读工作区时用的 select（与 quotaPlanFromWorkspace 成对使用）。 */
export const QUOTA_PLAN_WORKSPACE_SELECT = {
  planId: true,
  owner: { select: { subscriptionTier: true } },
} as const;

/**
 * 工作区套餐 → 计量档。Workspace.planId 仍是主依据：studio 永远是 studio
 * （超管给试用账号手工开 studio 也立即生效）；starter 账号带试用标记时按 trial 计。
 */
export function quotaPlanFromWorkspace(
  workspace:
    | { planId: string | null; owner?: { subscriptionTier: string | null } | null }
    | null
    | undefined,
): QuotaPlanId {
  if (workspace?.planId === "studio") return "studio";
  if (workspace?.owner?.subscriptionTier === TRIAL_SUBSCRIPTION_TIER) return "trial";
  return "starter";
}

export const REGISTER_RATE_LIMIT = {
  perIpPerHour: 8,
  perEmailPerDay: 3,
} as const;

export const USAGE_RESOURCE_LABELS: Record<UsageResource, string> = {
  VIDEO_DISPATCH: "视频生成次数",
  PLAN_PREVIEW: "方案预览次数",
  BLOB_UPLOAD_BYTES: "素材上传流量",
  SEEDANCE_SEGMENT: "AI 画面段数",
  DIGITAL_HUMAN_AD: "数字人探店广告",
};
