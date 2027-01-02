/**
 * Phase 5 — Zod runtime validation for unified video-generation pipeline.
 *
 * 与 src/types/video-generation.ts 的 TS 类型一一对应；用于 API 路由的 body validation，
 * 以及后期设置（postProduction）的校验。DirectorPlan 自己的 zod 在 src/lib/schemas/director-plan.ts。
 */

import { signoffSettingsSchema } from "@/lib/video-generation/brand-signoff";
import { z } from "zod";
import { BGM_TRACK_IDS } from "@/lib/video-generation/bgm-catalog";
import type { VoiceoverDrive } from "@/types/video-generation";

export const supportedDurationSchema = z.union([
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);

export const userTypeSchema = z.enum(["business", "personal", "platform"]);

export const targetPlatformSchema = z.enum([
  "tiktok",
  "instagram_reels",
  "youtube_shorts",
  "generic_vertical",
  /// 抖音（2026-11-09）：字幕让开底部约 20% 与右侧按钮列，成片烧入常驻「AI生成」角标
  "douyin",
]);

export const aspectRatioSchema = z.enum(["9:16", "16:9", "1:1"]);

export const brandEndingModeSchema = z.enum([
  "auto_end_card",
  "uploaded_clip",
  "none",
]);

export const assetRoleSchema = z.enum([
  "product_image",
  "reference_image",
  "logo",
  "person",
  "intro_clip",
  "outro_clip",
  "ad_clip",
  "store_clip",
  "product_demo_clip",
  "logo_animation",
  "existing_commercial",
  "unknown",
]);

/**
 * 分类器从不推断出 person（主播参考图只能由用户显式指定）：新建请求里客户端传 inferredRole=person 一律拒绝，
 * 免得绕过 STORYBOARD_PERSON_REFS 的门（文字锚按 userAssignedRole ?? inferredRole 判断）。
 */
export const inferredAssetRoleSchema = assetRoleSchema.exclude(["person"]);

/** New task input: identity and annotations only; URL/MIME/dimensions are server-resolved. */
export const ownedCreationAssetSchema = z
  .object({
    assetId: z.string().min(1),
    inferredRole: inferredAssetRoleSchema,
    roleConfidence: z.number().min(0).max(1),
    fileName: z.string().min(1),
    durationSeconds: z.number().nonnegative().nullable().optional(),
    userAssignedRole: assetRoleSchema.nullable().optional(),
    suggestedUse: z.string().nullable().optional(),
    warnings: z.array(z.string()).optional(),
  })
  .strict();

export const brandKitSchema = z.object({
  brandName: z.string().nullable().optional(),
  slogan: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  primaryColor: z.string().nullable().optional(),
  voice: z.string().nullable().optional(),
  logoUrl: z.string().url().nullable().optional(),
});

/** New creation input cannot provide a fetchable logo URL; logos are owned attachments. */
export const ownedBrandKitSchema = brandKitSchema
  .omit({ logoUrl: true })
  .strict();

export const VOICEOVER_DRIVES = ["native", "tts_lipsync", "audio_reference"] as const satisfies readonly VoiceoverDrive[];

export const voiceoverSettingsSchema = z
  .object({
    enabled: z.boolean(),
    voiceId: z.string().trim().min(1).max(80),
    language: z.string().trim().min(2).max(20),
    script: z.string().max(2_000),
    /// 不用 .default("native")：缺省时保持缺省，旧快照与幂等哈希逐字节不变；读取方按 native 处理。
    drive: z.enum(VOICEOVER_DRIVES).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.enabled && !value.script.trim()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["script"],
        message: "Enabled voiceover requires a script",
      });
    }
  });

export const bgmSettingsSchema = z
  .object({
    trackId: z.enum(BGM_TRACK_IDS),
    volume: z.number().min(0).max(0.35),
  })
  .strict();

export const audioSettingsSchema = z
  .object({
    voiceover: voiceoverSettingsSchema.optional(),
    bgm: bgmSettingsSchema.optional(),
  })
  .strict();

export const captionSettingsSchema = z
  .object({
    enabled: z.boolean(),
    style: z.enum(["word_by_word", "karaoke", "plain"]),
    language: z.string().trim().min(2).max(20),
    position: z.enum(["top", "center", "bottom"]),
    exportSrt: z.boolean(),
  })
  .strict();

/**
 * 角上和片尾用哪一张 Logo：商家选的那个品牌的 Logo 素材。只收素材的编号，图由服务端按这条片的主人去取
 *（不是他的就拒绝）。没有这一项的请求和旧快照，用他当时默认的那个品牌的。
 */
export const logoAssetIdSchema = z.string().min(1).max(64);

export const unifiedVideoGenerationRequestSchema = z.object({
  userType: userTypeSchema,
  rawPrompt: z.string().min(1).max(4000),
  attachments: z.array(ownedCreationAssetSchema).max(20),
  selectedDuration: supportedDurationSchema,
  selectedAspectRatio: aspectRatioSchema,
  selectedBrandEndingMode: brandEndingModeSchema,
  cta: z.string().max(500).nullable().optional(),
  platform: targetPlatformSchema.nullable().optional(),
  brandKit: ownedBrandKitSchema.nullable().optional(),
  language: z.string().max(20).nullable().optional(),
  /// 风格卡 ID（DIRECTOR_STYLES，director-line-policy.ts）
  styleTemplateId: z.string().max(60).nullable().optional(),
  audio: audioSettingsSchema.optional(),
  captions: captionSettingsSchema.optional(),
  /// 片尾落款：创作时就勾上的，随方案进后期快照，成片合成时直接烧（不用等成片出来再重拼）
  signoff: signoffSettingsSchema.optional(),
  /// 右上角 Logo：只是一个开关，图片由服务端按成片主人取（客户端传不了图片地址）
  cornerLogo: z.boolean().optional(),
  logoAssetId: logoAssetIdSchema.optional(),
  /// 「AI 生成」角标：只是一个开关，字由服务端按片子的语言写
  aiLabel: z.boolean().optional(),
});

export type UnifiedVideoGenerationRequestInput = z.infer<
  typeof unifiedVideoGenerationRequestSchema
>;

export const postProductionPlanSchema = z.object({
  audio: z.object({
    voiceover: voiceoverSettingsSchema,
    bgm: bgmSettingsSchema,
    /// 导演线路的片自带模型原生配的音乐：后期不混曲库
    nativeMusic: z.boolean().optional(),
  }),
  captions: captionSettingsSchema,
  /// 片尾落款：可选；旧快照 / 没勾的成片没有这个键
  signoff: signoffSettingsSchema.optional(),
  /// 右上角 Logo：可选；旧快照 / 没勾的成片没有这个键
  cornerLogo: z.boolean().optional(),
  logoAssetId: logoAssetIdSchema.optional(),
  /// 「AI 生成」角标：可选；旧快照 / 没勾的成片没有这个键
  aiLabel: z.boolean().optional(),
});

/**
 * 单文件分类请求 schema（POST /api/video-generation/classify-asset）。
 * 比 UploadedAsset 简化，只需要够分类器推断的最小字段。
 */
export const classifyAssetRequestSchema = z.object({
  url: z.string().url(),
  mimeType: z.string().min(1),
  fileName: z.string().min(1),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  durationSeconds: z.number().nonnegative().nullable().optional(),
  fileSizeBytes: z.number().int().nonnegative().nullable().optional(),
});
