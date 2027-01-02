/**
 * Video Watchdog —— 生成任务 deadline 的双信号判定（纯逻辑层，无 DB 依赖）。
 *
 * 背景（2026-07 卡死事故）：deadline 执行器此前只挂在 GitHub Actions cron 上，
 * 实际调度间隔 1~2.5 小时，导致 provider 侧僵死任务永远停在 RUNNING。
 * 本模块把判定逻辑抽成纯函数，内联进 reconcileVideoJob 的**每一次**执行路径
 * （前端 15s 轮询 / cron / 重试前检查都会经过），系统正确性不再依赖外部 cron 精度。
 * GitHub Actions cron + sweep-service 降级为纯兜底。
 *
 * 判死只有一条（INV-1）：连续很多次问不到供应商，而且早过了 timeoutAt → FAILED reason=timeout。
 * 以前过了 timeoutAt 之后**一次**查不到就判死，而超过一成的正常片子在那时还没出完。
 * 「没问到」不等于「没成」——片子照样在供应商那边跑、点数照样扣了，所以几次查不到只记次数、下一分钟再问。
 *
 * 供应商说「在跑」的任务不判卡死：它的状态回包只有状态和成片地址，没有进度、也没有更新时间，
 * 分不出「卡住了」和「还在做」（实测一成的片子要 43 分钟以上）。这类任务由 ops-monitor 的
 * 「跑了一小时没出来」告警和 sweep 的绝对寿命上限（SWEEP_JOB_ABSOLUTE_MAX_MIN）兜着。
 *
 * 环境变量（分钟，均可配置）：
 *   VIDEO_JOB_DEADLINE_MIN   全局 deadline，默认 30（兼容旧 SEEDANCE_TIMEOUT_MIN）
 */

/// 机器可读的失败原因前缀 —— 写进 VideoJob.errorMessage 开头，
/// dispatch-breaker 与存量修复脚本按前缀识别 watchdog 失败，不再需要 schema 迁移。
export const WATCHDOG_TIMEOUT_PREFIX = "[watchdog:timeout]";

/// 用户可见文案（不含内部术语，测试守门）
export const WATCHDOG_TIMEOUT_USER_ERROR =
  "视频生成超时，已自动停止。点击「重试」可继续（不会重复扣费）。";

/**
 * 单条视频的全局 deadline（分钟）。
 *
 * 默认从 10 提到 30：0728 真机实测合作方渲染一条 15s 视频排队 + 出片可超过
 * 16 分钟。过了它不判死，只是界面上算「比平时久」、失联多久才放弃从它起算。
 */
export function videoJobDeadlineMin(): number {
  return Number(
    process.env.VIDEO_JOB_DEADLINE_MIN ??
      process.env.SEEDANCE_TIMEOUT_MIN ??
      "30",
  );
}

/// 每分钟问一次：连着半小时问不到，并且离 timeoutAt 又过了两个半小时（提交后约三小时），才当它没了
export const STATUS_GIVE_UP_ERRORS = 30;
export const STATUS_GIVE_UP_AFTER_DEADLINE_MIN = 150;

/**
 * 失联太久，放弃并返还额度。pollErrors 是**连续**查不到的次数（查到一次就清零）。
 * timeoutAt 为 null 的旧任务由 sweep 的绝对寿命上限处理。
 */
export function shouldGiveUpOnStatus(
  job: { timeoutAt: Date | null; pollErrors: number },
  now: Date = new Date(),
): boolean {
  return (
    job.timeoutAt !== null &&
    job.pollErrors >= STATUS_GIVE_UP_ERRORS &&
    now.getTime() > job.timeoutAt.getTime() + STATUS_GIVE_UP_AFTER_DEADLINE_MIN * 60_000
  );
}

/**
 * AC-5 结构化状态迁移日志：(task_id, from, to, reason, ts)。
 * 单行 JSON，方便 Vercel log drain / grep evt=video_job_status_transition。
 */
export function logStatusTransition(entry: {
  taskId: string;
  from: string;
  to: string;
  reason: string;
}): void {
  console.log(
    JSON.stringify({
      evt: "video_job_status_transition",
      task_id: entry.taskId,
      from: entry.from,
      to: entry.to,
      reason: entry.reason,
      ts: new Date().toISOString(),
    }),
  );
}
