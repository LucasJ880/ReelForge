/**
 * Phase 5 — Generation Supervisor.
 *
 * 唯一对外入口：buildPlan(request, { director }) → VideoGenerationPlan
 *
 * 编排（按顺序）：
 *   1. ensureClassified     → 把 attachments 跑一遍 asset-classifier 拿 inferredRole（若 UI 已分类则跳过）
 *   2. classifyInput        → InputClassification；heuristicBrief → CreativeBrief（按商家原话抽）
 *   3. buildBrandPackaging  → BrandPackagingPlan
 *   4. buildClipPlacement   → ClipPlacementPlan
 *   5. planUnifiedSegments  → UnifiedSegmentSlot[]
 *   5.5 heuristicBible      → ConsistencyBible
 *   6. buildVideoSegments   → VideoSegment[]；AI 段的提示词整段换成导演脚本拼出来的那一份
 *   7. buildAssemblyPlan    → AssemblyPlan
 *   8. buildQualityReview   → QualityReview
 *   9. buildPlanPreview     → PlanPreview
 *
 * 无副作用：不写 DB，不调任何模型。片子怎么拍在写故事板那一步已经由导演写手写完了，
 * 这里只把它和商家的设置拼成方案记录（派发、合成、成品库都在读）。dispatch 阶段在 API 路由层完成。
 */

import { signoffActive } from "@/lib/video-generation/brand-signoff";
import { randomUUID } from "node:crypto";
import { classifyInput } from "@/lib/video-generation/input-classifier";
import { classifyAsset } from "@/lib/video-generation/asset-classifier";
import { heuristicBrief } from "@/lib/video-generation/creative-strategist";
import { directorCaptionScript, directorVideoPrompt } from "@/lib/video-generation/director-line";
import { directorSpokenLanguage, type DirectorJob } from "@/lib/video-generation/director-plan";
import { heuristicBible } from "@/lib/video-generation/consistency-bible";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { buildBrandPackagingPlan } from "@/lib/video-generation/brand-packaging";
import { buildClipPlacementPlan } from "@/lib/video-generation/clip-placement-planner";
import { planUnifiedSegments } from "@/lib/video-generation/segment-planner-adapter";
import { buildVideoSegments } from "@/lib/video-generation/prompt-intelligence";
import { buildAssemblyPlan } from "@/lib/video-generation/video-assembly-plan";
import { buildQualityReview } from "@/lib/video-generation/quality-reviewer";
import { buildPlanPreview } from "@/lib/video-generation/plan-preview";
import { resolveClientLockProfile } from "@/lib/video-generation/client-lock-profiles";
import {
  type UnifiedVideoGenerationRequest,
  type VideoGenerationPlan,
  type UploadedAsset,
  type PostProductionPlan,
} from "@/types/video-generation";

export function normalizePostProductionSettings(
  request: UnifiedVideoGenerationRequest,
): PostProductionPlan {
  const language = request.language?.trim() || "en-CA";
  const voiceover = request.audio?.voiceover;
  const bgm = request.audio?.bgm;
  const captions = request.captions;
  return {
    audio: {
      voiceover: {
        enabled: voiceover?.enabled ?? false,
        voiceId: voiceover?.voiceId.trim() || "warm-confident",
        language: voiceover?.language.trim() || language,
        script: voiceover?.script ?? "",
        /// 只透传；该线路做不做得到由派发入口的能力闸判断。
        drive: voiceover?.drive ?? "native",
      },
      bgm: {
        trackId: bgm?.trackId ?? "none",
        volume:
          /// 选了任何一首曲子都按同一上限压音量（原来只认最早的那一首，新曲库会被悄悄静音）
          bgm && bgm.trackId !== "none"
            ? Math.min(0.35, Math.max(0, bgm.volume))
            : 0,
      },
    },
    captions: {
      enabled: captions?.enabled ?? false,
      style: captions?.style ?? "word_by_word",
      language: captions?.language.trim() || language,
      position: captions?.position ?? "bottom",
      exportSrt: captions?.exportSrt ?? false,
    },
    /// 片尾落款：开着且有品牌名才进快照；没勾的成片快照里不多这个键（与之前逐字节一致）
    ...(signoffActive(request.signoff)
      ? {
          signoff: {
            enabled: true,
            brandName: request.signoff.brandName.trim(),
            cta: request.signoff.cta?.trim() || null,
            ...(request.signoff.logo ? { logo: true } : {}),
          },
        }
      : {}),
    /// 右上角 Logo：勾了才进快照（没勾的成片快照里不多这个键）
    ...(request.cornerLogo === true ? { cornerLogo: true } : {}),
    ...pinnedLogo(request),
    ...(request.aiLabel === true ? { aiLabel: true } : {}),
  };
}

/** 点了名的 Logo 只在真要带 Logo 时进快照：没带 Logo 的片，快照和以前逐字一样。 */
function pinnedLogo(request: UnifiedVideoGenerationRequest): { logoAssetId?: string } {
  const carriesLogo = request.cornerLogo === true || (signoffActive(request.signoff) && request.signoff.logo === true);
  return carriesLogo && request.logoAssetId ? { logoAssetId: request.logoAssetId } : {};
}

/**
 * 主入口。
 *
 * @param request 前端表单提交
 * @returns 完整的 VideoGenerationPlan（无副作用）
 */
export async function buildPlan(
  request: UnifiedVideoGenerationRequest,
  options: {
    /// 这轮故事板带着的镜头脚本（导演线路是唯一的出片方式，2026-11-17）。方案不调模型——脚本已经把片子写完了：
    /// 整条片是一个 AI 段，段提示词就是脚本拼出来的出片提示词；口播稿取脚本里的台词（字幕烧的就是它）。
    director: { job: DirectorJob };
  },
): Promise<VideoGenerationPlan> {
  const director = options.director;
  const spokenLanguage = directorSpokenLanguage(director.job);
  const postProduction = withDirectorVoiceover(normalizePostProductionSettings(request), director.job, spokenLanguage);
  /// 1. Ensure assets are classified. UI 大概率已经跑过 /api/video-generation/classify-asset；
  /// 但兜底再跑一次，保证 inferredRole 一定有合理值。
  const classifiedAssets = ensureClassified(request.attachments ?? []);

  const classification = classifyInput({ ...request, attachments: classifiedAssets });

  /// 2. 简报按商家原话抽（只用来给订单起标题、过质量把关），不调模型、不看图——片子怎么拍脚本已经写完了
  const creativeBrief = heuristicBrief({
    request: { ...request, attachments: classifiedAssets },
    classification,
  });

  /// 3. Brand packaging
  const brandPackagingPlan = buildBrandPackagingPlan({
    request: { ...request, attachments: classifiedAssets },
    classification,
    classifiedAssets,
  });

  /// 4. Clip placement
  const clipPlacementPlan = buildClipPlacementPlan({
    classifiedAssets,
    classification,
    targetDurationSec: request.selectedDuration,
    hasBrandEndCard:
      brandPackagingPlan.mode !== "none" &&
      brandPackagingPlan.endCardDurationSeconds > 0 &&
      brandPackagingPlan.renderStrategy !== "use_uploaded_clip",
  });

  /// 5. Unified segment slots
  const segmentSlots = planUnifiedSegments({
    targetDurationSec: request.selectedDuration,
    clipPlacement: clipPlacementPlan,
    brandPackaging: brandPackagingPlan,
  });

  /// 5.5 Consistency bible（跨镜头一致性锚：角色/场景/产品/光线弧）。确定性，不调模型。
  const aiSlotCount = segmentSlots.filter((s) => s.source === "ai").length;
  const consistencyBible = heuristicBible({
    creativeBrief,
    classifiedAssets,
    aiSegmentCount: Math.max(1, aiSlotCount),
    language: spokenLanguage,
  });

  /// 6. Per-segment prompts → VideoSegment[]（模板镜头表，不调模型）
  const segments = await buildVideoSegments({
    creativeBrief,
    segmentSlots,
    classifiedAssets,
    aspectRatio: request.selectedAspectRatio,
    consistencyBible,
    language: spokenLanguage,
    voiceover: postProduction.audio.voiceover,
  });
  /// AI 段的提示词整段换成脚本拼出来的那一份（全程用正面描述，不带负面提示词）
  const videoPrompt = directorVideoPrompt(director.job);
  for (const segment of segments) {
    if (segment.type !== "ai_generated_clip") continue;
    segment.prompt = videoPrompt;
    segment.negativePrompt = "";
  }

  /// 7. Assembly plan
  const assemblyPlan = buildAssemblyPlan({
    segments,
    brandPackaging: brandPackagingPlan,
    aspectRatio: request.selectedAspectRatio,
  });

  /// 8. Quality review (SunnyShutter locks only when brand/client matches)
  const clientLockProfileId = resolveClientLockProfile({
    brandName: brandPackagingPlan.brandName ?? request.brandKit?.brandName,
  });
  const qualityReview = buildQualityReview({
    classification,
    classifiedAssets,
    brandPackaging: brandPackagingPlan,
    segments,
    creativeBrief,
    clientLockProfileId,
  });

  /// 9. Plan preview
  const planPreview = buildPlanPreview({
    segments,
    brandPackaging: brandPackagingPlan,
    assemblyPlan,
    aspectRatio: request.selectedAspectRatio,
    userType: request.userType,
  });

  /// 10. Seedance prompts snapshot (used at dispatch time to populate VideoJob prompts)
  const seedancePrompts = segments
    .filter((s) => s.type === "ai_generated_clip" && s.prompt)
    .map((s) => ({
      segmentOrder: s.order,
      prompt: s.prompt ?? "",
      negativePrompt: s.negativePrompt ?? "",
      referenceImageUrls: classifiedAssets
        .filter((a) => s.sourceAssetIds.includes(a.id))
        .map((a) => a.url),
    }));

  return {
    id: randomUUID(),
    inputClassification: classification,
    classifiedAssets,
    creativeBrief,
    consistencyBible,
    segments,
    seedancePrompts,
    brandPackagingPlan,
    clipPlacementPlan,
    assemblyPlan,
    postProduction,
    qualityReview,
    planPreview,
    /// 方案不调模型，没有哪一步会退回兜底；这一项留着是方案记录的格式
    planningDegradations: [],
    createdAt: new Date().toISOString(),
  };
}

/**
 * 导演线路的后期设置：口播与配乐由出片模型原生给（脚本里写了声音和每句台词），所以口播一定开着，
 * 口播稿 = 脚本里的台词按先后连起来（字幕烧的就是它）。字幕开不开、配乐选没选、片尾落款照商家选的来。
 * 语言取脚本里存的那个（字幕断行、语音识别都看它），不看界面语言、也不从描述里猜。
 */
function withDirectorVoiceover(base: PostProductionPlan, job: DirectorJob, language: SpokenLanguage): PostProductionPlan {
  const script = directorCaptionScript(job);
  /// 配乐随片子一起出（脚本里写了 music）：曲库的曲子不再混进去，不然两段音乐叠在一起。
  /// 脚本里一句台词都没有（静物、沉浸声音这类风格）也一样：音轨仍是模型原生的，只是没有口播、没有字幕可烧。
  const nativeAudio = { bgm: { trackId: "none" as const, volume: 0 }, nativeMusic: true };
  if (!script) {
    return {
      ...base,
      audio: { ...nativeAudio, voiceover: { ...base.audio.voiceover, enabled: false, script: "" } },
    };
  }
  return {
    ...base,
    audio: {
      ...nativeAudio,
      voiceover: { ...base.audio.voiceover, enabled: true, language, script, drive: "native" },
    },
    captions: { ...base.captions, language },
  };
}

/** 给 attachments 补齐 inferredRole（如果还没分过类） */
function ensureClassified(assets: UploadedAsset[]): UploadedAsset[] {
  return assets.map((a) => {
    if (a.inferredRole && a.inferredRole !== "unknown") return a;
    const result = classifyAsset({
      url: a.url,
      mimeType: a.mimeType,
      fileName: a.fileName,
      width: a.width ?? null,
      height: a.height ?? null,
      durationSeconds: a.durationSeconds ?? null,
    });
    return {
      ...a,
      inferredRole: result.inferredRole,
      roleConfidence: result.roleConfidence,
      suggestedUse: a.suggestedUse ?? result.suggestedUse,
      warnings: [...(a.warnings ?? []), ...result.warnings],
    };
  });
}
