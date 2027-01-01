import { z } from "zod";
import { markCapability } from "@/lib/services/capability-status-service";
import {
  ProviderSubmissionError,
  shouldAutomaticallyRetrySubmission,
} from "@/lib/video-generation/providers/submission-error";
import {
  parseShuyuCatalog,
  selectAuditedImagePlan,
  ShuyuPlanUnavailableError,
  type AuditedShuyuImagePlan,
  type ShuyuAspectRatio,
} from "./shuyu-catalog";
import {
  SHUYU_VIDEO_PLAN_RESOLUTION_RANK,
  shuyuDefaultVideoLane,
  shuyuVideoPlanFamily,
  shuyuVideoPlanPointBounds,
  shuyuVideoPlanResolution,
  shuyuVideoPlanTier,
  type ShuyuVideoLane,
  type ShuyuVideoPlanFamily,
  type ShuyuVideoPlanResolution,
  type ShuyuVideoPlanTier,
} from "./shuyu-video-plan-tiers";

/// 分档的纯定义住在 shuyu-video-plan-tiers.ts(契约与 'use client' 选择器也要用,
/// 不能反向依赖本文件);这里 re-export,调用方照旧从 @/lib/providers/shuyu 导入。
export {
  SHUYU_DEFAULT_VIDEO_LANE_ENV,
  SHUYU_PREFERRED_VIDEO_LANE,
  shuyuDefaultVideoLane,
  shuyuVideoLaneLabel,
  type ShuyuVideoLane,
  SHUYU_VIDEO_PLAN_LIST_MAX,
  SHUYU_VIDEO_PLAN_RESOLUTION_RANK,
  shuyuVideoPlanFamily,
  shuyuVideoPlanPointBounds,
  shuyuVideoPlanResolution,
  shuyuVideoPlanSalePointsWithinBounds,
  shuyuVideoPlanTier,
  type ShuyuVideoPlanBillingUnit,
  type ShuyuVideoPlanFamily,
  type ShuyuVideoPlanResolution,
  type ShuyuVideoPlanTier,
} from "./shuyu-video-plan-tiers";

export const SHUYU_API_BASE_URL =
  "https://shuyu-tiktok-tool.pages.dev/api/v1" as const;
/// ⚠️ LEGACY(2026-08-03 起):plan_id 与单价由 /prices 动态解析(见下方
/// auditShuyuVideoPlan 族),这些常量只作为历史批次对账参照与极端兜底,
/// **不再是**提交或审计的依据。0803 真机:video-plan-02 已从价目表下架。
export const SHUYU_VIDEO_PLAN_ID = "video-plan-02" as const;
export const SHUYU_VIDEO_MODEL = "studio-video" as const;
export const SHUYU_VIDEO_RESOLUTION = "720P" as const;
export const SHUYU_VIDEO_BILLING_UNIT = "generation" as const;
export const SHUYU_VIDEO_POINTS_PER_GENERATION = 900 as const;
/** GPT Image 2 · 推荐 — plan resolution rotates; prefer 01 then failover in pipeline. */
export const SHUYU_IMAGE_PLAN_ID = "image-plan-01" as const;
export const SHUYU_IMAGE_MODEL = "studio-image" as const;
export const SHUYU_IMAGE_RESOLUTION = "1K" as const;
export const SHUYU_IMAGE_POINTS_PER_GENERATION = 24 as const;
/** Fallback lane if the recommended plan is temporarily unavailable. */
export const SHUYU_IMAGE_FALLBACK_PLAN_ID = "image-plan-07" as const;
/**
 * Fast VIP recommended lane (88 pts/sec). Prefer for speed; for flat 15s cost
 * the audited `video-plan-02` (900/generation) is cheaper.
 */
export const SHUYU_VIDEO_FAST_PLAN_ID = "video-plan-03" as const;
export const SHUYU_VIDEO_FAST_POINTS_PER_SECOND = 88 as const;

const DEFAULT_TIMEOUT_MS = 8_000;
/**
 * Video-generation submission (POST /videos/generations) legitimately takes
 * longer to acknowledge than a status poll: the provider validates up to 9
 * image URLs and enqueues the task before responding. 0721 real-run取证:
 * 8s 默认值下约 1/4 的 image2video 提交在确认前被 abort，落入
 * acknowledgement_unknown 后 fail-closed，无法安全重试。给提交路径专用上限；状态轮询仍走 8s 默认。
 * 2026-11-30 真机：第一条机器开拍（30 秒、9:16、1 张参考图的 image2video）恰好在 45 秒被 abort，
 * 落成 SUBMISSION_ACK_UNKNOWN——45 秒不够，提到 90 秒。调用方的函数时限要比它长：
 * 机器开拍驱动器按 SHUYU_VIDEO_SUBMIT_TIMEOUT_MS + 余量判断还够不够开始派发，
 * 创作台派发路由（/api/video-generation/dispatch）显式 maxDuration = 300。
 */
const VIDEO_SUBMIT_TIMEOUT_MS = 90_000;
/** 视频提交的确认上限（驱动器 / 对账按它留时间余量） */
export const SHUYU_VIDEO_SUBMIT_TIMEOUT_MS = VIDEO_SUBMIT_TIMEOUT_MS;
const MAX_RESPONSE_BYTES = 512_000;
const boundedIdentifier = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/);
const taskIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), "HTTPS URL required");

const SHUYU_PRICE_ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "9:16", "16:9"] as const;
const SHUYU_PRICE_VIDEO_MODES = ["text2video", "image2video", "frames2video"] as const;

function knownValues<const T extends readonly [string, ...string[]]>(values: T) {
  const known = new Set<string>(values);
  return z
    .array(z.string().max(64))
    .max(32)
    .transform((list) => [
      ...new Set(list.filter((value): value is T[number] => known.has(value))),
    ]);
}

export const shuyuPriceSchema = z
  .object({
    plan_id: boundedIdentifier,
    kind: z.enum(["image", "video"]),
    model: boundedIdentifier,
    unit: z.enum(["generation", "second"]),
    resolution: boundedIdentifier,
    sale_points: z.number().int().nonnegative().max(10_000_000),
    display_name: z.string().trim().min(1).max(500),
    capabilities: z
      .object({
        /// 认识的取值才留下；供应商新增的画幅 / mode（1027：21:9、first-frame-to-video）
        /// 只是被忽略，不让整档出局——审计再按「必须包含哪些」判。
        aspect_ratios: knownValues(SHUYU_PRICE_ASPECT_RATIOS),
        /// 套餐自报上限（1027：Seedance 2.5 = 30）；实际提交另由 SHUYU_MAX_REFERENCE_IMAGES 截断。
        input_images_max: z.number().int().min(0).max(100),
        modes: knownValues(SHUYU_PRICE_VIDEO_MODES).optional(),
        durations: z.array(z.number().int().min(1).max(60)).max(60).optional(),
        quality: boundedIdentifier.optional(),
      })
      .strip(),
    status: z.literal("available"),
  })
  .strip();

/// 逐条校验：结构坏掉的档只丢掉那一条，不让整张价目表失效（1027：目录涨到 110 档、
/// 全部带 21:9，旧的 max(100) + 严格枚举让视频与图像线路整体停机）。
/// 「这档是不是我们审计过的模型」由 auditShuyuVideoPlan / parseShuyuCatalog 按家族判，不靠 schema。
export const shuyuPricesResponseSchema = z
  .object({
    object: z.literal("list"),
    data: z
      .array(z.unknown())
      .max(500)
      .transform((entries) =>
        entries.flatMap((entry) => {
          const plan = shuyuPriceSchema.safeParse(entry);
          return plan.success ? [plan.data] : [];
        }),
      ),
  })
  .strip();

export const shuyuBalanceResponseSchema = z
  .object({
    object: z.literal("balance"),
    available_points: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    unit: z.literal("points"),
  })
  .strip();

export const shuyuHealthResponseSchema = z
  .object({
    object: z.literal("service_health"),
    status: z.literal("operational"),
    capabilities: z
      .object({
        image: z.literal("available"),
        video: z.literal("available"),
      })
      .strip(),
    checked_at: z.string().datetime({ offset: true }).nullable(),
  })
  .strip();

const shuyuErrorDetailSchema = z
  .object({
    type: boundedIdentifier,
    message: z.string().trim().min(1).max(500),
    request_id: z.string().trim().min(1).max(200).optional(),
    available_points: z.number().int().nonnegative().optional(),
    required_points: z.number().int().nonnegative().optional(),
  })
  .strip();

/**
 * Shuyu 的错误网关存在两种等价形状：
 * `{ error: { type, message } }` 与 `{ type, message }`。统一归一为前者，
 * 避免退款确认等计费语义因为网关层差异而丢失。
 */
const shuyuErrorSchema = z.preprocess(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !("error" in value) &&
    "type" in value &&
    "message" in value
      ? { error: value }
      : value,
  z.object({ error: shuyuErrorDetailSchema }).strip(),
);

export const shuyuCreateTaskResponseSchema = z
  .object({
    task_id: taskIdSchema.optional(),
    id: taskIdSchema.optional(),
  })
  .strip()
  .superRefine((value, context) => {
    if (!value.task_id && !value.id) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A Shuyu task identifier is required",
      });
    }
    if (value.task_id && value.id && value.task_id !== value.id) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Shuyu task identifiers must agree",
      });
    }
  });

export const SHUYU_TASK_STATUSES = [
  "queued",
  "processing",
  "completed",
  "failed",
  "refund_pending",
  "refund_error",
  "refunded",
] as const;

/**
 * Only documented task fields cross the adapter boundary. `id` is accepted as
 * a compatibility fallback because the create-success payload is not shown in
 * the public docs; `{task_id}` remains the primary documented identifier.
 */
export const shuyuTaskResponseSchema = z
  .object({
    task_id: taskIdSchema.optional(),
    id: taskIdSchema.optional(),
    status: z.enum(SHUYU_TASK_STATUSES),
    outputs: z
      .array(z.object({ url: httpsUrlSchema }).strip())
      .max(20)
      .optional(),
  })
  .strip();

export interface ShuyuFetchOptions {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  timeoutMs?: number;
}

export interface ShuyuCreateVideoInput extends ShuyuFetchOptions {
  providerRequestKey: string;
  prompt: string;
  duration: number;
  aspectRatio: string;
  inputImages: string[];
  /**
   * 调用方的原生音频意图；**Shuyu 代理不接受显式开关**，不会进请求体。
   *
   * 0728 真机实测：带上该字段会被整条拒绝
   *   `提交被拒绝: Unknown request field: generate_audio.`
   * 但历史原始 Shuyu 成片在未发送该字段时确实自带音轨，并会按 prompt
   * 里的 Dialogue / Audio 指令生成口播。因此这里只省略代理不支持的字段，
   * 音频意图继续由提示词传给上游，不能改走另一家 TTS。
   */
  generateAudio?: boolean;
  model?: string;
  /** Defaults to audited `SHUYU_VIDEO_PLAN_ID`. Acceptance may pass Fast VIP. */
  planId?: string;
}

export interface ShuyuCreateImageInput extends ShuyuFetchOptions {
  providerRequestKey: string;
  prompt: string;
  aspectRatio?: "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "4:5" | "2:3" | "3:2";
  resolution?: "1K" | "2K" | "4K";
  inputImages?: string[];
  planId?: string;
  model?: string;
}

export class ShuyuApiError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_configured"
      | "authentication_rejected"
      | "insufficient_balance"
      | "rate_limited"
      | "not_found"
      | "timeout"
      | "upstream_unavailable"
      | "invalid_response",
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "ShuyuApiError";
  }
}

export function shuyuApiKey(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): string | null {
  // SHUYU_API_KEY is canonical for new deployments. The lowercase variable is
  // retained because it is already configured in Vercel and local environments.
  return env.SHUYU_API_KEY?.trim() || env.shuyu_api_key?.trim() || null;
}

/**
 * 语义化视频套餐审计(2026-08-03 起取代「钉死 plan_id + 单价」)。
 *
 * 背景:合作方套餐 ID 与定价会整体轮换——0803 真机:`video-plan-02`
 * (900 分/条)从 /prices 下架,出现 700 分/条限时档与 88/104 分/秒新档,
 * 钉死 ID 的审计把一次正常调价误判成了整条线路停机。
 *
 * 新审计只锁**语义边界**:studio-video 且 display_name 属 Seedance 2.0 家族、720P/480P/1080P、9:16 等全画幅、
 * image2video+text2video、支持 15s、参考图 ≥SHUYU_MIN_REFERENCE_IMAGES、单价落在健全区间。
 * 实际扣分仍以 /prices 实时价为准并写入任务计价快照——不存在
 * 「按旧价预估、按新价扣分」的静默漂移,价格越界会直接审计不过。
 *
 * 2026-10-26(P03-A1)起套餐分两档:
 * - draft(720P/480P):默认档与客户可选档;默认永远是最便宜的 720P。
 * - final(1080P):审计放行、员工/实验标记可选;对客户不可见、不可选
 *   (1080P 客户定价未定)。排序在 draft 之后,冷却跳档不跨档。可用性判断
 *   (runtime / discovery / 探针)只看 draft 档:价目表只剩 1080P = 默认线路停机。
 *
 * 2026-10-27 起默认线路 = Seedance 2.5 · 1080P(shuyuDefaultVideoLane):排序与默认解析
 * 先取线路内的档,它不过 final 闸门;线路缺席回落上面的 draft 默认。其余 1080P 仍按 final 闸门管。
 */
export interface AuditedShuyuVideoPlan {
  planId: string;
  model: typeof SHUYU_VIDEO_MODEL;
  displayName: string;
  family: ShuyuVideoPlanFamily;
  /** 价目表声明的最长单段时长(2.0 = 15,2.5 = 30)。 */
  maxDurationSec: number;
  resolution: ShuyuVideoPlanResolution;
  /** 1080P = final,720P/480P = draft;由 resolution 唯一决定。 */
  tier: ShuyuVideoPlanTier;
  billingUnit: "generation" | "second";
  /** /prices 实时销售价(按 billingUnit 计)。 */
  unitSalePoints: number;
  inputImagesMax: number;
}

/**
 * 参考图张数的单一事实来源——审计、适配器、能力探测三处共用（此前三处各写各的：
 * 审计放行 ≥4、适配器上限 9、探测却要求 ≥9，4 图套餐时实拍图被挤掉或提交被拒）。
 *
 * - SHUYU_MIN_REFERENCE_IMAGES：审计放行的套餐至少要收这么多张，探测按同一个数报漂移。
 *   我方模板每条实拍产品图上限也是它（有测试守着），所以任何审计通过的套餐都收得下
 *   全部实拍图；故事板帧排在实拍之后，只占套餐剩余的名额。
 * - SHUYU_MAX_REFERENCE_IMAGES：合作方文档上限，适配器预检的硬顶。
 * - 实际提交按「选中套餐的 input_images_max」与硬顶取小截断（shuyuReferenceImageLimit），
 *   调用方负责按优先级排序（实拍在前）。
 */
export const SHUYU_MIN_REFERENCE_IMAGES = 4;
/** 适配器单段时长硬顶(1027 /prices:Seedance 2.5 durations 4–30);实际上限取套餐的 maxDurationSec。 */
export const SHUYU_MAX_VIDEO_DURATION_SEC = 30;
export const SHUYU_MAX_REFERENCE_IMAGES = 9;
/** 图像档参考图硬顶（E1 实测全部图像档 input_images_max = 6）；套餐级上限以 AuditedShuyuImagePlan.inputImagesMax 为准。 */
export const SHUYU_IMAGE_MAX_REFERENCE_IMAGES = 6;

export function shuyuReferenceImageLimit(
  plan: Pick<AuditedShuyuVideoPlan, "inputImagesMax">,
): number {
  return Math.max(
    0,
    Math.min(SHUYU_MAX_REFERENCE_IMAGES, Math.floor(plan.inputImagesMax)),
  );
}

export function auditShuyuVideoPlan(
  plan: z.infer<typeof shuyuPriceSchema>,
): AuditedShuyuVideoPlan | null {
  if (plan.kind !== "video") return null;
  if (plan.model !== SHUYU_VIDEO_MODEL) return null;
  const family = shuyuVideoPlanFamily(plan.display_name);
  if (family === null) return null;
  if (plan.status !== "available") return null;
  if (plan.unit !== "generation" && plan.unit !== "second") return null;
  const resolution = shuyuVideoPlanResolution(plan.resolution);
  if (!resolution) return null;
  if (
    plan.capabilities.quality !== undefined &&
    plan.capabilities.quality !== resolution
  ) {
    return null;
  }
  const bounds = shuyuVideoPlanPointBounds(resolution, plan.unit);
  if (plan.sale_points < bounds.min || plan.sale_points > bounds.max) {
    return null;
  }
  /// 套餐至少要收得下我方全部实拍产品图;不再要求满 9(0728 漂移期曾降到 4)。
  /// 超出套餐上限的故事板帧由适配器按套餐截断,不在审计里一刀切。
  if (plan.capabilities.input_images_max < SHUYU_MIN_REFERENCE_IMAGES) return null;
  const ratios = plan.capabilities.aspect_ratios;
  if (
    !ratios.includes("9:16") ||
    !ratios.includes("16:9") ||
    !ratios.includes("1:1")
  ) {
    return null;
  }
  if (!(plan.capabilities.modes?.includes("image2video") ?? false)) return null;
  if (!(plan.capabilities.modes?.includes("text2video") ?? false)) return null;
  // Live /prices may omit frames2video; image2video is the SunnyShutter path.
  if (!(plan.capabilities.durations?.includes(15) ?? false)) return null;
  return {
    planId: plan.plan_id,
    model: SHUYU_VIDEO_MODEL,
    displayName: plan.display_name,
    family,
    maxDurationSec: Math.min(SHUYU_MAX_VIDEO_DURATION_SEC, Math.max(...plan.capabilities.durations!)),
    resolution,
    tier: shuyuVideoPlanTier(resolution),
    billingUnit: plan.unit,
    unitSalePoints: plan.sale_points,
    inputImagesMax: plan.capabilities.input_images_max,
  };
}

export function isAuditedShuyuVideoPlan(
  plan: z.infer<typeof shuyuPriceSchema>,
): boolean {
  return auditShuyuVideoPlan(plan) !== null;
}

/** 审计通过且在默认档(draft)内——可用性探针的判据,final 档不算「线路可用」。 */
export function isAuditedShuyuDraftVideoPlan(
  plan: z.infer<typeof shuyuPriceSchema>,
): boolean {
  return auditShuyuVideoPlan(plan)?.tier === "draft";
}

/** 一条成片在该套餐下的实际积分成本(按条计费返回单价,按秒计费乘时长)。 */
export function shuyuVideoPlanPointsForDuration(
  plan: AuditedShuyuVideoPlan,
  durationSec: number,
): number {
  if (plan.billingUnit === "generation") return plan.unitSalePoints;
  return plan.unitSalePoints * Math.max(1, Math.ceil(durationSec));
}

/**
 * 审计通过的套餐排序:分辨率按 RANK(720P → 480P → 1080P),同分辨率按 15s
 * 有效成本升序,并列时按条计费优先(总价确定、无时长歧义),最后按 plan_id 稳定排序。
 * 列表第一个即默认套餐——始终是最便宜的 720P(draft 档);final 档(1080P)
 * 永远排在全部 draft 档之后,所以六处 `resolveShuyuVideoPlan()` 默认成本不变。
 */
const RESOLUTION_RANK = SHUYU_VIDEO_PLAN_RESOLUTION_RANK;

export function isShuyuVideoPlanInLane(
  plan: Pick<AuditedShuyuVideoPlan, "family" | "resolution">,
  lane: ShuyuVideoLane | null,
): boolean {
  return lane !== null && plan.family === lane.family && plan.resolution === lane.resolution;
}

/** 默认线路(见 shuyuDefaultVideoLane)的档排在最前,其余保持上面的排序。 */
export function listAuditedShuyuVideoPlans(
  plans: ReadonlyArray<z.infer<typeof shuyuPriceSchema>>,
  lane: ShuyuVideoLane | null = shuyuDefaultVideoLane(),
): AuditedShuyuVideoPlan[] {
  return plans
    .map(auditShuyuVideoPlan)
    .filter((plan): plan is AuditedShuyuVideoPlan => plan !== null)
    .sort((left, right) => {
      const leftInLane = isShuyuVideoPlanInLane(left, lane);
      if (leftInLane !== isShuyuVideoPlanInLane(right, lane)) return leftInLane ? -1 : 1;
      if (left.resolution !== right.resolution) {
        return RESOLUTION_RANK[left.resolution] - RESOLUTION_RANK[right.resolution];
      }
      const leftCost = shuyuVideoPlanPointsForDuration(left, 15);
      const rightCost = shuyuVideoPlanPointsForDuration(right, 15);
      if (leftCost !== rightCost) return leftCost - rightCost;
      if (left.billingUnit !== right.billingUnit) {
        return left.billingUnit === "generation" ? -1 : 1;
      }
      return left.planId.localeCompare(right.planId);
    });
}

/**
 * 默认档套餐 = 已排序清单里第一个 draft(最便宜的 720P)。价目表只剩 final(1080P)
 * 时返回 undefined——runtime / discovery / 探针 / routes API 的可用性与默认档都看它,
 * 这样「只剩 1080P」与 0803/0804 的整体轮换一样是 price_contract_mismatch(fail-closed),
 * 而不是报可用却在默认解析时抛「draft tier 无套餐」、批量在没有成本快照下建出来。
 */
export function defaultAuditedShuyuVideoPlan(
  ranked: ReadonlyArray<AuditedShuyuVideoPlan>,
  lane: ShuyuVideoLane | null = shuyuDefaultVideoLane(),
): AuditedShuyuVideoPlan | undefined {
  return (
    ranked.find((plan) => isShuyuVideoPlanInLane(plan, lane)) ??
    ranked.find((plan) => plan.tier === "draft")
  );
}

/** Locate the default (draft-tier) audited video plan among a multi-plan price list. */
export function findAuditedShuyuVideoPlan(
  plans: ReadonlyArray<z.infer<typeof shuyuPriceSchema>>,
  lane: ShuyuVideoLane | null = shuyuDefaultVideoLane(),
): z.infer<typeof shuyuPriceSchema> | undefined {
  const fallback = defaultAuditedShuyuVideoPlan(listAuditedShuyuVideoPlans(plans, lane), lane);
  if (!fallback) return undefined;
  return plans.find((plan) => plan.plan_id === fallback.planId);
}

const VIDEO_PLAN_CACHE_TTL_MS = 60_000;
let videoPlanCache: { at: number; plans: AuditedShuyuVideoPlan[] } | null = null;
let videoPlanInflight: Promise<AuditedShuyuVideoPlan[]> | null = null;

/**
 * 实时(60s 缓存)读取审计通过的视频套餐清单,默认套餐在首位。
 * single-flight:批量一波 6 个任务并发提交时只发一次 /prices,
 * 否则冷缓存瞬时打出 6+ 个请求会被上游抖动/限流放大成终态失败
 * (0804 真机:两条任务因并发风暴报 route not ready)。
 */
export async function resolveShuyuVideoPlans(
  options: ShuyuFetchOptions = {},
): Promise<AuditedShuyuVideoPlan[]> {
  const now = Date.now();
  if (videoPlanCache && now - videoPlanCache.at <= VIDEO_PLAN_CACHE_TTL_MS) {
    return videoPlanCache.plans;
  }
  if (!videoPlanInflight) {
    videoPlanInflight = (async () => {
      try {
        const prices = await getShuyuPrices(options);
        const plans = listAuditedShuyuVideoPlans(
          prices.data.filter((plan) => plan.kind === "video"),
          shuyuDefaultVideoLane(options.env ?? process.env),
        );
        videoPlanCache = { at: Date.now(), plans };
        return plans;
      } finally {
        videoPlanInflight = null;
      }
    })();
  }
  return videoPlanInflight;
}

/**
 * 选档参数(P03-A1)。
 *
 * - 缺省只在 draft 档(720P/480P)内取默认与冷却跳档,`plans[0]` 仍是最便宜的 720P,
 *   六处 `resolveShuyuVideoPlan()` 默认成本调用点无感。
 * - final 档(1080P)客户定价未定:显式 planId 命中 final、或 tier="final",都要过
 *   allowFinal 闸门(显式 true,或服务端 env SHUYU_ALLOW_FINAL_TIER=1),否则抛
 *   ShuyuPlanUnavailableError(fail-closed)。客户面调用链(batch-service / dispatch)
 *   不传 allowFinal,生产不设该 env → 客户显式传 final planId 被拒。
 */
export interface ResolveShuyuVideoPlanArgs extends ShuyuFetchOptions {
  /** 显式套餐 ID;不在审计清单内一律拒绝(fail-closed)。 */
  planId?: string | null;
  /**
   * 默认解析与冷却跳档所在的档。缺省 = 默认线路(Seedance 2.5 · 1080P;线路缺席回落 draft 档)。
   * 显式 planId 时以套餐自身 tier 为准。
   */
  tier?: ShuyuVideoPlanTier;
  /** 这次要出的时长(秒):默认解析只在收得下它的套餐里选(导演线路一段可到 30 秒)。缺省 = 不按时长筛。 */
  minDurationSec?: number;
  /**
   * final 档闸门,三值:
   * - true:开(内部员工 / 实验标记的调用链显式传)。
   * - false:硬关,忽略 env(客户面调用链接到 isInternalStaff 后应显式传它,见 P03-D0)。
   * - 缺省:看服务端 env SHUYU_ALLOW_FINAL_TIER(真机验收脚本 / 内部员工用;默认关)。
   */
  allowFinal?: boolean;
}

/**
 * final 档的服务端 env 开闸:`SHUYU_ALLOW_FINAL_TIER=1|true`,默认关,只在服务端读取
 * (浏览器端永远 false)。它只影响「显式选 final」——显式 final planId 或 tier="final";
 * 默认解析仍在 draft 档内,六处默认成本调用点不变。
 *
 * **生产(VERCEL_ENV=production)一律忽略该 env**:batch-service 的客户显式套餐路径尚未按
 * isInternalStaff 传 allowFinal:false 硬关(P03-D0 接上后再放开),若生产读了这个开关,任何
 * 登录用户经 /api/batches 显式传 1080P planId 都会被放行并按 3600 点/段计费。本地验收脚本
 * (VERCEL_ENV 未设)不受影响;显式 allowFinal:true 在任何环境都有效。
 * routes API 的客户面过滤按角色,不受此 env 影响。
 */
export const SHUYU_ALLOW_FINAL_TIER_ENV = "SHUYU_ALLOW_FINAL_TIER" as const;

export function shuyuFinalTierAllowedByEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (typeof window !== "undefined") return false;
  if (env.VERCEL_ENV === "production") return false;
  const raw = env[SHUYU_ALLOW_FINAL_TIER_ENV]?.trim().toLowerCase();
  return raw === "1" || raw === "true";
}

function noAuditedVideoPlanError(tier?: ShuyuVideoPlanTier): ShuyuApiError {
  return new ShuyuApiError(
    tier
      ? `No audited Shuyu video plan is currently available in the ${tier} tier`
      : "No audited Shuyu video plan is currently available",
    "not_found",
    200,
  );
}

function assertShuyuFinalTierAllowed(
  tier: ShuyuVideoPlanTier,
  args: Pick<ResolveShuyuVideoPlanArgs, "allowFinal" | "env">,
  planId?: string,
): void {
  if (tier !== "final") return;
  /// 三值:true 开;false 硬关(忽略 env);缺省看服务端 env。
  const allowed = args.allowFinal ?? shuyuFinalTierAllowedByEnv(args.env);
  if (allowed) return;
  throw new ShuyuPlanUnavailableError(
    planId
      ? `Shuyu video plan ${planId} is a final-tier (1080P) plan and is not selectable here`
      : "Shuyu final-tier (1080P) video plans are not selectable here",
  );
}

/** 该档内审计通过的套餐(保持总排序:最便宜的在前)。 */
async function resolveShuyuVideoPlanPool(
  args: ResolveShuyuVideoPlanArgs,
): Promise<AuditedShuyuVideoPlan[]> {
  const plans = await resolveShuyuVideoPlans(args);
  if (plans.length === 0) throw noAuditedVideoPlanError();
  /// 默认线路是产品默认(创始人拍板),不过 final 闸门;闸门只管「显式要别的 1080P」。
  /// 诉求的 tier 与线路同档(final ↔ 1080P 线路)时同样先取线路。
  const lane = shuyuDefaultVideoLane(args.env ?? process.env);
  if (lane && (!args.tier || args.tier === shuyuVideoPlanTier(lane.resolution))) {
    const lanePool = plans.filter((plan) => isShuyuVideoPlanInLane(plan, lane));
    if (lanePool.length > 0) return lanePool;
  }
  const tier = args.tier ?? "draft";
  assertShuyuFinalTierAllowed(tier, args);
  const pool = plans.filter((plan) => plan.tier === tier);
  if (pool.length === 0) throw noAuditedVideoPlanError(tier);
  return pool;
}

/**
 * 解析指定/默认视频套餐;指定 ID 不在审计清单内一律拒绝(fail-closed),
 * 命中默认线路以外的 final 档且未 allowFinal 同样拒绝。缺省返回默认线路首位
 * (Seedance 2.5 · 1080P;线路缺席回落 draft 档首位)。
 */
export async function resolveShuyuVideoPlan(
  args: ResolveShuyuVideoPlanArgs = {},
): Promise<AuditedShuyuVideoPlan> {
  const requested = args.planId?.trim();
  if (!requested) return (await resolveShuyuVideoPlanPool(args))[0];
  const plans = await resolveShuyuVideoPlans(args);
  if (plans.length === 0) throw noAuditedVideoPlanError();
  const match = plans.find((plan) => plan.planId === requested);
  if (!match) {
    throw new ShuyuApiError(
      `Shuyu video plan ${requested} is not in the audited available list`,
      "not_found",
      200,
    );
  }
  if (!isShuyuVideoPlanInLane(match, shuyuDefaultVideoLane(args.env ?? process.env))) {
    assertShuyuFinalTierAllowed(match.tier, args, match.planId);
  }
  return match;
}

/**
 * 提交级套餐冷却:/prices 声称 available 的套餐可能在提交时被
 * 「The requested video option is unavailable」拒绝(0804 真机:限时特价档
 * 大面积拒单)。被拒套餐进入短冷却,默认解析自动跳过;显式指定不受冷却
 * 影响(用户明确要它就如实尝试、如实失败)。
 */
const PLAN_REJECT_COOLDOWN_MS = 10 * 60_000;
const rejectedPlanUntil = new Map<string, number>();

export function markShuyuVideoPlanRejected(planId: string): void {
  rejectedPlanUntil.set(planId, Date.now() + PLAN_REJECT_COOLDOWN_MS);
}

export function isShuyuVideoPlanCoolingDown(planId: string): boolean {
  const until = rejectedPlanUntil.get(planId);
  if (!until) return false;
  if (until <= Date.now()) {
    rejectedPlanUntil.delete(planId);
    return false;
  }
  return true;
}

/**
 * 默认解析顺位中跳过冷却套餐;全部在冷却时回退到该档完整清单(总比直接拒好)。
 * 跳档只在同一 tier 内:draft 档全冷却也不会跳到 final(1080P)去扣费。
 */
export async function resolveShuyuVideoPlanWithCooldown(
  args: ResolveShuyuVideoPlanArgs = {},
): Promise<AuditedShuyuVideoPlan> {
  if (args.planId?.trim()) return resolveShuyuVideoPlan(args);
  const fullPool = await resolveShuyuVideoPlanPool(args);
  /// 导演线路整条片一次生成，一段可以到 30 秒：只在收得下这个时长的套餐里选（一个都没有就照旧，由调用方报「超出时长」）
  const minDurationSec = args.minDurationSec ?? 0;
  const longEnough = minDurationSec > 0 ? fullPool.filter((plan) => plan.maxDurationSec >= minDurationSec) : fullPool;
  const pool = longEnough.length > 0 ? longEnough : fullPool;
  const warm = pool.filter((plan) => !isShuyuVideoPlanCoolingDown(plan.planId));
  return warm[0] ?? pool[0];
}

export const __testVideoPlans__ = {
  resetVideoPlanCache: () => {
    videoPlanCache = null;
    rejectedPlanUntil.clear();
  },
};

function timeoutMs(value: number | undefined): number {
  // Cap = the video-submit ack window (VIDEO_SUBMIT_TIMEOUT_MS, 90s) so that path can
  // wait longer than a status poll; the 8s default is unchanged for callers that pass none.
  return Math.min(
    VIDEO_SUBMIT_TIMEOUT_MS,
    Math.max(250, Math.floor(value ?? DEFAULT_TIMEOUT_MS)),
  );
}

function safeProviderMessage(value: string): string {
  return value
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/sk_(?:live|test)_[A-Za-z0-9_-]+/g, "[redacted]")
    .slice(0, 500);
}

function abortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

async function readChunkWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) throw abortError();
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      void reader.cancel().catch(() => undefined);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void reader.read().then(
      (result) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

async function readBoundedJson(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new ShuyuApiError(
      "Shuyu returned an empty or oversized response",
      "invalid_response",
      response.status,
    );
  }
  if (!response.body) {
    throw new ShuyuApiError(
      "Shuyu returned an empty or oversized response",
      "invalid_response",
      response.status,
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let raw = "";
  try {
    while (true) {
      const chunk = await readChunkWithAbort(reader, signal);
      if (chunk.done) break;
      byteLength += chunk.value.byteLength;
      if (byteLength > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new ShuyuApiError(
          "Shuyu returned an empty or oversized response",
          "invalid_response",
          response.status,
        );
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    raw += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (byteLength === 0 || raw.length === 0) {
    throw new ShuyuApiError(
      "Shuyu returned an empty or oversized response",
      "invalid_response",
      response.status,
    );
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ShuyuApiError(
      "Shuyu returned non-JSON data",
      "invalid_response",
      response.status,
    );
  }
}

/**
 * C4 · 提交结果回写到能力状态（image = 故事板出图，video = 视频生成）：
 * 受理（2xx）→ 正常；402 余额不足 / 401·403 key 被拒 → 暂停；
 * 429、5xx（含 0728「繁忙、积分已退回」）与参数类 4xx 不改状态。永不抛出。
 */
async function markShuyuSubmission(key: "image" | "video", status: number): Promise<void> {
  if (status >= 200 && status < 300) {
    await markCapability(key, "success", { detail: { provider: "shuyu" } });
  } else if (status === 401 || status === 402 || status === 403) {
    await markCapability(key, { error: { status } }, { detail: { provider: "shuyu" } });
  }
}

function getErrorCode(status: number): ShuyuApiError["code"] {
  if (status === 401 || status === 403) return "authentication_rejected";
  if (status === 402) return "insufficient_balance";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  return "upstream_unavailable";
}

async function shuyuFetchJson(
  path: string,
  init: RequestInit,
  options: ShuyuFetchOptions,
): Promise<{ response: Response; payload: unknown }> {
  const apiKey = shuyuApiKey(options.env);
  if (!apiKey) {
    throw new ShuyuApiError("Shuyu API key is not configured", "not_configured");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs(options.timeoutMs));
  try {
    const response = await (options.fetchImpl ?? fetch)(`${SHUYU_API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...init.headers,
      },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    const payload = await readBoundedJson(response, controller.signal);
    return { response, payload };
  } catch (error) {
    if (error instanceof ShuyuApiError) throw error;
    if (
      controller.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      throw new ShuyuApiError("Shuyu request timed out", "timeout");
    }
    throw new ShuyuApiError("Shuyu request failed", "upstream_unavailable");
  } finally {
    clearTimeout(timer);
  }
}

export async function getShuyuPrices(
  options: ShuyuFetchOptions = {},
): Promise<z.infer<typeof shuyuPricesResponseSchema>> {
  const { response, payload } = await shuyuFetchJson(
    "/prices",
    { method: "GET" },
    options,
  );
  if (!response.ok) {
    const parsed = shuyuErrorSchema.safeParse(payload);
    throw new ShuyuApiError(
      parsed.success
        ? safeProviderMessage(parsed.data.error.message)
        : `Shuyu prices request failed (${response.status})`,
      getErrorCode(response.status),
      response.status,
    );
  }
  const parsed = shuyuPricesResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ShuyuApiError(
      "Shuyu returned an invalid prices response",
      "invalid_response",
      response.status,
    );
  }
  const listed = (payload as { data: unknown[] }).data.length;
  if (parsed.data.data.length < listed) {
    console.warn("[shuyu] prices: dropped plans that failed the per-plan schema", {
      listed,
      kept: parsed.data.data.length,
    });
  }
  return parsed.data;
}

/** Return only currently available, audited GPT Image 2 plans and metadata. */
export async function getAvailableShuyuImagePlans(
  options: ShuyuFetchOptions = {},
): Promise<AuditedShuyuImagePlan[]> {
  const prices = await getShuyuPrices(options);
  return parseShuyuCatalog(prices).imagePlans;
}

/**
 * 从供应商实时目录解析图像套餐。
 *
 * 合作方会轮换 plan id（源码里 SHUYU_IMAGE_PLAN_ID 旁的注释早已预告
 * "plan resolution rotates"，但故障转移一直没落地）。0728 真机实测：
 * 硬编码的主 `image-plan-01` 与备 `image-plan-07` 都已从目录中消失，
 * 目录只剩 02/03/05/06/08/09 且最低档为 2K —— 于是每一帧提交都被回
 * `400 model_unavailable`，故事板全灭、批次卡死。注意 /health 仍报
 * `image: available`，健康检查发现不了这类失配。
 *
 * 选取策略：优先满足所需分辨率，同档取积分最低者；请求 1K 时回落到最低可用档
 * （目录已无 1K）。结果做短缓存，避免每帧都打一次价格表。
 */
const IMAGE_PLAN_CACHE_TTL_MS = 5 * 60_000;
let imagePlanCache: { at: number; plans: AuditedShuyuImagePlan[] } | null = null;

/** 仅供测试：清空套餐缓存。 */
export function __resetShuyuImagePlanCache(): void {
  imagePlanCache = null;
}

export async function resolveShuyuImagePlan(
  requested: {
    resolution?: "1K" | "2K" | "4K";
    /// C2：只在价目表声明支持该画幅的档位里选（不传 = 不按画幅筛选，既有调用方行为不变）。
    aspectRatio?: ShuyuAspectRatio;
  } & ShuyuFetchOptions = {},
): Promise<AuditedShuyuImagePlan> {
  const now = Date.now();
  if (!imagePlanCache || now - imagePlanCache.at > IMAGE_PLAN_CACHE_TTL_MS) {
    imagePlanCache = { at: now, plans: await getAvailableShuyuImagePlans(requested) };
  }
  /// 档位回落策略集中在 selectAuditedImagePlan，避免两处各写一份而漂移。
  return selectAuditedImagePlan(
    { imagePlans: imagePlanCache.plans },
    requested.resolution ?? "2K",
    { aspectRatio: requested.aspectRatio },
  );
}

export async function getShuyuBalance(
  options: ShuyuFetchOptions = {},
): Promise<z.infer<typeof shuyuBalanceResponseSchema>> {
  const { response, payload } = await shuyuFetchJson(
    "/account/balance",
    { method: "GET" },
    options,
  );
  if (!response.ok) {
    const parsed = shuyuErrorSchema.safeParse(payload);
    throw new ShuyuApiError(
      parsed.success
        ? safeProviderMessage(parsed.data.error.message)
        : `Shuyu balance request failed (${response.status})`,
      getErrorCode(response.status),
      response.status,
    );
  }
  const parsed = shuyuBalanceResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ShuyuApiError(
      "Shuyu returned an invalid balance response",
      "invalid_response",
      response.status,
    );
  }
  return parsed.data;
}

export async function getShuyuHealth(
  options: ShuyuFetchOptions = {},
): Promise<z.infer<typeof shuyuHealthResponseSchema>> {
  const { response, payload } = await shuyuFetchJson(
    "/health",
    { method: "GET" },
    options,
  );
  if (!response.ok) {
    const parsed = shuyuErrorSchema.safeParse(payload);
    throw new ShuyuApiError(
      parsed.success
        ? safeProviderMessage(parsed.data.error.message)
        : `Shuyu health request failed (${response.status})`,
      getErrorCode(response.status),
      response.status,
    );
  }
  const parsed = shuyuHealthResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ShuyuApiError(
      "Shuyu returned an invalid health response",
      "invalid_response",
      response.status,
    );
  }
  return parsed.data;
}

/**
 * Shuyu 在「线路繁忙」时会明确回执已退还积分，例如 0728 真机实测：
 *   HTTP 502 · {"type":"generation_failed",
 *               "message":"线路繁忙，请刷新或切换线路后重试。积分已退回。"}
 *
 * 这句退款声明是供应商对「本次没有产生任务、也没有计费」的显式确认，
 * 因而可以安全地当作 definitely_not_created 并重试；否则该帧会停在
 * ACK_UNKNOWN 永不重投，故事板判失败，整个批次卡在 QUEUED 无人推进。
 *
 * 只认这一条显式信号，不放宽全部 5xx —— 未声明退款的 5xx 仍按可能已计费处理。
 */
const REFUND_CONFIRMED_PATTERNS = [
  /积分已退回/,
  /积分已退还/,
  /credits?\s+(have\s+been\s+)?refunded/i,
];

function providerConfirmedRefund(message: string): boolean {
  return REFUND_CONFIRMED_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Shuyu 在错误体里明说「没建任务、没扣点、用同一个 Idempotency-Key 重试」的错误类型。10-29 真机：
 *   HTTP 503 · {"type":"reference_validation_unavailable",
 *               "message":"Reference-image validation is temporarily unavailable. Retry with the same
 *                          Idempotency-Key; no generation points were charged."}
 * 拒单那一刻没有任务号；当天 Seedance 2.5（方案 113）与 Kling 4.0（方案 107）反复出现，同一单隔几分钟重提时有时无。
 *
 * 按错误类型认，不按文案认。只认视频提交：图片端出没出过这个类型没有真机证据，而且单条故事板
 * 只对 ACK_UNKNOWN 帧自动重投一次——那边改判 REJECTED 反倒少一次自动重投。
 */
const SAME_KEY_RETRY_VIDEO_ERROR_TYPES: ReadonlySet<string> = new Set([
  "reference_validation_unavailable",
]);

/** 视频提交被拒、且 Shuyu 要求用同一个 Idempotency-Key 重投（见 ShuyuVideoProvider.createVideoJob） */
export function isShuyuSameKeyRetryable(error: unknown): error is ProviderSubmissionError {
  return (
    error instanceof ProviderSubmissionError &&
    error.providerId === "shuyu" &&
    SAME_KEY_RETRY_VIDEO_ERROR_TYPES.has(error.code ?? "") &&
    shouldAutomaticallyRetrySubmission(error)
  );
}

function createSubmissionError(args: {
  kind: "image" | "video";
  response: Response;
  payload: unknown;
}): ProviderSubmissionError {
  const parsed = shuyuErrorSchema.safeParse(args.payload);
  const status = args.response.status;
  const rawMessage = parsed.success ? parsed.data.error.message : "";
  const message = parsed.success
    ? safeProviderMessage(parsed.data.error.message)
    : `Shuyu video submission failed (${status})`;
  const code = parsed.success ? parsed.data.error.type : undefined;
  // These documented 4xx responses reject the submitted request. 409 remains
  // acknowledgement-unknown because an idempotency conflict can point to an
  // already-created task whose ID was not returned to this caller.
  const statusConfirmsNoJob = [400, 401, 402, 403, 404, 429].includes(status);
  const refunded = providerConfirmedRefund(rawMessage);
  const sameKeyRetry =
    args.kind === "video" && SAME_KEY_RETRY_VIDEO_ERROR_TYPES.has(code ?? "");
  return new ProviderSubmissionError(message, {
    providerId: "shuyu",
    stage: "provider_response",
    httpStatus: status,
    code,
    providerConfirmedNoJob: statusConfirmsNoJob || refunded || sameKeyRetry,
    /// 退款已确认 / 供应商明说没扣点 = 重投不会二次计费，允许自动重试把「线路繁忙」熬过去。
    retryable: refunded || sameKeyRetry,
  });
}

export async function createShuyuImageTask(
  input: ShuyuCreateImageInput,
): Promise<{ taskId: string }> {
  const providerRequestKey = input.providerRequestKey.trim();
  if (providerRequestKey.length < 8 || providerRequestKey.length > 120) {
    throw new ProviderSubmissionError(
      "Shuyu requires a persisted Idempotency-Key",
      { providerId: "shuyu", stage: "preflight", retryable: false },
    );
  }
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > 5_000) {
    throw new ProviderSubmissionError(
      prompt.length > 5_000
        ? "Shuyu image prompt must not exceed 5000 characters"
        : "Shuyu image prompt is required",
      { providerId: "shuyu", stage: "preflight", retryable: false },
    );
  }
  const requestedInputImages = (input.inputImages ?? [])
    .map((url) => url.trim())
    .filter(Boolean);
  /// P02-B2：超出硬顶不再硬拒（整帧失败且不可重试），按调用方排好的优先级从队尾截断；
  /// 套餐级上限由 submitShuyuImageTask 选套餐后先截一次，这里只是硬顶兜底。
  const inputImages = requestedInputImages.slice(0, SHUYU_IMAGE_MAX_REFERENCE_IMAGES);
  if (requestedInputImages.length > inputImages.length) {
    console.warn("[shuyu] image reference images truncated to provider hard cap", {
      requested: requestedInputImages.length,
      kept: inputImages.length,
    });
  }
  if (inputImages.some((value) => {
    try {
      const url = new URL(value);
      return url.protocol !== "https:" || Boolean(url.username || url.password);
    } catch {
      return true;
    }
  })) {
    throw new ProviderSubmissionError(
      "Shuyu image accepts only HTTPS reference images",
      { providerId: "shuyu", stage: "preflight", retryable: false },
    );
  }

  /// 未显式指定套餐时按实时目录解析：合作方轮换 plan id 后硬编码常量会全量失效。
  const resolved = input.planId
    ? null
    : await resolveShuyuImagePlan({ ...input, resolution: input.resolution });
  const body = {
    plan_id: input.planId ?? resolved!.planId,
    model: input.model ?? SHUYU_IMAGE_MODEL,
    prompt,
    resolution: input.resolution && input.planId
      ? input.resolution
      : (resolved?.resolution ?? SHUYU_IMAGE_RESOLUTION),
    aspect_ratio: input.aspectRatio ?? "9:16",
    ...(inputImages.length > 0 ? { input_images: inputImages } : {}),
  };

  let response: Response;
  let payload: unknown;
  try {
    const result = await shuyuFetchJson(
      "/images/generations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": providerRequestKey,
        },
        body: JSON.stringify(body),
      },
      input,
    );
    response = result.response;
    payload = result.payload;
  } catch (error) {
    if (error instanceof ProviderSubmissionError) throw error;
    throw new ProviderSubmissionError(
      error instanceof Error ? error.message : "Shuyu image request failed",
      {
        providerId: "shuyu",
        stage:
          error instanceof ShuyuApiError && error.code === "invalid_response"
            ? "response_decode"
            : "transport",
        httpStatus:
          error instanceof ShuyuApiError ? error.httpStatus : undefined,
        retryable: false,
        cause: error,
      },
    );
  }
  if (!response.ok) {
    await markShuyuSubmission("image", response.status);
    throw createSubmissionError({ kind: "image", response, payload });
  }
  await markShuyuSubmission("image", response.status);

  const parsed = shuyuCreateTaskResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ProviderSubmissionError(
      "Shuyu accepted the image request but returned no valid task identifier",
      {
        providerId: "shuyu",
        stage: "response_decode",
        httpStatus: response.status,
        retryable: false,
      },
    );
  }
  const taskId = parsed.data.task_id ?? parsed.data.id;
  if (!taskId) {
    throw new ProviderSubmissionError(
      "Shuyu accepted the image request but returned no valid task identifier",
      {
        providerId: "shuyu",
        stage: "response_decode",
        httpStatus: response.status,
        retryable: false,
      },
    );
  }
  return { taskId };
}

export async function createShuyuVideoTask(
  input: ShuyuCreateVideoInput,
): Promise<{ taskId: string }> {
  const providerRequestKey = input.providerRequestKey.trim();
  if (providerRequestKey.length < 8 || providerRequestKey.length > 120) {
    throw new ProviderSubmissionError(
      "Shuyu requires a persisted Idempotency-Key",
      { providerId: "shuyu", stage: "preflight", retryable: false },
    );
  }

  const body = {
    plan_id: input.planId ?? SHUYU_VIDEO_PLAN_ID,
    model: input.model ?? SHUYU_VIDEO_MODEL,
    mode:
      input.inputImages.length === 0
        ? "text2video"
        : "image2video",
    prompt: input.prompt,
    duration: input.duration,
    aspect_ratio: input.aspectRatio,
    input_images: input.inputImages,
  };
  let response: Response;
  let payload: unknown;
  try {
    const result = await shuyuFetchJson(
      "/videos/generations",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": providerRequestKey,
        },
        body: JSON.stringify(body),
      },
      { ...input, timeoutMs: input.timeoutMs ?? VIDEO_SUBMIT_TIMEOUT_MS },
    );
    response = result.response;
    payload = result.payload;
  } catch (error) {
    if (error instanceof ProviderSubmissionError) throw error;
    throw new ProviderSubmissionError(
      error instanceof Error ? error.message : "Shuyu request failed",
      {
        providerId: "shuyu",
        stage:
          error instanceof ShuyuApiError && error.code === "invalid_response"
            ? "response_decode"
            : "transport",
        httpStatus:
          error instanceof ShuyuApiError ? error.httpStatus : undefined,
        retryable: false,
        cause: error,
      },
    );
  }
  if (!response.ok) {
    await markShuyuSubmission("video", response.status);
    throw createSubmissionError({ kind: "video", response, payload });
  }
  await markShuyuSubmission("video", response.status);

  const parsed = shuyuCreateTaskResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ProviderSubmissionError(
      "Shuyu accepted the request but returned no valid task identifier",
      {
        providerId: "shuyu",
        stage: "response_decode",
        httpStatus: response.status,
        retryable: false,
      },
    );
  }
  const taskId = parsed.data.task_id ?? parsed.data.id;
  if (!taskId) {
    throw new ProviderSubmissionError(
      "Shuyu accepted the request but returned no valid task identifier",
      {
        providerId: "shuyu",
        stage: "response_decode",
        httpStatus: response.status,
        retryable: false,
      },
    );
  }
  return { taskId };
}

/**
 * 供应商的文档没写失败原因放在哪个字段：名字像「原因」的都收下，连字段名一起留给运维看。
 * 其余字段不收——里面可能有商家写的提示词，会被当成「内容没过审」。素材地址和密钥抹掉。
 */
function shuyuFailureDetail(payload: unknown): string | undefined {
  const fields = Object.entries(payload as Record<string, unknown>).filter(
    ([name, value]) => /error|reason|message|detail|fail|code/i.test(name) && value != null && value !== "",
  );
  if (fields.length === 0) return undefined;
  const text = fields
    .map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join("; ");
  return safeProviderMessage(text.replace(/https?:\/\/[^\s"']+/g, "[url]")).slice(0, 300);
}

export async function getShuyuVideoTask(
  taskId: string,
  options: ShuyuFetchOptions = {},
): Promise<z.infer<typeof shuyuTaskResponseSchema> & { failureDetail?: string }> {
  const parsedId = taskIdSchema.safeParse(taskId);
  if (!parsedId.success) {
    throw new ShuyuApiError("Invalid Shuyu task identifier", "invalid_response");
  }
  const { response, payload } = await shuyuFetchJson(
    `/tasks/${encodeURIComponent(parsedId.data)}`,
    { method: "GET" },
    options,
  );
  if (!response.ok) {
    const parsed = shuyuErrorSchema.safeParse(payload);
    throw new ShuyuApiError(
      parsed.success
        ? safeProviderMessage(parsed.data.error.message)
        : `Shuyu task request failed (${response.status})`,
      getErrorCode(response.status),
      response.status,
    );
  }
  const parsed = shuyuTaskResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ShuyuApiError(
      "Shuyu returned an invalid task response",
      "invalid_response",
      response.status,
    );
  }
  if (
    (parsed.data.task_id && parsed.data.task_id !== parsedId.data)
    || (parsed.data.id && parsed.data.id !== parsedId.data)
  ) {
    throw new ShuyuApiError(
      "Shuyu returned a task response for a different identifier",
      "invalid_response",
      response.status,
    );
  }
  const going = ["queued", "processing", "completed"].includes(parsed.data.status);
  return going ? parsed.data : { ...parsed.data, failureDetail: shuyuFailureDetail(payload) };
}
