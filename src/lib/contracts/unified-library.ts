import { z } from "zod";
import { FILM_FAILURE_CAUSES, FILM_RETRY_BLOCKS } from "@/lib/library/film-failure";

/**
 * 成品库行状态。paused / cancelled 是 1025 · B1.4 新增：
 * 之前 PAUSED 被归成「生成中」（成品库挂着光束写「生成中 0%」，批量页同一批次写「已暂停」），
 * CANCELLED 被归成「失败」（取消不是失败）。词与记号统一从 state-vocab 取。
 */
export const unifiedLibraryStatusSchema = z.enum([
  "planning",
  "generating",
  "assembling",
  "ready",
  "failed",
  "paused",
  "cancelled",
]);

export type UnifiedLibraryStatus = z.infer<typeof unifiedLibraryStatusSchema>;

/**
 * P05-C 成片里的一段（单条订单行才有）。redo 是这一段最近一次重做的状态：
 * none = 没在重做；running = 在生成；adopting = 新段已出、等换上成片；
 * failed = 这次重做没成（额度已退回，可再试或换说明重做）；cancelled = 已取消。
 */
export const unifiedLibrarySegmentSchema = z.object({
  segmentIndex: z.number().int().nonnegative(),
  durationSec: z.number().int().positive().nullable(),
  redo: z.enum(["none", "running", "adopting", "failed", "cancelled"]),
  /// 最近一次重做的候选行 id（失败时「再试这次重做」用）；没重做过为 null。
  redoJobId: z.string().min(1).nullable(),
  /// 最近一次重做为什么没成；没失败就是 null（句子由界面按语言说）
  redoCause: z.enum(FILM_FAILURE_CAUSES).nullable(),
  canRedo: z.boolean(),
});

export type UnifiedLibrarySegment = z.infer<typeof unifiedLibrarySegmentSchema>;

/**
 * Server Component DTO contract. Dates intentionally remain Date instances;
 * this service is consumed directly by SSR pages rather than serialized over
 * an HTTP boundary.
 */
export const unifiedLibraryRowSchema = z.object({
  id: z.string().min(1),
  briefId: z.string().min(1).nullable(),
  /// 行来源：order = 单条创作（DeliveryOrder），batch = 批量生产（VideoJob），
  /// post = 图文帖与轮播（ContentPost，PRD §4.3 要求素材库收纳它们）。
  source: z.enum(["order", "batch", "post"]).default("order"),
  /// batch 行的 VideoJob id（品牌封装用）；order 行为 null。
  videoJobId: z.string().min(1).nullable().default(null),
  /// batch 行所属批次 id（详情跳转用）；order 行为 null。
  batchId: z.string().min(1).nullable().default(null),
  /// post 行所属内容计划 id（跳回本周内容用）；其他来源为 null。
  planId: z.string().min(1).nullable().default(null),
  /// post 行的形态：短视频帖（VIDEO）是「待生产」，不是成片，也不走出图。
  postFormat: z.enum(["TEXT", "SINGLE_IMAGE", "CAROUSEL", "VIDEO"]).nullable().default(null),
  /// 图文帖的全部配图（轮播是多张）；视频行为空数组。
  imageUrls: z.array(z.string().url()).default([]),
  /// 品牌封装成片（logo + 尾卡）。null = 未封装。
  brandedVideoUrl: z.string().url().nullable().default(null),
  /// 成片里混了需要署名的授权配乐（CC BY）时的署名行，随交付给客户；没有就是 null。
  bgmAttribution: z.string().min(1).nullable().default(null),
  /// true = 他人（样片账号）的只读客户样片，非访问者本人成片。
  isShowcase: z.boolean().default(false),
  title: z.string().min(1),
  /// 这条片拍的是哪件存好的商品（按订单的第一张商品图认）；没存过就是 null，标题和归栏退回描述的第一句。
  product: z.object({ id: z.string().min(1), name: z.string().min(1) }).nullable().default(null),
  /// 这条片开头说的那句话（成品库里同一件商品的几条片靠它区分）；没有口播就是 null。
  hook: z.string().min(1).nullable().default(null),
  updatedAt: z.date(),
  status: unifiedLibraryStatusSchema,
  label: z.string().min(1),
  progress: z.number().min(0).max(100),
  videoUrl: z.string().url().nullable(),
  thumbnailUrl: z.string().url().nullable(),
  durationSec: z.number().int().positive().nullable(),
  aspectRatio: z.string().min(1).nullable(),
  failedSceneCount: z.number().int().nonnegative(),
  canRetry: z.boolean(),
  /// 照原脚本再试一次为什么不行（服务端会拒绝、或什么都不会发生）；能试、没失败都是 null。
  retryBlocked: z.enum(FILM_RETRY_BLOCKS).nullable().default(null),
  /// 没成的片断在哪儿；别的状态都是 null。
  failureCause: z.enum(FILM_FAILURE_CAUSES).nullable().default(null),
  /// P05-B 只重拼：成片 READY、带后期快照且不是直接复用单段原片的，才能换字幕样式 / 配乐。
  canRestitch: z.boolean().default(false),
  /// P05-C 成片的各段与重做入口；非单条订单行为空数组。
  segments: z.array(unifiedLibrarySegmentSchema).default([]),
  /// P05-C 有一段正在重做（生成中或等换上成片）：这时不能再重做别的段，也不能只重拼。
  redoInFlight: z.boolean().default(false),
  /// 只重拼在途（2026-11-10）：按新的字幕 / 配乐 / 片尾落款重新合成中。这时详情页仍放着旧成片，
  /// 必须说清「正在重新合成」并自动刷新——之前页面一动不动，商家以为没生效。
  restitchInFlight: z.boolean().default(false),
  /// 最近一天里换设置 / 重拍没合成成功，已经退回原来那一版（自己取消的不算）。不说的话，页面只是「正在合成」那句不见了。
  changeFailed: z.boolean().default(false),
  /// 还在生成、且在飞段已经等了很久（≥ RUNNING_LONG_THRESHOLD_MS）时的已等待分钟数；否则 null。
  /// 详情页据此如实告诉商家「比平时久，可以取消重提」，不再只转进度条（2026-11-09）。
  waitingMinutes: z.number().int().min(0).nullable().default(null),
  /// 还在生成时，在飞段已经等了几分钟（不设门槛，从 0 起）；不在生成 → null。
  /// 等待页从第一分钟起就写「已等 N 分钟 · 一般多久」，不让商家对着一根进度条猜（2026-11-10）。
  elapsedMinutes: z.number().int().min(0).nullable().default(null),
});

export type UnifiedLibraryRow = z.infer<typeof unifiedLibraryRowSchema>;
