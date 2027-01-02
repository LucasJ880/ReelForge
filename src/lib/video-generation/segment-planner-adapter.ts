/**
 * Phase 5 — Segment planner adapter.
 *
 * 把一条片排成段：一个 AI 段 + 商家上传的片段（按 ClipPlacementPlan 替换 / 插入）+ 品牌尾卡。
 * 每个 slot 带一个 source: "ai" | "uploaded" | "brand_end_card"。
 */

import {
  planSegments as planRawSegments,
  type SegmentSlot,
  type SegmentRole as DurationSegmentRole,
  type SupportedDurationSec,
} from "@/lib/duration/segment-planner";
import type { AspectRatio, ClipPlacementPlan, BrandPackagingPlan } from "@/types/video-generation";

export interface UnifiedSegmentSlot extends SegmentSlot {
  source: "ai" | "uploaded" | "brand_end_card";
  uploadedAssetId?: string | null;
}

/** 上传的片段在这条片里没有位置（排位置还按老的分段数，30 秒的片只有一个 AI 段）：明说，不悄悄丢掉。 */
export class ClipNotPlacedError extends Error {
  constructor(readonly uploadedAssetId: string) {
    super(`uploaded clip ${uploadedAssetId} has no place in this film`);
    this.name = "ClipNotPlacedError";
  }
}

export interface PlanUnifiedSegmentsArgs {
  targetDurationSec: SupportedDurationSec;
  clipPlacement?: ClipPlacementPlan | null;
  brandPackaging?: BrandPackagingPlan | null;
}

/**
 * 输出最终段序列（AI 段 + 上传 clip 段 + brand end card 段）。
 *
 * 规则：
 * 1. 整条片一次生成：15 / 30 秒都是一个 AI 段，不按 15 秒切。
 * 2. 对 clipPlacement.decisions 按位置插入或替换。
 * 3. 末尾追加 brand end card（如果 brandPackaging.endCardDurationSeconds > 0）。
 *
 * 不在这里做总时长强制对齐；assembly-plan 负责最终归一化。
 */
export function planUnifiedSegments(
  args: PlanUnifiedSegmentsArgs,
): UnifiedSegmentSlot[] {
  const { targetDurationSec, clipPlacement, brandPackaging } = args;

  /// Apply clip placement: replace 或 insert
  const slots: UnifiedSegmentSlot[] = [
    { segmentIndex: 0, durationSec: targetDurationSec, role: "hook", source: "ai" },
  ];
  const decisions = clipPlacement?.decisions ?? [];

  // 先处理 "replacesAISegment=true" — 用上传 clip 直接换掉某个 AI 段
  for (const d of decisions.filter((x) => x.replacesAISegment)) {
    const target = slots.find((s) => s.segmentIndex === d.targetSegmentOrder);
    if (!target) throw new ClipNotPlacedError(d.uploadedAssetId);
    target.source = "uploaded";
    target.uploadedAssetId = d.uploadedAssetId;
  }

  // 再处理 "insert" — 在 targetSegmentOrder 位置插入新段（不改 segmentIndex 一致性，
  // 因为 video-service 里 multi-segment 只关心 plan 顺序，segmentIndex 用于 Seedance job 索引）
  for (const d of decisions.filter((x) => !x.replacesAISegment)) {
    const insertAt = slots.findIndex((s) => s.segmentIndex === d.targetSegmentOrder);
    const idx = insertAt < 0 ? slots.length : insertAt;
    slots.splice(idx, 0, {
      segmentIndex: slots.length,
      durationSec: 0, // 真实时长由 video-assembly-plan 从上传 asset metadata 推断
      role: clipRoleForPosition(d.position),
      source: "uploaded",
      uploadedAssetId: d.uploadedAssetId,
    });
  }

  // brand end card
  if (
    brandPackaging &&
    brandPackaging.mode !== "none" &&
    brandPackaging.endCardDurationSeconds > 0 &&
    brandPackaging.renderStrategy !== "use_uploaded_clip"
  ) {
    // 注意：use_uploaded_clip 已通过 clipPlacement(outro_clip → end) 加进去了，这里就不再追加
    slots.push({
      segmentIndex: slots.length,
      durationSec: brandPackaging.endCardDurationSeconds,
      role: "cta",
      source: "brand_end_card",
    });
  }

  return slots.map((s, i) => ({ ...s, segmentIndex: i }));
}

function clipRoleForPosition(
  position: "beginning" | "middle" | "before_cta" | "end",
): DurationSegmentRole {
  switch (position) {
    case "beginning":
      return "intro";
    case "middle":
      return "demo";
    case "before_cta":
      return "benefit";
    case "end":
      return "cta";
  }
}

/** 把 aspect ratio 映射到 Seedance 真实分辨率 */
export function resolutionForAspectRatio(aspectRatio: AspectRatio): string {
  switch (aspectRatio) {
    case "9:16":
      return "1080x1920";
    case "16:9":
      return "1920x1080";
    case "1:1":
      return "1080x1080";
  }
}

/** Re-exports for convenience */
export { planRawSegments };
export type { SupportedDurationSec };
