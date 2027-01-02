/**
 * Consistency Bible —— 跨镜头一致性锚点（确定性模板）。
 *
 * 把必须逐镜一致的东西（人物、场景、商品、光线、画风）写成一份设定，存进方案记录（consistencyBible）。
 * 不调模型。片子怎么拍以导演写手的镜头脚本为准，这份设定不进出片提示词。
 * 输出全英文，voiceProfile 记录口播语言。
 */

import { effectiveAssetRole } from "@/types/video-generation";
import { presenterReferenceAssets } from "@/lib/video-generation/storyboard-person-refs";
import type {
  ConsistencyBible,
  CreativeBrief,
  UploadedAsset,
} from "@/types/video-generation";

/// 有主播参考图时在具体人物描述后追加「与主播参考图同一人」。
const PRESENTER_HEURISTIC_SUFFIX =
  "Must be the exact person in the presenter reference photo — same face, hair, skin tone, build and age in every shot.";

export interface BuildConsistencyBibleArgs {
  creativeBrief: CreativeBrief;
  classifiedAssets: UploadedAsset[];
  /// AI 段数量（决定 lightingArc 长度）
  aiSegmentCount: number;
  /// 目标口播语言（如 "zh-CN" / "en-US"）
  language: string;
}

/** lightingArc 长度对齐 segment 数：不足则复用最后一条，超出则截断 */
function normalizeArc(arc: string[], count: number): string[] {
  const out = arc.slice(0, count);
  while (out.length < count) {
    out.push(out[out.length - 1] ?? "soft natural daylight");
  }
  return out;
}

/** 一致性设定（确定性，不调模型）。出方案与测试都走这一条。 */
export function heuristicBible(args: BuildConsistencyBibleArgs): ConsistencyBible {
  const langIsZh = args.language.toLowerCase().startsWith("zh");
  /// 有主播参考图（且开关放行）时，在具体人物描述后追加「与主播参考图同一人」；没有时保持现状。
  const presenterAnchored = presenterReferenceAssets(args.classifiedAssets).length > 0;
  const baseCharacter =
    "One woman in her late 20s, shoulder-length dark brown hair loosely tied, warm light-tan skin, oval face, wearing an oat-colored long-sleeve loungewear set, friendly relatable everyday vibe (not a model).";
  return {
    characterProfile: presenterAnchored ? `${baseCharacter} ${PRESENTER_HEURISTIC_SUFFIX}` : baseCharacter,
    environmentProfile:
      "A bright modern city apartment bedroom: warm white walls, light-oak floor, queen bed with beige linen bedding, one large floor-to-ceiling window with a city view, small potted plant on a wooden side table.",
    productDescription:
      args.classifiedAssets.some((a) => effectiveAssetRole(a) === "product_image")
        ? "The exact product shown in the uploaded reference photos — match its color, material, proportions and details faithfully."
        : `The product implied by the brief: ${args.creativeBrief.keySellingPoints[0] ?? "the featured product"}, realistic consumer-grade design.`,
    lightingArc: normalizeArc(
      [
        "bright natural morning daylight through the window",
        "soft warm afternoon light, gentle shadows",
        "cozy golden-hour glow",
        "calm soft evening lamp light",
      ],
      args.aiSegmentCount,
    ),
    voiceProfile:
      langIsZh
        ? "zh-CN, casual friendly young female voice, natural pacing"
        : "en-US, casual excited young female voice, natural pacing",
    styleKeywords:
      "authentic handheld iPhone footage, realistic skin texture, natural motion blur, true-to-life color, no beauty filter, slight camera shake, real domestic environment",
  };
}
