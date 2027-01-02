import type { Prisma, VideoBriefStatus } from "@prisma/client";
import { db } from "@/lib/db";
import type { ExchangePulse, PulsePlan } from "@/lib/exchange/pulse";
import { filmFailedAt } from "@/lib/library/film-failure";
import { countNewLeads } from "@/lib/services/lead-service";
import { savedProductNameForPhoto } from "@/lib/services/product-by-photo";
import { CANCELLABLE_JOB_STATUSES, COMPOSING_STATUSES } from "@/lib/video-generation/film-cancel";
import { getUsageSummary, type UsageMeterSnapshot } from "@/lib/services/quota-service";
import { CUSTOMER_CANCELLED_CLASS } from "@/lib/services/single-video-cancel-service";

/**
 * 交易台读数的唯一口径（1025 · B1.1 / B1.2）：壳层、创作页、成品库共用。
 * 数值只从这里来。
 *
 * 规则：
 *  - 一律 DB count / groupBy，不再扫成品库列表（之前每个来源只取 100 行，重度账号的
 *    成片数被截断、成功率被系统性压低）。
 *  - 只数访问者本人的数据（成品库样片一律不计）；零就是零。
 *  - 「生成中」只指供应商侧真有活跃任务的视频（不含排队、暂停与图文帖）；
 *    「成片」只数视频，图文帖与短视频帖不算。
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const NEEDS_ATTENTION_WINDOW_DAYS = 7;

/** 单条订单「失败」的 brief 状态（与 business-status 的 pickStatus 同口径）。 */
const FAILED_BRIEF_STATUSES: VideoBriefStatus[] = ["RENDER_FAILED", "QA_REJECTED", "DROPPED"];
/** 单条订单「已成片」的 brief 状态（QA_PENDING 起即已写入成片）。 */
const READY_BRIEF_STATUSES: VideoBriefStatus[] = [
  "QA_PENDING",
  "QA_APPROVED",
  "PUBLISH_PENDING",
  "PUBLISHED",
  "METRICS_COLLECTING",
  "SCORED",
  "ARCHIVED",
];

type Range = { gte: Date };

/* ── 共用的 where 片段：计数与「需要处理」列表必须用同一份，才能同名必同值 ── */

/** 本人自助创作（unified_input）的单条订单的 brief，未下架。 */
export function ownedBriefWhere(userId: string): Prisma.VideoBriefWhereInput {
  return {
    takedownAt: null,
    contentAngle: { round: { deliveryOrder: { createdById: userId, productCategory: "unified_input" } } },
  };
}

/**
 * 「失败那一刻」落在窗口内：取 finishedAt（只在这一轮进入终态时写；重试会清空、再失败重写），
 * 旧数据没有 finishedAt 才退回 updatedAt。不能直接用 updatedAt：返还打标（quotaRefundedAt）、
 * 刷新状态这类与失败无关的写入都会刷新它，「看过了」之后失败又冒回徽标、7 天窗口也被重新起算。
 */
function failedAtIn(range: Range) {
  return { OR: [{ finishedAt: range }, { finishedAt: null, updatedAt: range }] };
}

/**
 * brief 判失败的那一刻：失败分段或失败成片的 finishedAt；两者都没有时间戳（无任务 brief、
 * QA 驳回等）才退回 brief 的 updatedAt。
 */
function briefFailedAtIn(range: Range): Prisma.VideoBriefWhereInput {
  const stamped = { status: "FAILED" as const, finishedAt: { not: null } };
  return {
    OR: [
      { videoJobs: { some: { status: "FAILED", finishedAt: range } } },
      { finalVideo: { is: { status: "FAILED", finishedAt: range } } },
      { videoJobs: { none: stamped }, NOT: { finalVideo: { is: stamped } }, updatedAt: range },
    ],
  };
}

/** 还在路上的分段：排队 / 生成中 / 暂停。 */
const ACTIVE_JOB_STATUSES = ["QUEUED", "RUNNING", "PAUSED"] as const;

/** 已成片：成片合成完成，或 brief 已进入成片之后的状态。 */
const ORDER_READY: Prisma.VideoBriefWhereInput = {
  OR: [{ finalVideo: { is: { status: "READY" } } }, { status: { in: READY_BRIEF_STATUSES } }],
};

/**
 * 单条订单失败的四种情形（与 business-status 的 pickStatus + 成品库 refineOrderLibraryStatus 同口径）：
 * brief 判失败 / 成片合成失败 / 分段全部失败 / 有分段失败且没有分段还在路上（也没成片、没在合成）。
 * 传 range 时按「失败那一刻」落在窗口内筛（finishedAt 为准，见 failedAtIn / briefFailedAtIn）。
 */
function orderFailureClauses(range?: Range): Prisma.VideoBriefWhereInput[] {
  const at = range ? failedAtIn(range) : {};
  return [
    { status: { in: FAILED_BRIEF_STATUSES }, ...(range ? briefFailedAtIn(range) : {}) },
    { finalVideo: { is: { status: "FAILED", ...at } } },
    { videoJobs: { some: { status: "FAILED", ...at }, every: { status: "FAILED" } } },
    {
      videoJobs: { some: { status: "FAILED", ...at }, none: { status: { in: [...ACTIVE_JOB_STATUSES] } } },
      NOT: [ORDER_READY, { finalVideo: { is: { status: "STITCHING" } } }],
    },
  ];
}

/**
 * 客户自己取消的单条（cancelUnifiedOrderForUser 打了 customer_cancelled 标记、且没有失败段）：
 * 取消不是失败——不进「需要处理」、不拉低成片率（与成品库 isCancelledOrderJobs 同口径）。
 */
const CUSTOMER_CANCELLED_ORDER: Prisma.VideoBriefWhereInput = {
  videoJobs: {
    some: { status: "CANCELLED", submissionErrorClass: CUSTOMER_CANCELLED_CLASS },
    none: { status: "FAILED" },
  },
};

/** 单条订单失败，时间按各自那一刻算。 */
export function orderFailureWhere(userId: string, range: Range): Prisma.VideoBriefWhereInput {
  return { ...ownedBriefWhere(userId), OR: orderFailureClauses(range), NOT: CUSTOMER_CANCELLED_ORDER };
}

/** 不看时间的单条失败判据（用来把失败排除在「成片 / 生成中 / 排队中」之外）。 */
const ORDER_FAILED_ANY: Prisma.VideoBriefWhereInput = { OR: orderFailureClauses(), NOT: CUSTOMER_CANCELLED_ORDER };

/** 批量成片。 */
function batchReadyWhere(userId: string): Prisma.VideoJobWhereInput {
  return { status: "SUCCEEDED", batchJob: { userId } };
}

/** 单条成片。 */
function orderReadyWhere(userId: string): Prisma.VideoBriefWhereInput {
  return { ...ownedBriefWhere(userId), NOT: ORDER_FAILED_ANY, AND: [ORDER_READY] };
}

const ORDER_GENERATING: Prisma.VideoBriefWhereInput = {
  NOT: [ORDER_FAILED_ANY, ORDER_READY],
  OR: [
    { videoJobs: { some: { status: "RUNNING", batchJobId: null } } },
    { finalVideo: { is: { status: "STITCHING" } } },
  ],
};

const ORDER_QUEUED: Prisma.VideoBriefWhereInput = {
  NOT: [ORDER_FAILED_ANY, ORDER_READY, { finalVideo: { is: { status: "STITCHING" } } }],
  videoJobs: { some: { status: "QUEUED", batchJobId: null }, none: { status: "RUNNING" } },
};

/** 单条「真在生成」：有分段在供应商侧跑，或分段都好了正在合成。 */
export function orderGeneratingWhere(userId: string): Prisma.VideoBriefWhereInput {
  return { ...ownedBriefWhere(userId), ...ORDER_GENERATING };
}

/** 单条「排队中」：有分段在排队、没有分段在跑、也没在合成。 */
export function orderQueuedWhere(userId: string): Prisma.VideoBriefWhereInput {
  return { ...ownedBriefWhere(userId), ...ORDER_QUEUED };
}

/**
 * 做好的片正在重做一段、或者正在换字幕 / 配乐 / 落款：成品库把它列在「正在做」里（wallPlaces），侧栏的数也要算上。
 * 与成品库同一套认法：重做 = 还没换上去的候选段在排队 / 在跑 / 停着 / 出完了等合成（redoInFlight）；
 * 换设置 = 旧成片还留着、新的一版在等合成或正在合成（restitchInFlight）。
 * 上面两种已经数过的不再数一遍。
 */
export function orderChangingWhere(userId: string): Prisma.VideoBriefWhereInput {
  return {
    ...ownedBriefWhere(userId),
    OR: [
      {
        videoJobs: {
          some: {
            replacesJobId: { not: null },
            finalVideoId: null,
            supersededAt: null,
            status: { in: [...CANCELLABLE_JOB_STATUSES, "SUCCEEDED"] },
          },
        },
      },
      { finalVideo: { is: { previousStitchedVideoUrl: { not: null }, status: { in: [...COMPOSING_STATUSES] } } } },
    ],
    NOT: [ORDER_GENERATING, ORDER_QUEUED],
  };
}

/** 「需要处理」从哪一刻算起：近 7 天，与「看过了」之后，取较晚的那个。 */
export function needsAttentionSince(now: Date, acknowledgedAt: Date | null | undefined): Date {
  const windowStart = new Date(now.getTime() - NEEDS_ATTENTION_WINDOW_DAYS * DAY_MS);
  return acknowledgedAt && acknowledgedAt > windowStart ? acknowledgedAt : windowStart;
}

function pulsePlan(plan: string): PulsePlan {
  if (plan === "trial") return "trial";
  if (plan === "studio" || plan === "pro") return "studio";
  return "starter";
}

/**
 * 本月视频额度：读 UserUsagePeriod（UTC 自然月），上限按生效档（试用 3 条，不是 PlanEntitlement 的 30）。
 * filmingUsedUp：能拍的总量先用完了（重拍也算在里面）。这时条数还有剩，却一条也开不了拍。
 * canMake：所以给人看的「还剩几条」取两边小的那个，侧栏和账号页都写它。
 */
export async function loadVideoQuota(userId: string): Promise<ExchangePulse["quota"] & { filmingUsedUp: boolean }> {
  const { plan, meters } = await getUsageSummary(userId);
  const videos = meters.find((item) => item.resource === "VIDEO_DISPATCH");
  const filming = meters.find((item) => item.resource === "SEEDANCE_SEGMENT");
  const videosLeft = Math.max(0, videos?.remaining ?? 0);
  return {
    used: videos?.used ?? 0,
    limit: videos?.limit ?? 0,
    plan: pulsePlan(plan),
    canMake: filming ? Math.max(0, Math.min(videosLeft, filming.remaining)) : videosLeft,
    filmingUsedUp: filming !== undefined && filming.remaining < 1,
  };
}

/**
 * 重拍不算新的一条，却和新片占同一份总量。剩下的已经不比还没用的条数多，再重拍一条就少一条新片：
 * 这时给出还能做几条（新做、重做合在一起）；还宽裕就是 null，不用说。
 */
export async function loadTightFilmingAllowance(userId: string): Promise<number | null> {
  const { meters } = await getUsageSummary(userId);
  const left = (resource: UsageMeterSnapshot["resource"]) => meters.find((item) => item.resource === resource)?.remaining ?? 0;
  const filming = left("SEEDANCE_SEGMENT");
  return filming <= left("VIDEO_DISPATCH") ? filming : null;
}

/** 「需要处理」条数（与导轨徽标、成品库「需要处理」区同一个 where）。 */
export async function countNeedsAttention(userId: string, since: Date): Promise<number> {
  return db.videoBrief.count({ where: orderFailureWhere(userId, { gte: since }) });
}

export type ProductionCounts = Pick<ExchangePulse, "generating" | "queued">;

/**
 * 生产线现在的样子：生成中 / 排队中。页面读数与壳层同源。批量生产 2026-11-17 下线，这里只数单条。
 * 正在重做、正在换设置的成片算进「生成中」：成品库的「正在做」里有它，侧栏的数不能比那一栏少。
 */
export async function loadProductionCounts(userId: string): Promise<ProductionCounts> {
  const [generating, queued, changing] = await Promise.all([
    db.videoBrief.count({ where: orderGeneratingWhere(userId) }),
    db.videoBrief.count({ where: orderQueuedWhere(userId) }),
    db.videoBrief.count({ where: orderChangingWhere(userId) }),
  ]);
  return { generating: generating + changing, queued };
}

/**
 * 脉搏：壳层市场状态、导轨徽标、月度额度。全部是 DB count / groupBy，
 * 30 秒拉一次也不扫成品库。
 */
export async function loadPulse(
  userId: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<ExchangePulse> {
  const workspace = await db.workspace.findUnique({
    where: { ownerId: userId },
    select: { id: true, failuresAckedAt: true },
  });
  const since = needsAttentionSince(now, workspace?.failuresAckedAt);
  const [production, needsAttention, newLeads, quota, latestReady, latestFailed] = await Promise.all([
    loadProductionCounts(userId),
    countNeedsAttention(userId, since),
    workspace ? countNewLeads(workspace.id) : Promise.resolve(0),
    loadVideoQuota(userId),
    /// 只是给「做好了 / 没做成」提示用的点缀：读不到就当没有，不能拖垮整份脉搏
    loadLatestReady(userId, now).catch(() => null),
    loadLatestFailed(userId, since).catch(() => null),
  ]);
  return { account: userId, ...production, needsAttention, newLeads, quota, latestReady, latestFailed, at: now.toISOString() };
}

/// 隔了个周末才回来的商家也要能听到「做好了」，与「需要处理」同一个窗口
const LATEST_READY_WINDOW_MS = NEEDS_ATTENTION_WINDOW_DAYS * DAY_MS;

/**
 * 最近做好的一条单条成片（近 7 天）。壳层拿它判断「有新成片做好了」并提示商家。
 * 按主人找要经过订单、轮次几张表，没有现成的索引可用：四千单时 30 毫秒上下，到了几万单再改成先取他最近的订单、再看成片。
 */
async function loadLatestReady(userId: string, now: Date): Promise<ExchangePulse["latestReady"]> {
  const brief = await db.videoBrief.findFirst({
    where: {
      ...ownedBriefWhere(userId),
      /// 成片是 READY 却带着报错，只有一种来历：改字幕 / 重做没成，退回了旧的那一版（rollbackRestitch，它把 finishedAt 写成了此刻）。
      /// 那不是「做好了」：片子还是原来那条，不能再报一次喜
      finalVideo: { status: "READY", ffmpegError: null, finishedAt: { gte: new Date(now.getTime() - LATEST_READY_WINDOW_MS) } },
    },
    orderBy: { finalVideo: { finishedAt: "desc" } },
    select: {
      finalVideo: { select: { finishedAt: true } },
      storyboardRun: { select: { inputAssetIds: true } },
      contentAngle: { select: { round: { select: { deliveryOrder: { select: { id: true, title: true } } } } } },
    },
  });
  const order = brief?.contentAngle?.round?.deliveryOrder;
  const finishedAt = brief?.finalVideo?.finishedAt;
  if (!order || !finishedAt) return null;
  /// 和成品库的卡片同一个名字：存好的商品用商品名，没存过才用描述
  const product = await savedProductNameForPhoto(userId, brief.storyboardRun?.inputAssetIds?.[0]).catch(() => null);
  return { id: order.id, title: product ?? order.title, at: finishedAt.toISOString() };
}

/**
 * 最近没做成的一条：与「需要处理」徽标同一个 where。失败那一刻散在分段和成片两张表上，库里排不了序，
 * 取最近动过的几条在这里比；没有时间戳的旧数据不拿来提示（updatedAt 会被退额度这类写入刷新，会说第二遍）。
 */
async function loadLatestFailed(userId: string, since: Date): Promise<ExchangePulse["latestFailed"]> {
  const briefs = await db.videoBrief.findMany({
    where: orderFailureWhere(userId, { gte: since }),
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: {
      finalVideo: { select: { status: true, finishedAt: true } },
      videoJobs: { where: { status: "FAILED" }, select: { status: true, finishedAt: true } },
      contentAngle: { select: { round: { select: { deliveryOrder: { select: { id: true, title: true } } } } } },
    },
  });
  const news = briefs.flatMap((brief) => {
    const at = filmFailedAt(brief);
    return at ? [{ ...brief.contentAngle.round.deliveryOrder, at: at.toISOString() }] : [];
  });
  return news.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

/** 「看过了」：把这一刻之前的失败从徽标与「需要处理」里清掉（记录本身不动）。 */
export async function acknowledgeFailures(userId: string): Promise<Date> {
  const now = new Date();
  await db.workspace.update({ where: { ownerId: userId }, data: { failuresAckedAt: now } });
  return now;
}

/* ── 成片 ───────────────────────────────────────────────────────── */

async function countReady(userId: string): Promise<number> {
  const [batch, orders] = await Promise.all([
    db.videoJob.count({ where: batchReadyWhere(userId) }),
    db.videoBrief.count({ where: orderReadyWhere(userId) }),
  ]);
  return batch + orders;
}

/** 成品（成品库 03 格）：全部已成片视频 + 已出图的单图 / 轮播 + 纯文案帖；短视频帖是「待生产」不算。 */
export async function countFinished(userId: string): Promise<number> {
  const [videos, posts] = await Promise.all([
    countReady(userId),
    db.contentPost.count({
      where: {
        plan: { userId },
        status: { not: "DISCARDED" },
        OR: [{ format: "TEXT" }, { format: { in: ["SINGLE_IMAGE", "CAROUSEL"] }, renderedImageUrls: { isEmpty: false } }],
      },
    }),
  ]);
  return videos + posts;
}
