import { NextRequest, NextResponse } from "next/server";
import { machineAuthFailure } from "@/lib/machine-auth";
import { startSchedulerHeartbeat } from "@/lib/scheduler-heartbeat";
import { checkFilmPipeline } from "@/lib/services/ops-monitor-service";
import { runFilmEmailTick } from "@/lib/services/video-notification-service";

/**
 * 每分钟两件互不相干的事：给商家发「片子做好了 / 没做成」的邮件（video-notification-service.ts），
 * 顺带巡检出片流水线、有事给团队告警（ops-monitor-service.ts）。
 * 单独一个定时任务：邮件商慢了不拖住轮询与合成，轮询出了问题也照样发得出邮件和告警。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/// 一封最长等 8 秒；45 秒之后不再开始新的一封
const SEND_BUDGET_MS = 45_000;

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const authFailure = machineAuthFailure(req);
  if (authFailure) return authFailure;
  const heartbeat = startSchedulerHeartbeat("video-notifications");
  const [emails, monitor] = await Promise.allSettled([
    runFilmEmailTick({ deadlineMs: startedAt + SEND_BUDGET_MS }),
    checkFilmPipeline(),
  ]);

  const monitorResult = monitor.status === "fulfilled" ? monitor.value : { alerts: [], failedChecks: 1 };
  if (emails.status === "rejected") {
    console.error("[film-email] tick failed", emails.reason instanceof Error ? emails.reason.name : "error");
    const event = heartbeat.finish("error", { outcome: "internal_error", alerts: monitorResult.alerts.length });
    return NextResponse.json(
      { ok: false, code: "VIDEO_NOTIFICATIONS_INTERNAL_ERROR", error: "film email tick failed", heartbeat: event },
      { status: 500 },
    );
  }
  const event = heartbeat.finish(monitorResult.failedChecks > 0 ? "degraded" : "ok", {
    ...emails.value,
    alerts: monitorResult.alerts.length,
    failedChecks: monitorResult.failedChecks,
  });
  return NextResponse.json({ ok: true, emails: emails.value, monitor: monitorResult, heartbeat: event }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export const POST = GET;
