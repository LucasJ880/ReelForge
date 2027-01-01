/**
 * 出片前的几步里 AI 没用上、退回了兜底的记录（2026-10-29）。
 *
 * 形状 PlanningDegradation：哪一步、为什么、退回了什么；收进 StoryboardRun.planningDegradations。
 * 现在还会写的只有出帧阶段的两步：主播照片没取到（presenter_reference）、提示词被截短（frame_prompt）。
 * 其余几步 2026-11-17 起不再有兜底可退（镜头脚本写不成就明说，不换别的做法），留着名字是为了读旧故事板、旧方案。
 *
 * 看得到的出口：故事板面板一句人话（planning-degradation-notice）；
 * 运维按 PLANNING_DEGRADED_LOG_PREFIX 搜日志，一条降级一行 JSON，带原因原文。
 */
import { safeNote } from "@/lib/capabilities/classify";
import type { PlanningDegradation, PlanningFallback, PlanningStage } from "@/types/video-generation";

/** 流水线顺序：同一轮里的记录按它排，不随发现的先后变。 */
export const PLANNING_STAGES: readonly PlanningStage[] = [
  "creative_brief",
  "visual_reference",
  "consistency_bible",
  "segment_prompts",
  "shot_cards",
  "story_english",
  "presenter_reference",
  "frame_prompt",
  "director_script",
];

export const PLANNING_FALLBACK_BY_STAGE: Record<PlanningStage, PlanningFallback> = {
  /// hook / 卖点按商家描述原文抽
  creative_brief: "heuristic_brief",
  /// 不看图：后面几步只拿到文件名和分类器备注
  visual_reference: "no_visual_analysis",
  /// 通用人物与场景，商品描述凭文件名写
  consistency_bible: "heuristic_bible",
  /// 模板镜头表
  segment_prompts: "heuristic_segment_prompts",
  /// 故事板按模板节奏出帧
  shot_cards: "template_beats",
  /// 商家原话（中文）原样进了「全程英文」的出片提示词
  story_english: "original_wording",
  /// 第一帧没带主播照片
  presenter_reference: "no_presenter_reference",
  /// 这一帧的提示词被截到供应商上限
  frame_prompt: "trimmed_prompt",
  /// 导演写手没写成（模型不可用 / 输出不合格 / 超出时间）：这一轮退回老的四帧故事板 + 分段出片
  director_script: "shot_card_storyboard",
};

/**
 * 往已有的记录里并入一条（出帧阶段才发现的降级：run 早就建好了，只能读出来再写回去）。
 * 同一步只留第一条——同一轮故事板逐帧提交，同一个问题会重复出现；返回 null 表示不用写库。
 */
export function mergePlanningDegradation(
  existing: unknown,
  degradation: PlanningDegradation,
): PlanningDegradation[] | null {
  const current = readPlanningDegradations(existing);
  if (current.some((entry) => entry.stage === degradation.stage)) return null;
  return [...current, degradation].sort(
    (a, b) => PLANNING_STAGES.indexOf(a.stage) - PLANNING_STAGES.indexOf(b.stage),
  );
}

/// 原因进方案 JSON、进库：压成一行、抹掉疑似密钥（与能力状态的运维 note 同一规则），截到这么长。
const REASON_MAX_CHARS = 300;

/** 错误 → 原因：直接用错误信息（provider 层已写明 finish_reason / 拉图失败）；调用方自己写的原因也走这里。 */
export function planningDegradationReason(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause);
  return safeNote(raw, REASON_MAX_CHARS) ?? "unknown error";
}

export function planningDegradation(stage: PlanningStage, cause: unknown): PlanningDegradation {
  return { stage, reason: planningDegradationReason(cause), fallback: PLANNING_FALLBACK_BY_STAGE[stage] };
}

/** 库里的 JSON（StoryboardRun.planningDegradations）→ 记录；null、旧数据、认不出的条目都跳过。 */
export function readPlanningDegradations(value: unknown): PlanningDegradation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PlanningDegradation[] => {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const stage = PLANNING_STAGES.find((candidate) => candidate === record?.stage);
    if (!record || !stage) return [];
    return [{
      stage,
      reason: typeof record.reason === "string" ? record.reason : "",
      fallback: PLANNING_FALLBACK_BY_STAGE[stage],
    }];
  });
}

/// 运维按这个前缀搜日志（Vercel Logs）：后面跟一行 JSON。
export const PLANNING_DEGRADED_LOG_PREFIX = "[planning] degraded";

/** 一轮故事板有降级时打一行结构化日志（带原因原文）；没有降级不打。 */
export function logPlanningDegradations(
  context: { source: "storyboard"; runId: string },
  degradations: readonly PlanningDegradation[],
): void {
  if (degradations.length === 0) return;
  console.warn(`${PLANNING_DEGRADED_LOG_PREFIX} ${JSON.stringify({ ...context, degradations })}`);
}
