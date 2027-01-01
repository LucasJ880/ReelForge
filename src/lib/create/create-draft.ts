import { z } from "zod";
import type { DeviceStorage } from "@/lib/create/device-storage";
import { HOOK_ANGLE_IDS, type HookAngleId } from "@/lib/create/hook-angles";
import { MAX_PRODUCT_IMAGES, type StoredPhoto } from "@/lib/create/product-photo";
import { DIRECTOR_DESCRIPTION_MAX } from "@/lib/video-generation/director-line-policy";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio, CaptionPosition, CaptionStyle } from "@/types/video-generation";

/**
 * 创作页的草稿：描述、已经传好的照片和所有选项，存在这台设备上。刷新、后退、关掉标签页、登录过期都不丢。
 *
 * 取代了两份只活在当前标签页里的小草稿（口播稿、收尾设置）：那两份关掉标签页就没了，描述和照片则从来没存过。
 * 每个账号一格，按账号分开放：同一台电脑换人登录看不到上一个人写的东西。只存商家自己填的字、开关和照片的地址。
 *
 * 客户端安全：纯函数，存储由调用方传进来。
 */
export const CREATE_DRAFT_STORAGE_PREFIX = "aivora.create-draft.v1:";
/// 两周没动过的草稿当作不要了（和服务端等确认的那一轮保留同样久）
export const CREATE_DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60_000;

/** 创作页上照片和描述之外的全部选项。 */
export interface CreateOptions {
  durationSec: 15 | 30;
  aspectRatio: AspectRatio;
  /** null = 自动匹配 */
  styleTemplateId: string | null;
  /** 商家亲手选的台词语言；null = 还没选过，跟着描述猜 */
  spokenLanguage: SpokenLanguage | null;
  openingAngle: HookAngleId | null;
  /** null = TikTok、Reels、Shorts 通用的竖屏 */
  platform: "douyin" | null;
  aiLabel: boolean;
  /** 商家自己写的口播稿；空着 = AI 按描述给每个镜头写一句 */
  voiceoverScript: string;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
  exportSrt: boolean;
  cornerLogo: boolean;
  signoffEnabled: boolean;
  signoffBrand: string;
  signoffCta: string;
  signoffLogo: boolean;
}

/**
 * 一打开时的选项：不动任何一项也能出片。
 * Logo 和片尾落款都要商家自己开——10-28 的「保温杯配窗帘厂 Logo」就是别人的品牌被默认带上了。
 */
export const DEFAULT_CREATE_OPTIONS: CreateOptions = {
  durationSec: 15,
  aspectRatio: "9:16",
  styleTemplateId: null,
  spokenLanguage: null,
  openingAngle: null,
  platform: null,
  aiLabel: false,
  voiceoverScript: "",
  captionsEnabled: true,
  captionStyle: "word_by_word",
  captionPosition: "bottom",
  exportSrt: true,
  cornerLogo: false,
  signoffEnabled: false,
  signoffBrand: "",
  signoffCta: "",
  signoffLogo: false,
};

export interface CreateDraftContent {
  /** 从哪个入口开始的：空白页是 "blank"，带着素材进来的是 "retry:…" / "product:…" / "machine:…" */
  origin: string;
  /** 这份内容已经写成的那一轮故事板；还没写过 → null */
  roundId: string | null;
  prompt: string;
  photos: StoredPhoto[];
  /** 还没传完的照片有几张：文件只在当时那一页手里，页面关了就没了，回来时要说一声 */
  unfinishedPhotos: number;
  options: CreateOptions;
}

export interface CreateDraft extends CreateDraftContent {
  savedAt: number;
}

const DEFAULTS = DEFAULT_CREATE_OPTIONS;

/// 每一项各自兜底：以后加一项、某一项坏了，都不该让商家写的那段话跟着丢
const optionsSchema: z.ZodType<CreateOptions, z.ZodTypeDef, unknown> = z.object({
  durationSec: z.union([z.literal(15), z.literal(30)]).catch(DEFAULTS.durationSec),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]).catch(DEFAULTS.aspectRatio),
  styleTemplateId: z.string().max(60).nullable().catch(DEFAULTS.styleTemplateId),
  spokenLanguage: z.enum(SPOKEN_LANGUAGES).nullable().catch(DEFAULTS.spokenLanguage),
  openingAngle: z.enum(HOOK_ANGLE_IDS).nullable().catch(DEFAULTS.openingAngle),
  platform: z.literal("douyin").nullable().catch(DEFAULTS.platform),
  aiLabel: z.boolean().catch(DEFAULTS.aiLabel),
  voiceoverScript: z.string().max(2000).catch(DEFAULTS.voiceoverScript),
  captionsEnabled: z.boolean().catch(DEFAULTS.captionsEnabled),
  captionStyle: z.enum(["word_by_word", "karaoke", "plain"]).catch(DEFAULTS.captionStyle),
  captionPosition: z.enum(["top", "center", "bottom"]).catch(DEFAULTS.captionPosition),
  exportSrt: z.boolean().catch(DEFAULTS.exportSrt),
  cornerLogo: z.boolean().catch(DEFAULTS.cornerLogo),
  signoffEnabled: z.boolean().catch(DEFAULTS.signoffEnabled),
  signoffBrand: z.string().max(200).catch(DEFAULTS.signoffBrand),
  signoffCta: z.string().max(200).catch(DEFAULTS.signoffCta),
  signoffLogo: z.boolean().catch(DEFAULTS.signoffLogo),
});

const draftSchema = z.object({
  origin: z.string().min(1).max(300),
  savedAt: z.number().finite(),
  roundId: z.string().min(1).max(200).nullable().catch(null),
  prompt: z.string().max(DIRECTOR_DESCRIPTION_MAX).catch(""),
  photos: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        url: z.string().url(),
        mimeType: z.string().regex(/^image\//u),
        width: z.number().nullable(),
        height: z.number().nullable(),
      }),
    )
    .max(MAX_PRODUCT_IMAGES)
    .catch([]),
  unfinishedPhotos: z.number().int().min(0).max(MAX_PRODUCT_IMAGES).catch(0),
  options: optionsSchema.catch(DEFAULTS),
});

export function loadCreateDraft(storage: DeviceStorage, userId: string, now = Date.now()): CreateDraft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(storage.getItem(CREATE_DRAFT_STORAGE_PREFIX + userId) ?? "null"));
    if (!parsed.success) return null;
    if (now - parsed.data.savedAt > CREATE_DRAFT_MAX_AGE_MS) {
      clearCreateDraft(storage, userId);
      return null;
    }
    return parsed.data;
  } catch {
    // 存储不可用或内容坏了：当作没有草稿
    return null;
  }
}

/** 没写字也没有照片就不留：光有几个选项，下次打开不值得说一句「已恢复」。 */
export function saveCreateDraft(
  storage: DeviceStorage,
  userId: string,
  content: CreateDraftContent,
  now = Date.now(),
): void {
  if (!content.prompt.trim() && content.photos.length === 0 && content.unfinishedPhotos === 0) {
    clearCreateDraft(storage, userId);
    return;
  }
  try {
    storage.setItem(CREATE_DRAFT_STORAGE_PREFIX + userId, JSON.stringify({ ...content, savedAt: now }));
  } catch {
    // 存储不可用（无痕模式、写满了）：这一次没留下草稿，页面照常用
  }
}

export function clearCreateDraft(storage: DeviceStorage, userId: string): void {
  try {
    storage.removeItem(CREATE_DRAFT_STORAGE_PREFIX + userId);
  } catch {
    // 同上
  }
}

/**
 * 打开这个入口时，要不要把草稿接回来。
 * 空白页接最近的一份；带着素材进来的页面只接自己那一份（刷新后还是原来那份），不拿别的草稿盖掉刚点的商品。
 * 机器任务的那份只属于那个任务：它的确认要挂回任务上，不能跑到空白页里变成另一条。
 */
export function draftBelongsToPage(draft: CreateDraft, pageOrigin: string): boolean {
  return draft.origin === pageOrigin || (pageOrigin === "blank" && !draft.origin.startsWith("machine:"));
}

/** 地址里、设备上存着的台词语言：只认这三个写法，一个字不差；别的一律当没写。 */
export function knownSpokenLanguage(value: unknown): SpokenLanguage | null {
  return SPOKEN_LANGUAGES.find((language) => language === value) ?? null;
}

const SPOKEN_CHOICE_PREFIX = "aivora.spoken-language.v1:";

/** 上一次亲手选的台词语言：下一条片从它开始。 */
export function loadSpokenLanguageChoice(storage: DeviceStorage, userId: string): SpokenLanguage | null {
  try {
    return knownSpokenLanguage(storage.getItem(SPOKEN_CHOICE_PREFIX + userId));
  } catch {
    return null;
  }
}

export function saveSpokenLanguageChoice(storage: DeviceStorage, userId: string, language: SpokenLanguage): void {
  try {
    storage.setItem(SPOKEN_CHOICE_PREFIX + userId, language);
  } catch {
    // 同上
  }
}
