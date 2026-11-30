/**
 * 机器开拍（autoStart）的纯规则：开关与每周名额、ISO 周窗口、稳定的幂等键、状态名。
 * 不引任何服务端模块，测试直接用。
 */

export const MACHINE_AUTOMATION_STATES = [
  "QUEUED",
  "STORYBOARD",
  "DISPATCHING",
  "DISPATCHED",
  "FAILED",
  "CANCELLED",
] as const;
export type MachineAutomationState = (typeof MACHINE_AUTOMATION_STATES)[number];

/** 还要驱动器往前推的状态。 */
export const MACHINE_AUTOMATION_ACTIVE_STATES: readonly MachineAutomationState[] = [
  "QUEUED",
  "STORYBOARD",
  "DISPATCHING",
];

/**
 * `MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT`：每个绑定账号每周（UTC 的 ISO 周）最多机器开拍几条。
 * 没配、不是非负整数、或是 0 ⇒ 机器开拍不开放（返回 null）。
 */
export function parseMachineAutoStartWeeklyLimit(raw: string | null | undefined): number | null {
  const value = raw?.trim() ?? "";
  if (!/^\d{1,6}$/.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit > 0 ? limit : null;
}

export function machineAutoStartWeeklyLimit(env: NodeJS.ProcessEnv = process.env): number | null {
  return parseMachineAutoStartWeeklyLimit(env.MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT);
}

/** ISO 8601 周（UTC），如 `2026-W49`。周一 00:00 UTC 换周。 */
export function isoWeekWindowKey(date = new Date()): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  /// 挪到本周的周四：周四所在的年份就是 ISO 周年
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const isoYear = day.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

export function machineAutoStartBucketKey(userId: string): string {
  return `machine-video-auto-start:${userId}`;
}

/// 两个幂等键只由任务 id 决定：驱动器重试、进程中途死掉再接手，都落到同一份故事板 / 同一次派发，
/// 派发的回放拿回登记好的响应，永远不会重复提交。
export function machineAutoStoryboardIdempotencyKey(taskId: string): string {
  return `machine-auto-storyboard:${taskId}`;
}

export function machineAutoDispatchIdempotencyKey(taskId: string): string {
  return `machine-auto-dispatch:${taskId}`;
}

/** 取消后的任务幂等键（腾出原键，机器人可以用同一个键重新提交）。 */
export function machineTaskTombstoneKey(taskId: string, idempotencyKey: string): string {
  return `${idempotencyKey}#cancelled:${taskId}`;
}
