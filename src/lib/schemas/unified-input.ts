/**
 * Phase 5 — Zod runtime validation for unified video-generation pipeline.
 *
 * 与 src/types/video-generation.ts 的 TS 类型一一对应；用于：
 *  - API 路由的 body validation
 *  - DB JSON 字段（VideoBrief.videoGenerationPlan）的反序列化校验
 *
 * 注意：DirectorPlan 自己的 zod 还在 src/lib/schemas/director-plan.ts 不动；
 * 这里只覆盖 unified 这一层（外层 plan + request + asset）。
 */

import { signoffSettingsSchema } from "@/lib/video-generation/brand-signoff";
import { z } from "zod";
import { BGM_TRACK_IDS } from "@/lib/video-generation/bgm-catalog";
import type { VoiceoverDrive } from "@/types/video-generation";

export const SUPPORTED_DURATIONS = [15, 30, 60] as const;
export const supportedDurationSchema = z.union([
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);

export const userTypeSchema = z.enum(["business", "personal", "platform"]);

export const generationModeSchema = z.enum([
  "text_to_video",
  "image_to_video",
  "mixed_assets_to_video",
  "text_to_video_ad",
  "image_to_video_ad",
  "mixed_assets_to_video_ad",
]);

export const videoGoalSchema = z.enum([
  "product_ad",
  "product_showcase",
  "ugc_style_ad",
  "lifestyle_ad",
  "promo_ad",
  "personal_creative",
  "personal_lifestyle",
  "personal_clip",
]);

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
 * 历史 plan 快照（uploadedAssetSchema）不受此限。
 */
export const inferredAssetRoleSchema = assetRoleSchema.exclude(["person"]);

export const uploadedAssetSchema = z.object({
  /** Server-owned ID for new creation requests; absent only on historical plans. */
  assetId: z.string().min(1).nullable().optional(),
  id: z.string().min(1),
  type: z.enum(["VIDEO", "IMAGE", "AUDIO"]),
  inferredRole: assetRoleSchema,
  roleConfidence: z.number().min(0).max(1),
  url: z.string().url(),
  mimeType: z.string().min(1),
  fileName: z.string().min(1),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  durationSeconds: z.number().nonnegative().nullable().optional(),
  userAssignedRole: assetRoleSchema.nullable().optional(),
  suggestedUse: z.string().nullable().optional(),
  warnings: z.array(z.string()).optional(),
});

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
    /// 不用 .default("native")：缺省时保持缺省，旧快照与批量幂等哈希逐字节不变；读取方按 native 处理。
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
  /// 风格模版 ID（style-templates.ts；2026-07 skill 模式对齐同行）
  styleTemplateId: z.string().max(60).nullable().optional(),
  /// 一致性锁 ID 列表（可叠加）
  consistencyLockIds: z.array(z.string().max(60)).max(8).nullable().optional(),
  audio: audioSettingsSchema.optional(),
  captions: captionSettingsSchema.optional(),
  /// 片尾落款：创作时就勾上的，随方案进后期快照，成片合成时直接烧（不用等成片出来再重拼）
  signoff: signoffSettingsSchema.optional(),
  /// 右上角 Logo：只是一个开关，图片由服务端按成片主人取（客户端传不了图片地址）
  cornerLogo: z.boolean().optional(),
  /// 「AI 生成」角标：只是一个开关，字由服务端按片子的语言写
  aiLabel: z.boolean().optional(),
  advancedOptions: z.record(z.string(), z.unknown()).nullable().optional(),
  deliveryOrderId: z.string().nullable().optional(),
});

export type UnifiedVideoGenerationRequestInput = z.infer<
  typeof unifiedVideoGenerationRequestSchema
>;

export const inputClassificationSchema = z.object({
  userType: userTypeSchema,
  generationMode: generationModeSchema,
  videoGoal: videoGoalSchema,
  targetPlatform: targetPlatformSchema,
  needsCTA: z.boolean(),
  needsBrandPackaging: z.boolean(),
  needsUserClipInsertion: z.boolean(),
  confidence: z.number().min(0).max(1),
  missingFields: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const creativeBriefSchema = z.object({
  hook: z.string().min(1),
  narrative: z.string().min(1),
  targetAudience: z.string().min(1),
  corePainPoint: z.string().min(1),
  emotionalAngle: z.string().min(1),
  keySellingPoints: z.array(z.string()),
  cta: z.string().nullable().optional(),
  platformFit: z.string().min(1),
  recommendedDurationReason: z.string().min(1),
  angleVariants: z.array(
    z.object({
      title: z.string(),
      hook: z.string(),
      angle: z.string(),
    }),
  ),
});

export const segmentTypeSchema = z.enum([
  "ai_generated_clip",
  "uploaded_clip",
  "brand_end_card",
  "cta_card",
]);

export const segmentRoleSchema = z.enum([
  "hook",
  "intro",
  "demo",
  "lifestyle",
  "benefit",
  "cta",
  "outro",
]);

export const videoSegmentSchema = z.object({
  id: z.string(),
  order: z.number().int().nonnegative(),
  type: segmentTypeSchema,
  role: segmentRoleSchema,
  durationSeconds: z.number().positive(),
  purpose: z.string(),
  prompt: z.string().nullable().optional(),
  negativePrompt: z.string().nullable().optional(),
  sourceAssetIds: z.array(z.string()),
  uploadedAssetId: z.string().nullable().optional(),
  cameraDirection: z.string().nullable().optional(),
  visualDirection: z.string().nullable().optional(),
  outputSpec: z.object({
    aspectRatio: aspectRatioSchema,
    resolution: z.string(),
  }),
});

export const brandRenderStrategySchema = z.enum([
  "render_ffmpeg_overlay",
  "use_uploaded_clip",
  "no_end_card",
]);

export const brandPackagingPlanSchema = z.object({
  mode: brandEndingModeSchema,
  logoAssetId: z.string().nullable().optional(),
  endCardDurationSeconds: z.number().nonnegative(),
  cta: z.string().nullable().optional(),
  brandName: z.string().nullable().optional(),
  slogan: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  uploadedEndingClipAssetId: z.string().nullable().optional(),
  renderStrategy: brandRenderStrategySchema,
  warnings: z.array(z.string()),
});

export const clipPositionSchema = z.enum([
  "beginning",
  "middle",
  "before_cta",
  "end",
]);

export const clipPlacementDecisionSchema = z.object({
  uploadedAssetId: z.string(),
  role: assetRoleSchema,
  position: clipPositionSchema,
  targetSegmentOrder: z.number().int().nonnegative(),
  replacesAISegment: z.boolean(),
});

export const clipPlacementPlanSchema = z.object({
  decisions: z.array(clipPlacementDecisionSchema),
  warnings: z.array(z.string()),
});

export const assemblyClipSchema = z.object({
  segmentOrder: z.number().int().nonnegative(),
  sourceType: segmentTypeSchema,
  sourceVideoJobId: z.string().nullable().optional(),
  uploadedAssetId: z.string().nullable().optional(),
  fromSec: z.number().nonnegative(),
  toSec: z.number().nonnegative(),
  normalize: z.boolean(),
});

export const assemblyPlanSchema = z.object({
  targetResolution: z.string(),
  aspectRatio: aspectRatioSchema,
  fps: z.number().int().positive(),
  outputCodec: z.literal("h264_aac_mp4"),
  clips: z.array(assemblyClipSchema),
  transitions: z.array(z.enum(["cut", "match_cut", "fade"])),
  finalDurationSeconds: z.number().positive(),
  normalizationPlan: z.string(),
});

export const qualityIssueSchema = z.object({
  severity: z.enum(["blocker", "warning", "suggestion"]),
  code: z.string(),
  message: z.string(),
  segmentOrder: z.number().int().nonnegative().nullable().optional(),
  assetId: z.string().nullable().optional(),
});

export const qualityReviewSchema = z.object({
  score: z.number().min(0).max(100),
  blockers: z.array(qualityIssueSchema),
  warnings: z.array(qualityIssueSchema),
  suggestions: z.array(qualityIssueSchema),
  canDispatch: z.boolean(),
});

export const planningDegradationSchema = z.object({
  stage: z.enum([
    "creative_brief",
    "visual_reference",
    "consistency_bible",
    "segment_prompts",
    "shot_cards",
    "story_english",
    "presenter_reference",
    "frame_prompt",
  ]),
  reason: z.string(),
  fallback: z.enum([
    "heuristic_brief",
    "no_visual_analysis",
    "heuristic_bible",
    "heuristic_segment_prompts",
    "template_beats",
  ]),
});

export const planPreviewSchema = z.object({
  summary: z.string(),
  breakdown: z.object({
    aiClipCount: z.number().int().nonnegative(),
    uploadedClipCount: z.number().int().nonnegative(),
    hasBrandEndCard: z.boolean(),
    finalDurationSec: z.number().positive(),
    aspectRatio: aspectRatioSchema,
  }),
});

/** 跨镜头一致性圣经（2026-07 质量对齐新增；旧 plan 缺省兼容） */
export const consistencyBibleSchema = z.object({
  characterProfile: z.string(),
  environmentProfile: z.string(),
  productDescription: z.string(),
  lightingArc: z.array(z.string()),
  voiceProfile: z.string().nullable(),
  styleKeywords: z.string(),
});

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
  /// 「AI 生成」角标：可选；旧快照 / 没勾的成片没有这个键
  aiLabel: z.boolean().optional(),
});

/**
 * 批次级后期设置：口播 / BGM / 字幕，整批统一。
 *
 * 形状与单条完全一致（复用 postProductionPlanSchema），语义上是「一次投放共用一套后期」：
 * 同一产品、同一模板的一批广告本就是同一段口播配不同画面，这也是真实投放的常规做法，
 * 且脚本由用户一次写定 —— 无即兴生成，符合 INV-B1 的确定性要求。
 */
export const batchPostProductionSchema = postProductionPlanSchema;

export type BatchPostProductionInput = z.infer<typeof batchPostProductionSchema>;

export const videoGenerationPlanSchema = z.object({
  id: z.string(),
  inputClassification: inputClassificationSchema,
  classifiedAssets: z.array(uploadedAssetSchema),
  creativeBrief: creativeBriefSchema,
  consistencyBible: consistencyBibleSchema.nullable().optional(),
  segments: z.array(videoSegmentSchema),
  seedancePrompts: z.array(
    z.object({
      segmentOrder: z.number().int().nonnegative(),
      prompt: z.string(),
      negativePrompt: z.string(),
      referenceImageUrls: z.array(z.string().url()),
    }),
  ),
  brandPackagingPlan: brandPackagingPlanSchema,
  clipPlacementPlan: clipPlacementPlanSchema,
  assemblyPlan: assemblyPlanSchema,
  postProduction: postProductionPlanSchema.nullable().optional(),
  qualityReview: qualityReviewSchema,
  planPreview: planPreviewSchema,
  planningDegradations: z.array(planningDegradationSchema).optional(),
  createdAt: z.string(),
});

export type VideoGenerationPlanParsed = z.infer<typeof videoGenerationPlanSchema>;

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

export type ClassifyAssetRequest = z.infer<typeof classifyAssetRequestSchema>;
