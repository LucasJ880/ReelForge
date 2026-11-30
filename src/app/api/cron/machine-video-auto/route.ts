import { NextRequest, NextResponse } from "next/server";
import { machineAuthFailure } from "@/lib/machine-auth";
import { startSchedulerHeartbeat } from "@/lib/scheduler-heartbeat";
import { advanceMachineVideoAutomations } from "@/lib/services/machine-video-automation-service";

/**
 * 每分钟：推进机器开拍（autoStart）的任务——建故事板、等开场画面、派发——并发完成回调。
 * 逻辑在 machine-video-automation-service.ts；这里只做 CRON_SECRET 鉴权（fail-closed，先于一切）和心跳。
 * 写镜头脚本最长约 200 秒，所以给满 300 秒，每轮最多开始一条新故事板。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/// 留 20 秒给收尾和响应
const TICK_BUDGET_MS = 280_000;

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const authFailure = machineAuthFailure(req);
  if (authFailure) return authFailure;
  const heartbeat = startSchedulerHeartbeat("machine-video-auto");
  try {
    const result = await advanceMachineVideoAutomations({ deadlineMs: startedAt + TICK_BUDGET_MS });
    const event = heartbeat.finish(result.outcome === "ok" ? "ok" : "skipped", {
      outcome: result.outcome,
      claimed: result.claimed,
      storyboardsStarted: result.storyboardsStarted,
      dispatched: result.dispatched,
      failed: result.failed,
      waiting: result.waiting,
      callbacksDelivered: result.callbacksDelivered,
      callbacksFailed: result.callbacksFailed,
      callbacks: result.callbacks,
      stoppedBecause: result.stoppedBecause,
    });
    return NextResponse.json({ ok: true, ...result, heartbeat: event }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[machine-auto] tick failed", error instanceof Error ? error.name : "error");
    const event = heartbeat.finish("error", { outcome: "internal_error" });
    return NextResponse.json(
      { ok: false, code: "MACHINE_AUTO_INTERNAL_ERROR", error: "machine auto-start tick failed", heartbeat: event },
      { status: 500 },
    );
  }
}

export const POST = GET;
