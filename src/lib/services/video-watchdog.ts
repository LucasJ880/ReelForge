/**
 * Video Watchdog —— 生成任务 deadline 的双信号判定（纯逻辑层，无 DB 依赖）。
 *
 * 背景（2026-07 卡死事故）：deadline 执行器此前只挂在 GitHub Actions cron 上，
 * 实际调度间隔 1~2.5 小时，导致 provider 侧僵死任务永远停在 RUNNING。
 * 本模块把判定逻辑抽成纯函数，内联进 reconcileVideoJob 的**每一次**执行路径
 * （前端 15s 轮询 / cron / 重试前检查都会经过），系统正确性不再依赖外部 cron 精度。
 * GitHub Actions cron + sweep-service 降级为纯兜底。
 *
 * 双信号（INV-1）：
 *   信号 A（失联太久）：连续很多次问不到 Provider，而且早过了 timeoutAt → FAILED reason=timeout
 *   信号 B（provider 僵死）：provider 仍报 running，但其 updated_at 距 created_at
 *     从未推进，且任务已存在超过 N 分钟                → FAILED reason=provider_stalled
 *
 * ⚠️ 信号 A 改过（2026-12-31）：以前过了 timeoutAt 之后**一次**查不到就判死，而超过一成的
 * 正常片子在那时还没出完。「没问到」不等于「没成」——片子照样在供应商那边跑、点数照样扣了，
 * 所以单次或几次查不到只记次数、下一分钟再问。
 *
 * ⚠️ 信号 B 语义修正（2026-07-20 真机取证）：火山 CN Ark 的 updated_at 在任务
 * running 期间**恒等于** created_at，只在到达终态时才推进——「未推进」是健康任务的
 * 正常状态，不是僵死证据。信号 B 因此只能当兜底（覆盖 timeoutAt 缺失的旧任务），
 * 阈值必须显著大于正常生成时长（15s/1080p 实测 6-10 分钟）。
 * 旧默认 8 分钟曾在批量验收中误杀 3 条健康任务（已付费、供应商侧照常完成）。
 *
 * 环境变量（分钟，均可配置）：
 *   VIDEO_JOB_DEADLINE_MIN   全局 deadline，默认 30（兼容旧 SEEDANCE_TIMEOUT_MIN）
 *   PROVIDER_STALL_MIN       信号 B 的僵死阈值，默认 30（必须 > 正常生成时长上限）
 */

/** 供应商状态查询结果里看门狗用到的两项（video-service 的 DirectProviderStatus 是它的超集）。 */
type ProviderStatusForWatchdog = {
  status: "pending" | "processing" | "completed" | "failed";
  rawProviderResponse?: unknown;
};

/// 机器可读的失败原因前缀 —— 写进 VideoJob.errorMessage 开头，
/// dispatch-breaker 与存量修复脚本按前缀识别 watchdog 失败，不再需要 schema 迁移。
export const WATCHDOG_TIMEOUT_PREFIX = "[watchdog:timeout]";
export const WATCHDOG_STALLED_PREFIX = "[watchdog:provider_stalled]";
export const WATCHDOG_FAIL_PREFIXES = [
  WATCHDOG_TIMEOUT_PREFIX,
  WATCHDOG_STALLED_PREFIX,
] as const;

export type WatchdogFailReason = "timeout" | "provider_stalled";

/// 用户可见文案（不含内部术语，测试守门）
export const WATCHDOG_TIMEOUT_USER_ERROR =
  "视频生成超时，已自动停止。点击「重试」可继续（不会重复扣费）。";
export const WATCHDOG_STALLED_USER_ERROR =
  "视频生成服务长时间无响应，已自动停止。点击「重试」重新生成。";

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

export function providerStallMin(): number {
  return Number(process.env.PROVIDER_STALL_MIN ?? "30");
}

/// 每分钟问一次：连着半小时问不到，并且离 timeoutAt 又过了两个半小时（提交后约三小时），才当它没了
export const STATUS_GIVE_UP_ERRORS = 30;
export const STATUS_GIVE_UP_AFTER_DEADLINE_MIN = 150;

/**
 * 信号 A：失联太久，放弃并返还额度。pollErrors 是**连续**查不到的次数（查到一次就清零）。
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

export interface ProviderStallVerdict {
  stalled: boolean;
  /// 判定依据（日志用）；stalled=false 时为 null
  detail: string | null;
}

/**
 * 信号 B：provider 僵死（见模块头 2026-07-20 语义修正）。
 * 供应商原始响应里 created_at / updated_at 为 unix 秒（数字）时才判；没有这两项就不判。火山 CN 实测：健康
 * running 任务的 updated_at 同样恒等于 created_at（仅终态推进），因此该信号
 * 无法区分「僵死」与「正常生成中」，阈值必须显著大于正常生成时长上限。
 * 判定：非终态 && updated_at <= created_at && 任务已存在超过 PROVIDER_STALL_MIN。
 * 原始响应快照由调用方随日志保留。
 */
export function detectProviderStall(
  result: ProviderStatusForWatchdog,
  now: Date = new Date(),
): ProviderStallVerdict {
  if (result.status !== "processing" && result.status !== "pending") {
    return { stalled: false, detail: null };
  }
  const raw = result.rawProviderResponse as
    | { created_at?: unknown; updated_at?: unknown; status?: unknown }
    | null
    | undefined;
  const createdAt = typeof raw?.created_at === "number" ? raw.created_at : null;
  const updatedAt = typeof raw?.updated_at === "number" ? raw.updated_at : null;
  if (createdAt == null || updatedAt == null) {
    return { stalled: false, detail: null };
  }
  if (updatedAt > createdAt) return { stalled: false, detail: null };

  const ageSec = now.getTime() / 1000 - createdAt;
  const thresholdSec = providerStallMin() * 60;
  if (ageSec <= thresholdSec) return { stalled: false, detail: null };

  return {
    stalled: true,
    detail: `provider status=${String(raw?.status)} 已存在 ${Math.round(ageSec / 60)} 分钟且 updated_at(${updatedAt}) 从未推进(created_at=${createdAt})`,
  };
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
  /// 附加上下文（如 provider 原始响应快照），会被截断到 2000 字符
  snapshot?: unknown;
}): void {
  const payload: Record<string, unknown> = {
    evt: "video_job_status_transition",
    task_id: entry.taskId,
    from: entry.from,
    to: entry.to,
    reason: entry.reason,
    ts: new Date().toISOString(),
  };
  if (entry.snapshot !== undefined) {
    try {
      payload.snapshot = JSON.stringify(entry.snapshot).slice(0, 2000);
    } catch {
      payload.snapshot = "[unserializable]";
    }
  }
  console.log(JSON.stringify(payload));
}
