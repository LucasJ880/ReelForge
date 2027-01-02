/**
 * Phase 5 — Creative strategist.
 *
 * 输入：UnifiedVideoGenerationRequest + InputClassification
 * 输出：CreativeBrief（hook、narrative、target audience、selling points、CTA）
 *
 * 按商家原话抽，不调模型：只用来给订单起标题、过质量把关，片子怎么拍由导演写手的脚本定。
 */

import type {
  CreativeBrief,
  InputClassification,
  UnifiedVideoGenerationRequest,
} from "@/types/video-generation";

export interface BuildCreativeBriefArgs {
  request: UnifiedVideoGenerationRequest;
  classification: InputClassification;
}

export function heuristicBrief(args: BuildCreativeBriefArgs): CreativeBrief {
  const isBusiness = args.request.userType !== "personal";
  const hook = extractFirstSentence(args.request.rawPrompt);
  /// 不用上传文件名当产品名：上传后的文件名是 UUID（1025 真机验收里提示词出现过
  /// 「Concrete visual of 1232630b-….jpg in use」）。有品牌名用品牌名，否则泛称。
  const productHint = args.request.brandKit?.brandName?.trim() || "the product";

  const sellingPoints: string[] = isBusiness
    ? [
        `Concrete visual of ${productHint} in use`,
        "Authentic, not staged",
        "Mobile-first vertical framing",
      ]
    : [];

  return {
    hook: hook || "Open with the strongest visual moment.",
    narrative: args.request.rawPrompt || "Tell the story in 1-2 simple beats.",
    targetAudience: isBusiness
      ? "Buyers who care about practical results"
      : "Friends and casual viewers",
    corePainPoint: isBusiness
      ? "the everyday hassle this product solves"
      : "everyday moments worth sharing",
    emotionalAngle: isBusiness ? "Confidence and clarity" : "Authentic and fun",
    keySellingPoints: sellingPoints,
    cta: isBusiness ? args.request.cta ?? "Tap to learn more" : null,
    platformFit: `${args.classification.targetPlatform} ${args.request.selectedAspectRatio}`,
    recommendedDurationReason: `${args.request.selectedDuration}s fits the hook + payoff pattern.`,
    angleVariants: [],
  };
}

function extractFirstSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(.+?[.!?。！？])\s/);
  if (match) return match[1].trim();
  // No sentence boundary — first 120 chars
  return trimmed.slice(0, 120);
}
