import type { CreateOptions } from "@/lib/create/create-draft";
import type { WorkspaceBrandPackageView } from "@/lib/services/workspace-brand-package-service";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { toOwnedCreationRequest } from "@/types/video-generation";
import type { OwnedUnifiedVideoGenerationRequest, UploadedAsset } from "@/types/video-generation";

/**
 * 创作页填的东西 → 两次提交的请求体：先写脚本出画面，再提交出片。
 *
 * 同样的内容每次拼出来都逐字一样——请求体本身就是幂等指纹，断线重交靠它认出是同一次。
 * 客户端安全：纯函数，服务端模块只引类型。
 */
export interface CreationContent {
  prompt: string;
  photos: readonly UploadedAsset[];
  options: CreateOptions;
  /** 台词用哪种语言念：商家选的，没选过就是按描述猜的那个（界面上一直亮着） */
  spokenLanguage: SpokenLanguage;
}

const MAX_ATTACHMENTS = 20;

/** 片尾落款开着、而且有品牌名，才算数。 */
function activeSignoff({ options }: CreationContent): { brandName: string; cta: string | null } | null {
  const brandName = options.signoffBrand.trim();
  return options.signoffEnabled && brandName ? { brandName, cta: options.signoffCta.trim() || null } : null;
}

/** 写脚本、出开场画面。没选的项就不带：和以前的请求一模一样。 */
export function storyboardRequestBody(content: CreationContent, machineTaskId: string | null) {
  const { options } = content;
  const narration = options.voiceoverScript.trim();
  const signoff = activeSignoff(content);
  return {
    prompt: content.prompt.trim(),
    durationSec: options.durationSec,
    aspectRatio: options.aspectRatio,
    sourceAssetIds: content.photos.map((photo) => photo.assetId ?? photo.id),
    approvalPolicy: "MANUAL" as const,
    purpose: "single-video-storyboard",
    styleTemplateId: options.styleTemplateId,
    spokenLanguage: content.spokenLanguage,
    ...(options.openingAngle ? { openingAngle: options.openingAngle } : {}),
    /// 只有商家自己写的口播稿才交给 AI 照着排；没写就是空，AI 按商品自己写台词
    ...(narration ? { voiceoverScript: narration } : {}),
    /// 片尾要落品牌名：写手据此写最后一句，并保证品牌名不提前进画面
    ...(signoff ? { brandName: signoff.brandName, ...(signoff.cta ? { callToAction: signoff.cta } : {}) } : {}),
    ...(machineTaskId ? { machineTaskId } : {}),
  };
}

/** 发到哪里：只有竖屏才分平台；发抖音的恒带「AI生成」。 */
export function postTarget(options: Pick<CreateOptions, "aspectRatio" | "platform" | "aiLabel">): {
  platform: "douyin" | null;
  aiLabel: boolean;
} {
  const platform = options.aspectRatio === "9:16" ? options.platform : null;
  return { platform, aiLabel: options.aiLabel || platform === "douyin" };
}

/**
 * 提交出片。台词以服务端存下来的镜头脚本为准；字幕、角标、落款这些收尾设置按提交这一刻的选择来。
 * `logoAssetId`：选定的那个品牌的 Logo（chosenLogo）——没有就不带 Logo 开关；服务端核对这张图是不是自己的。
 */
export function filmRequest(
  content: CreationContent,
  brand: { logoAssetId: string | null; endCardPackage: WorkspaceBrandPackageView | null },
): OwnedUnifiedVideoGenerationRequest {
  const { options, spokenLanguage: language } = content;
  const script = options.voiceoverScript.trim();
  const signoff = activeSignoff(content);
  const { platform, aiLabel } = postTarget(options);
  const cornerLogo = options.cornerLogo && brand.logoAssetId !== null;
  const signoffLogo = signoff !== null && options.signoffLogo && brand.logoAssetId !== null;
  return toOwnedCreationRequest({
    userType: "platform",
    rawPrompt: content.prompt.trim(),
    selectedDuration: options.durationSec,
    selectedAspectRatio: options.aspectRatio,
    platform,
    language,
    styleTemplateId: options.styleTemplateId,
    audio: {
      voiceover: { enabled: script.length > 0, voiceId: "warm-confident", language, script },
      bgm: { trackId: "none", volume: 0 },
    },
    captions: {
      enabled: options.captionsEnabled,
      style: options.captionStyle,
      language,
      position: options.captionPosition,
      exportSrt: options.exportSrt,
    },
    ...brandEnding(content.photos, brand.endCardPackage),
    ...(signoff
      ? { signoff: { enabled: true, ...signoff, ...(signoffLogo ? { logo: true } : {}) } }
      : {}),
    ...(cornerLogo ? { cornerLogo: true } : {}),
    ...((signoffLogo || cornerLogo) && brand.logoAssetId ? { logoAssetId: brand.logoAssetId } : {}),
    ...(aiLabel ? { aiLabel: true } : {}),
  });
}

/** 品牌尾卡（入口已下线，见 brand-end-card-policy）：没选品牌包 = 干净视频，只带商品照片。 */
function brandEnding(photos: readonly UploadedAsset[], brandPackage: WorkspaceBrandPackageView | null) {
  if (!brandPackage) {
    return { attachments: [...photos], selectedBrandEndingMode: "none" as const, cta: null, brandKit: null };
  }
  const packaged = (asset: WorkspaceBrandPackageView["logoAsset"], role: "logo" | "outro_clip" | "reference_image", name: string): UploadedAsset => ({
    id: asset.id,
    assetId: asset.id,
    type: role === "outro_clip" ? "VIDEO" : "IMAGE",
    inferredRole: role,
    roleConfidence: 1,
    url: asset.url,
    mimeType: asset.mimeType,
    fileName: `${brandPackage.name}-${name}`,
    width: asset.width,
    height: asset.height,
    durationSeconds: null,
    userAssignedRole: role,
    suggestedUse: null,
    warnings: [],
  });
  const endCard = brandPackage.endCardAsset;
  const endCardIsVideo = endCard?.mimeType.startsWith("video/") ?? false;
  const packageAssets = [
    packaged(brandPackage.logoAsset, "logo", "logo"),
    ...(endCard ? [packaged(endCard, endCardIsVideo ? "outro_clip" : "reference_image", "end-card")] : []),
  ];
  const kept = photos.slice(0, MAX_ATTACHMENTS - packageAssets.length);
  return {
    attachments: [...kept, ...packageAssets.filter((asset) => !kept.some((photo) => photo.id === asset.id))],
    selectedBrandEndingMode: endCardIsVideo ? ("uploaded_clip" as const) : ("auto_end_card" as const),
    cta: brandPackage.cta ?? null,
    brandKit: { brandName: brandPackage.brandName, slogan: brandPackage.slogan, website: brandPackage.website },
  };
}
