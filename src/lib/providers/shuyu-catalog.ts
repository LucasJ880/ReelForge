export type ShuyuResolution = "1K" | "2K" | "4K";

/** Shuyu 价目表 capabilities.aspect_ratios 的全部合法取值（与 shuyuPriceSchema 同一份枚举）。 */
export const SHUYU_IMAGE_ASPECT_RATIOS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "9:16",
  "16:9",
] as const;

export type ShuyuAspectRatio = (typeof SHUYU_IMAGE_ASPECT_RATIOS)[number];

export interface AuditedShuyuImagePlan {
  planId: string;
  model: string;
  resolution: ShuyuResolution;
  points: number;
  /** 出图型号，照供应商价目表里的写法（「SY GPT Image 2 · High · 2K · 方案 17」→ `GPT Image 2`）。 */
  family: string;
  /**
   * 价目表声明这档支持的画幅（capabilities.aspect_ratios）。可选：从任务行
   * 重建的计价快照不带它；目录里没声明时解析为空数组——按画幅筛选时视为不支持（fail closed）。
   */
  aspectRatios?: ShuyuAspectRatio[];
  /**
   * 价目表声明这档单次可带的参考图上限（capabilities.input_images_max；E1 实测图像档全部 = 6）。
   * 可选：解析不到回落 undefined；从任务行重建的计价快照由调用方按默认上限兜底（P02-B）。
   */
  inputImagesMax?: number;
  /**
   * 价目表名字里写的质量档（「SY GPT Image 2 · High · 2K · 方案 17」→ high）。可选：名字里没写、或从任务行
   * 重建的计价快照没有它。缺省的选档不看它（同分辨率取最便宜，实际就是 Low）；导演线路的开场帧点名要 high。
   */
  quality?: ShuyuImageQuality;
}

export type ShuyuImageQuality = "low" | "medium" | "high";

function parseImageQuality(displayName: unknown): ShuyuImageQuality | undefined {
  if (typeof displayName !== "string") return undefined;
  const match = /·\s*(low|medium|high)\b/iu.exec(displayName);
  return match ? (match[1]!.toLowerCase() as ShuyuImageQuality) : undefined;
}

export interface ShuyuCatalog {
  imagePlans: AuditedShuyuImagePlan[];
}

export class ShuyuPlanUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShuyuPlanUnavailableError";
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseResolution(value: unknown): ShuyuResolution | null {
  return value === "1K" || value === "2K" || value === "4K" ? value : null;
}

/** 现在出开场画面用的型号，效果真机看过。 */
export const OPENING_FRAME_MODEL = "GPT Image 2";

/**
 * 开场画面认哪些出图型号，按先后用：前一个在价目表里一档都没有了，才用下一个。
 *
 * 为什么要能配：OpenAI 的停用公告写着 `gpt-image-2` 2027-02-10 停用（2027-01-01 查阅），那天起供应商的
 * 「GPT Image 2」各档随时会下架，而开场画面出不来，整条片就做不了。换型号要先真机出一张比过效果，
 * 所以后继不写死在代码里，由 `OPENING_FRAME_IMAGE_MODELS` 点名（逗号分隔，照价目表的写法，例
 * `GPT Image 2, GPT Image 2.5 Sunburst`）；没配就只认现在这一个，没看过效果的型号不会自己混进来。
 */
export function openingFrameModels(
  configured: string | undefined = process.env.OPENING_FRAME_IMAGE_MODELS,
): string[] {
  const names = (configured ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? names : [OPENING_FRAME_MODEL];
}

/** 名字后面不能再跟数字或小数点：「GPT Image 2.5 Flare」不算「GPT Image 2」。大小写、空格和短横线不计较。 */
function namesImageModel(text: unknown, model: string): boolean {
  if (typeof text !== "string") return false;
  const words = model.split(/[\s_-]+/u).map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  return new RegExp(`${words.join("[ _-]?")}(?![.\\d])`, "iu").test(text);
}

function acceptedImageModel(plan: UnknownRecord, accepted: readonly string[]): string | undefined {
  return accepted.find((name) => namesImageModel(plan.display_name, name) || namesImageModel(plan.model, name));
}

/**
 * Maps the live Shuyu price response to only the plans of the image models we
 * accept for opening frames. Every other image model stays out of this catalog.
 */
export function parseShuyuCatalog(
  input: unknown,
  accepted: readonly string[] = openingFrameModels(),
): ShuyuCatalog {
  if (!isRecord(input) || !Array.isArray(input.data)) {
    throw new Error("Shuyu catalog response must contain a plan list");
  }

  const imagePlans = input.data.flatMap((value): AuditedShuyuImagePlan[] => {
    if (!isRecord(value) || value.kind !== "image" || value.status !== "available") {
      return [];
    }
    const resolution = parseResolution(value.resolution);
    const planId = typeof value.plan_id === "string" ? value.plan_id.trim() : "";
    const model = typeof value.model === "string" ? value.model.trim() : "";
    const family = acceptedImageModel(value, accepted);
    const points = value.sale_points;
    if (
      !resolution ||
      !planId ||
      !model ||
      !Number.isInteger(points) ||
      typeof points !== "number" ||
      points < 0 ||
      !family
    ) {
      return [];
    }
    const inputImagesMax = parseInputImagesMax(value.capabilities);
    const quality = parseImageQuality(value.display_name);
    return [
      {
        planId,
        model,
        resolution,
        points,
        family,
        aspectRatios: parseAspectRatios(value.capabilities),
        ...(inputImagesMax !== undefined ? { inputImagesMax } : {}),
        ...(quality ? { quality } : {}),
      },
    ];
  });

  return { imagePlans };
}

function parseAspectRatios(capabilities: unknown): ShuyuAspectRatio[] {
  if (!isRecord(capabilities) || !Array.isArray(capabilities.aspect_ratios)) return [];
  const known = new Set<string>(SHUYU_IMAGE_ASPECT_RATIOS);
  return [
    ...new Set(
      capabilities.aspect_ratios.filter(
        (ratio): ratio is ShuyuAspectRatio => typeof ratio === "string" && known.has(ratio),
      ),
    ),
  ];
}

/** 只认正整数；字符串 / 0 / 负数 / 缺省一律视为「价目表没说」。 */
function parseInputImagesMax(capabilities: unknown): number | undefined {
  if (!isRecord(capabilities)) return undefined;
  const value = capabilities.input_images_max;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

const RESOLUTION_RANK: Record<ShuyuResolution, number> = { "1K": 1, "2K": 2, "4K": 3 };

/**
 * 选取开场画面用的套餐：先按 `openingFrameModels` 的先后定型号，再在这个型号里选档位。
 *
 * 合作方会轮换套餐档位：0728 真机实测目录里 1K 整档消失（只剩 2K/4K），
 * 而调用方仍按 "1K" 请求。此前这里做的是分辨率**完全相等**匹配，匹配不到直接抛错，
 * 于是每一帧在 preflight 阶段就失败、故事板全灭、批次卡死在 QUEUED。
 *
 * 现在按「不低于请求档位、同档取积分最低」选取；低档下线时允许向上升级，
 * 但高档下线时必须报错，不能静默降低客户请求的画质。
 *
 * C2：传 aspectRatio 时只在价目表声明支持该画幅的档位里选（图文帖要 2:3 竖版）；
 * 不传则不按画幅筛选（故事板 / 产品图的既有行为不变）。
 */
export function selectAuditedImagePlan(
  catalog: ShuyuCatalog,
  resolution: ShuyuResolution,
  options: {
    aspectRatio?: ShuyuAspectRatio;
    /// 点名质量档（导演线路的开场帧要 high：成片的气质在这一帧就定了，一张只差十几点）。
    /// 目录里没有这一档就照缺省的选法（同分辨率取最便宜），不报错。
    quality?: ShuyuImageQuality;
  } = {},
): AuditedShuyuImagePlan {
  const models = openingFrameModels();
  const family = models.find((name) => catalog.imagePlans.some((candidate) => candidate.family === name));
  if (!family) {
    throw new ShuyuPlanUnavailableError(`${models.join(" / ")} is unavailable`);
  }
  if (family !== models[0]) {
    console.warn(`[opening-frame] ${models[0]} is no longer offered by the supplier; using ${family}`);
  }
  const ofFamily = catalog.imagePlans.filter((candidate) => candidate.family === family);
  const aspectRatio = options.aspectRatio;
  const framed = aspectRatio
    ? ofFamily.filter((candidate) => candidate.aspectRatios?.includes(aspectRatio) ?? false)
    : ofFamily;
  if (framed.length === 0) {
    throw new ShuyuPlanUnavailableError(
      `${family} with aspect ratio ${aspectRatio} is unavailable`,
    );
  }
  const wanted = RESOLUTION_RANK[resolution];
  const atOrAbove = framed.filter(
    (candidate) => RESOLUTION_RANK[candidate.resolution] >= wanted,
  );
  if (atOrAbove.length === 0) {
    throw new ShuyuPlanUnavailableError(
      `${family} ${resolution} or higher is unavailable`,
    );
  }
  const preferred = options.quality
    ? atOrAbove.filter((candidate) => candidate.quality === options.quality)
    : [];
  return [...(preferred.length > 0 ? preferred : atOrAbove)].sort(
    (a, b) =>
      a.points - b.points ||
      RESOLUTION_RANK[a.resolution] - RESOLUTION_RANK[b.resolution],
  )[0]!;
}
