/**
 * 视频时长 → 分段计划（老的多段流水线：单段最长 15 秒）。
 *
 *   15s → 1 段 × 15s
 *   30s → 2 段 × 15s
 *   60s → 4 段 × 15s
 *
 * 现在 15 / 30 秒都是一次生成一整条，只有给上传片段排位置（clip-placement-planner）还按它数段。
 */

export const SUPPORTED_DURATIONS_SEC = [15, 30, 60] as const;
export type SupportedDurationSec = (typeof SUPPORTED_DURATIONS_SEC)[number];

/// 单段最长（Seedance 限制）
export const SEEDANCE_SEGMENT_MAX_SEC = 15;

/**
 * 单个段计划。
 * - segmentIndex 从 0 开始，写入 VideoJob.segmentIndex
 * - durationSec：实际请求的时长，一般 = SEEDANCE_SEGMENT_MAX_SEC（15）
 *   但在历史兼容场景（如 20s）下最后一段可能更短
 * - role：用于 Director system prompt 的语义提示
 *   （前段抓注意力 / 中段演示 / 后段呼吁）
 */
export interface SegmentSlot {
  segmentIndex: number;
  durationSec: number;
  role: SegmentRole;
}

export type SegmentRole =
  | "hook"
  | "intro"
  | "demo"
  | "lifestyle"
  | "benefit"
  | "cta";

/**
 * 给定目标时长，返回标准段计划。
 * 超出 SUPPORTED 范围（如旧数据 durationSec=20）会被规范化为「单段近似」。
 */
export function planSegments(
  targetDurationSec: number,
): SegmentSlot[] {
  if (targetDurationSec <= 0) return [];
  if (targetDurationSec <= SEEDANCE_SEGMENT_MAX_SEC) {
    /// ≤15s 视为单段；durationSec 取实际值（兼容旧 20s 数据：会向下截断到 15）
    return [
      {
        segmentIndex: 0,
        durationSec: Math.min(targetDurationSec, SEEDANCE_SEGMENT_MAX_SEC),
        role: "hook",
      },
    ];
  }

  if (targetDurationSec === 30) {
    return [
      { segmentIndex: 0, durationSec: 15, role: "hook" },
      { segmentIndex: 1, durationSec: 15, role: "cta" },
    ];
  }

  if (targetDurationSec === 60) {
    return [
      { segmentIndex: 0, durationSec: 15, role: "hook" },
      { segmentIndex: 1, durationSec: 15, role: "demo" },
      { segmentIndex: 2, durationSec: 15, role: "lifestyle" },
      { segmentIndex: 3, durationSec: 15, role: "cta" },
    ];
  }

  /// 兜底：把任意时长按 15s 切片，最后一段 ≤15s
  const segments: SegmentSlot[] = [];
  let remaining = targetDurationSec;
  let i = 0;
  while (remaining > 0) {
    const dur = Math.min(remaining, SEEDANCE_SEGMENT_MAX_SEC);
    segments.push({
      segmentIndex: i,
      durationSec: dur,
      role: i === 0 ? "hook" : remaining <= SEEDANCE_SEGMENT_MAX_SEC ? "cta" : "demo",
    });
    remaining -= dur;
    i += 1;
  }
  return segments;
}
