import { z } from "zod";
import type { FinishingValue } from "@/lib/create/finishing-value";
import type { DeviceStorage } from "@/lib/create/device-storage";
import { HOOK_ANGLE_IDS, type HookAngleId } from "@/lib/create/hook-angles";
import { MAX_PRODUCT_IMAGES, type StoredPhoto } from "@/lib/create/product-photo";
import { UNFINISHED_KEPT_MS } from "@/lib/create/unfinished-kept";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio } from "@/types/video-generation";

/**
 * 创作页留在这台设备上的三样东西，都按账号分开放（同一台电脑换人登录看不到上一个人的）：
 * - 草稿：每个入口一份（空白页、每件商品、每条「再做一条」），几个标签页各写各的，互不覆盖；
 * - 一份脚本上的选择：挑了哪张开场画面、画面上加什么。离开、刷新、从成品库接着做都还在；
 * - 上一条片的选择：下一条从它开始。
 * 两周没动的都当作不要了（unfinished-kept.ts）。
 *
 * 客户端安全：纯函数，存储由调用方传进来。
 */
/// 口播稿最多写这么多
export const VOICEOVER_SCRIPT_MAX = 2000;

/** 创作页上照片和描述之外的全部选项。 */
export interface CreateOptions extends FinishingValue {
  durationSec: 15 | 30;
  aspectRatio: AspectRatio;
  /** null = 由 AI 导演定 */
  styleTemplateId: string | null;
  /** 商家亲手选的台词语言；null = 还没选过，跟着描述猜 */
  spokenLanguage: SpokenLanguage | null;
  openingAngle: HookAngleId | null;
  /** 商家自己写的口播稿；空着 = AI 按描述给每个镜头写一句 */
  voiceoverScript: string;
  exportSrt: boolean;
}

/**
 * 一打开时的选项：不动任何一项也能出片。
 * 右上角 Logo 要商家自己开；存过品牌的，片尾落款由页面替他打开（只用他自己的品牌，不拿别人的）。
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
  /// 不设上限：写多了页面会说，不能在这里悄悄丢掉
  voiceoverScript: z.string().catch(DEFAULTS.voiceoverScript),
  captionsEnabled: z.boolean().catch(DEFAULTS.captionsEnabled),
  captionStyle: z.enum(["word_by_word", "karaoke", "plain"]).catch(DEFAULTS.captionStyle),
  captionPosition: z.enum(["top", "center", "bottom"]).catch(DEFAULTS.captionPosition),
  exportSrt: z.boolean().catch(DEFAULTS.exportSrt),
  cornerLogo: z.boolean().catch(DEFAULTS.cornerLogo),
  signoffEnabled: z.boolean().catch(DEFAULTS.signoffEnabled),
  signoffBrand: z.string().max(200).catch(DEFAULTS.signoffBrand),
  signoffCta: z.string().max(200).catch(DEFAULTS.signoffCta),
  signoffLogo: z.boolean().catch(DEFAULTS.signoffLogo),
  brandId: z.string().max(64).optional().catch(undefined),
  logoAssetId: z.string().max(64).optional().catch(undefined),
});

export interface CreateDraftContent {
  prompt: string;
  photos: StoredPhoto[];
  /** 还没传完的照片有几张：文件只在当时那一页手里，页面关了就没了，回来时要说一声 */
  unfinishedPhotos: number;
  options: CreateOptions;
}

export interface CreateDraft extends CreateDraftContent {
  savedAt: number;
}

const photoSchema = z.object({
  id: z.string().min(1).max(200),
  url: z.string().url(),
  mimeType: z.string().regex(/^image\//u),
  width: z.number().nullable(),
  height: z.number().nullable(),
});

const draftSchema = z.object({
  savedAt: z.number().finite(),
  prompt: z.string().catch(""),
  /// 以前能放 9 张：存着的照样接回来，页面上说明只用前几张
  photos: z.array(photoSchema).max(MAX_PRODUCT_IMAGES).catch([]),
  unfinishedPhotos: z.number().int().min(0).max(MAX_PRODUCT_IMAGES).catch(0),
  options: optionsSchema.catch(DEFAULTS),
});

const DRAFTS_PREFIX = "aivora.create-drafts.v2:";
/// 一个账号最多留这么多份：再多，最久没动的让位
const KEEP_DRAFTS = 12;

/** 存着的一格：一本「名字 → 带时间的一条」的小册子。读的时候顺手丢掉过期的、读不懂的。 */
function readBook<Entry extends { savedAt: number }>(
  storage: DeviceStorage,
  key: string,
  schema: z.ZodType<Entry, z.ZodTypeDef, unknown>,
  now: number,
): Record<string, Entry> {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const book: Record<string, Entry> = {};
    for (const [name, value] of Object.entries(raw)) {
      const parsed = schema.safeParse(value);
      if (parsed.success && now - parsed.data.savedAt <= UNFINISHED_KEPT_MS) book[name] = parsed.data;
    }
    return book;
  } catch {
    // 存储不可用或内容坏了：当作什么都没存
    return {};
  }
}

function writeBook<Entry extends { savedAt: number }>(storage: DeviceStorage, key: string, book: Record<string, Entry>, keep: number): void {
  const newest = Object.entries(book).sort(([, a], [, b]) => b.savedAt - a.savedAt).slice(0, keep);
  try {
    if (newest.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // 存储不可用（无痕模式、写满了）：这一次没留下，页面照常用
  }
}

/**
 * 2027-01 之前的版本每个账号只有一份草稿，存在另一格里。发布那天所有人都要重新登录，写到一半的人回来得接得上：
 * 接一次，旧的那一格不管接没接上都拿掉。已经写成脚本的那份不接（脚本在服务端等着）；
 * 机器任务的那份只回它自己的入口，别的入口的都可以回到空白页（旧版本的规矩）。
 * 2027-01-20 之后旧草稿都过了两周：这一段和它的测试可以删。
 */
const OLD_DRAFT_PREFIX = "aivora.create-draft.v1:";
const oldDraftSchema = draftSchema.extend({ origin: z.string().min(1), roundId: z.string().nullable().catch(null) });

function takeOldDraft(storage: DeviceStorage, userId: string, origin: string, now: number): CreateDraft | null {
  try {
    const raw = storage.getItem(OLD_DRAFT_PREFIX + userId);
    if (raw === null) return null;
    storage.removeItem(OLD_DRAFT_PREFIX + userId);
    const { origin: from, roundId, ...draft } = oldDraftSchema.parse(JSON.parse(raw));
    const here = from === origin || (origin === "blank" && !from.startsWith("machine:"));
    return here && roundId === null && now - draft.savedAt <= UNFINISHED_KEPT_MS ? draft : null;
  } catch {
    // 存储不可用或内容坏了：当作没有
    return null;
  }
}

/** 这个入口的草稿；没有、过期了 → null。别的入口的草稿不拿来用。 */
export function loadCreateDraft(storage: DeviceStorage, userId: string, origin: string, now = Date.now()): CreateDraft | null {
  const book = readBook(storage, DRAFTS_PREFIX + userId, draftSchema, now);
  const old = takeOldDraft(storage, userId, origin, now);
  if (old && !book[origin]) {
    book[origin] = old;
    writeBook(storage, DRAFTS_PREFIX + userId, book, KEEP_DRAFTS);
  }
  return book[origin] ?? null;
}

/** 没写字也没有照片就不留：光有几个选项，下次打开不值得说一句「已恢复」。每次存之前先读，别的标签页刚存的那几份才不会丢。 */
export function saveCreateDraft(
  storage: DeviceStorage,
  userId: string,
  origin: string,
  content: CreateDraftContent,
  now = Date.now(),
): void {
  const book = readBook(storage, DRAFTS_PREFIX + userId, draftSchema, now);
  if (!content.prompt.trim() && content.photos.length === 0 && content.unfinishedPhotos === 0) delete book[origin];
  else book[origin] = { ...content, savedAt: now };
  writeBook(storage, DRAFTS_PREFIX + userId, book, KEEP_DRAFTS);
}

export function clearCreateDraft(storage: DeviceStorage, userId: string, origin: string, now = Date.now()): void {
  const book = readBook(storage, DRAFTS_PREFIX + userId, draftSchema, now);
  delete book[origin];
  writeBook(storage, DRAFTS_PREFIX + userId, book, KEEP_DRAFTS);
}

/** 画面上加什么：那十样，外加选了哪个品牌。 */
const finishingSchema: z.ZodType<FinishingValue, z.ZodTypeDef, unknown> = z.object({
  captionsEnabled: z.boolean(),
  captionStyle: z.enum(["word_by_word", "karaoke", "plain"]),
  captionPosition: z.enum(["top", "center", "bottom"]),
  cornerLogo: z.boolean(),
  signoffEnabled: z.boolean(),
  signoffBrand: z.string().max(200),
  signoffCta: z.string().max(200),
  signoffLogo: z.boolean(),
  brandId: z.string().max(64).optional(),
  logoAssetId: z.string().max(64).optional(),
  aiLabel: z.boolean(),
  platform: z.literal("douyin").nullable(),
});

export function finishingOf(options: FinishingValue): FinishingValue {
  return {
    captionsEnabled: options.captionsEnabled,
    captionStyle: options.captionStyle,
    captionPosition: options.captionPosition,
    cornerLogo: options.cornerLogo,
    signoffEnabled: options.signoffEnabled,
    signoffBrand: options.signoffBrand,
    signoffCta: options.signoffCta,
    signoffLogo: options.signoffLogo,
    ...(options.brandId ? { brandId: options.brandId } : {}),
    ...(options.logoAssetId ? { logoAssetId: options.logoAssetId } : {}),
    aiLabel: options.aiLabel,
    platform: options.platform,
  };
}

/** 一份脚本上商家自己定的：挑了第几张开场画面（按序号，重画后帧 id 会换）、画面上加什么。 */
export interface ScriptChoices {
  pickedOrdinal: number | null;
  finishing: FinishingValue;
}

const scriptChoicesSchema = z.object({
  savedAt: z.number().finite(),
  pickedOrdinal: z.number().int().min(0).max(8).nullable().catch(null),
  finishing: finishingSchema,
});

const SCRIPT_CHOICES_PREFIX = "aivora.script-choices.v1:";
const KEEP_SCRIPTS = 20;

export function loadScriptChoices(storage: DeviceStorage, userId: string, runId: string, now = Date.now()): ScriptChoices | null {
  return readBook(storage, SCRIPT_CHOICES_PREFIX + userId, scriptChoicesSchema, now)[runId] ?? null;
}

/** `choices` 为 null：这份脚本用完了（拿去出片、放弃了），不再留。 */
export function saveScriptChoices(
  storage: DeviceStorage,
  userId: string,
  runId: string,
  choices: ScriptChoices | null,
  now = Date.now(),
): void {
  const book = readBook(storage, SCRIPT_CHOICES_PREFIX + userId, scriptChoicesSchema, now);
  if (choices) book[runId] = { ...choices, savedAt: now };
  else delete book[runId];
  writeBook(storage, SCRIPT_CHOICES_PREFIX + userId, book, KEEP_SCRIPTS);
}

/** 上一条片定下的：口播语言、时长、画幅、画面上加什么。下一条从它开始。 */
export interface LastChoices {
  spokenLanguage: SpokenLanguage;
  durationSec: 15 | 30;
  aspectRatio: AspectRatio;
  finishing: FinishingValue;
}

const lastChoicesSchema: z.ZodType<LastChoices, z.ZodTypeDef, unknown> = z.object({
  spokenLanguage: z.enum(SPOKEN_LANGUAGES),
  durationSec: z.union([z.literal(15), z.literal(30)]),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]),
  finishing: finishingSchema,
});

const LAST_CHOICES_PREFIX = "aivora.last-choices.v1:";

export function loadLastChoices(storage: DeviceStorage, userId: string): LastChoices | null {
  try {
    const parsed = lastChoicesSchema.safeParse(JSON.parse(storage.getItem(LAST_CHOICES_PREFIX + userId) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveLastChoices(storage: DeviceStorage, userId: string, choices: LastChoices): void {
  try {
    storage.setItem(LAST_CHOICES_PREFIX + userId, JSON.stringify(choices));
  } catch {
    // 同上
  }
}

/** 地址里的台词语言：只认这三个写法，一个字不差；别的一律当没写。 */
export function knownSpokenLanguage(value: unknown): SpokenLanguage | null {
  return SPOKEN_LANGUAGES.find((language) => language === value) ?? null;
}
