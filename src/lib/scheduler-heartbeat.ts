import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { db } from "@/lib/db";
import { isCapabilityWriteThroughEnabled } from "@/lib/services/capability-status-service";

export type SchedulerHeartbeatOutcome =
  | "ok"
  | "degraded"
  | "skipped"
  | "error";

export type SchedulerHeartbeatDetails = Record<
  string,
  string | number | boolean | null
>;

export interface SchedulerHeartbeatEvent {
  event: "scheduler_heartbeat";
  scheduler: string;
  phase: "started" | "finished";
  runId: string;
  timestamp: string;
  startedAt: string;
  durationMs?: number;
  outcome?: SchedulerHeartbeatOutcome;
  details?: SchedulerHeartbeatDetails;
}

/**
 * Emits one structured start event and exactly one structured finish event.
 * Only callers' safe counters/classifications belong in details; never pass
 * credentials, request headers, provider payloads, or raw error messages.
 *
 * 2026-12-31：跑完还在库里记一笔（见 recordSchedulerRun），健康检查和停摆告警据此知道定时任务还活着——
 * 以前只进日志，停了要等付费客户先发现。
 */
export function startSchedulerHeartbeat(
  scheduler: string,
  options: {
    now?: () => Date;
    runId?: string;
  } = {},
) {
  const now = options.now ?? (() => new Date());
  const started = now();
  const runId = options.runId ?? randomUUID();
  const startedEvent: SchedulerHeartbeatEvent = {
    event: "scheduler_heartbeat",
    scheduler,
    phase: "started",
    runId,
    timestamp: started.toISOString(),
    startedAt: started.toISOString(),
  };
  console.log(JSON.stringify(startedEvent));

  let finishedEvent: SchedulerHeartbeatEvent | null = null;
  return {
    runId,
    finish(
      outcome: SchedulerHeartbeatOutcome,
      details: SchedulerHeartbeatDetails = {},
    ): SchedulerHeartbeatEvent {
      if (finishedEvent) return finishedEvent;
      const completed = now();
      finishedEvent = {
        event: "scheduler_heartbeat",
        scheduler,
        phase: "finished",
        runId,
        timestamp: completed.toISOString(),
        startedAt: started.toISOString(),
        durationMs: Math.max(0, completed.getTime() - started.getTime()),
        outcome,
        details,
      };
      console.log(JSON.stringify(finishedEvent));
      if (isCapabilityWriteThroughEnabled()) {
        const save = () => recordSchedulerRun(scheduler, outcome, completed);
        try {
          after(save);
        } catch {
          /// 不在请求里（脚本）：直接写
          void save();
        }
      }
      return finishedEvent;
    },
  };
}

/// 借用能力状态表，键为 `cron:<名字>`，不加表：那边的读取方只认自己的几个键，看不见这些行
const ROW_PREFIX = "cron:";
/// 少了哪一个，片子都到不了商家手里
export const ESSENTIAL_SCHEDULERS = ["poll-videos", "stitch-dispatch"] as const;
export const SCHEDULER_STALE_MS = 5 * 60_000;

/** checkedAt = 最近一次没出错地跑完的时刻；出错的那一轮只改 status。写不进去只记日志，不影响这一轮。 */
export async function recordSchedulerRun(
  scheduler: string,
  outcome: SchedulerHeartbeatOutcome,
  finishedAt: Date,
): Promise<void> {
  const key = `${ROW_PREFIX}${scheduler}`;
  try {
    if (outcome === "error") {
      await db.capabilityStatus.updateMany({ where: { key }, data: { status: outcome } });
    } else {
      const row = { status: outcome, checkedAt: finishedAt };
      await db.capabilityStatus.upsert({ where: { key }, create: { key, ...row }, update: row });
    }
  } catch (error) {
    console.warn("[scheduler-heartbeat] not recorded", { scheduler, error: error instanceof Error ? error.name : "error" });
  }
}

/** 每个定时任务距最近一次正常跑完多少秒；从没记过的不在里面。 */
export async function readSchedulerAges(now = new Date()): Promise<Map<string, number>> {
  const rows = await db.capabilityStatus.findMany({
    where: { key: { startsWith: ROW_PREFIX } },
    select: { key: true, checkedAt: true },
  });
  return new Map(
    rows.map((row) => [
      row.key.slice(ROW_PREFIX.length),
      Math.max(0, Math.round((now.getTime() - row.checkedAt.getTime()) / 1000)),
    ]),
  );
}

/** ok = 出片与合成两个任务 5 分钟内都正常跑完过；stale = 有一个停了；unknown = 还没有记录。 */
export function schedulerState(ages: ReadonlyMap<string, number>): "ok" | "stale" | "unknown" {
  const known = ESSENTIAL_SCHEDULERS.map((name) => ages.get(name));
  if (known.some((age) => age !== undefined && age * 1000 > SCHEDULER_STALE_MS)) return "stale";
  return known.every((age) => age !== undefined) ? "ok" : "unknown";
}
