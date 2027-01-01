import { ContentReportStatus, VideoJobStatus, type ContentReportReason } from "@prisma/client";
import { db } from "@/lib/db";
import { isMissingTableError } from "@/lib/prisma-errors";
import {
  ESSENTIAL_SCHEDULERS,
  readSchedulerAges,
  SCHEDULER_STALE_MS,
  schedulerState,
} from "@/lib/scheduler-heartbeat";
import { sendOpsAlert, type OpsAlert } from "@/lib/services/ops-alert-service";
import { SUPPLIER_FAILED_STATUSES } from "@/lib/video-generation/refund-auto-retry-policy";

/**
 * 出片流水线的巡检（2026-12-31）：供应商成批判失败、片子堵着出不来、定时任务停摆——
 * 以前这三件都是付费客户先发现的。客户举报的视频也在这里报：举报只存进库，没有哪个页面会让团队看到。
 * 挂在 /api/cron/video-notifications 里每分钟看一眼，只发告警，不改业务数据。
 * 平台上的定时任务全停了它也就停了：那种情况靠站外监控盯 /api/health?check=scheduler。
 */

const HOUR_MS = 60 * 60_000;
/** 一小时里这么多条就报；不到的话，看最近 10 条里是不是有超过 3 条 */
const FAILURES_PER_HOUR = 3;
const RECENT_SAMPLE = 10;
const FAILURES_IN_SAMPLE = 3;
/** 典型是 11–57 分钟；超过一小时还在跑的多半不会自己好 */
export const BACKLOG_ALERT_MIN = 60;

/** 一次提交的结局：同一条片自动重投过的，前一次记在 VideoJobAttempt 里，这里也算一次。 */
export type SubmissionOutcome = { at: Date; failed: boolean };

export function supplierFailureAlert(outcomes: readonly SubmissionOutcome[], now: Date): OpsAlert | null {
  const newestFirst = [...outcomes].sort((a, b) => b.at.getTime() - a.at.getTime());
  const lastHour = newestFirst.filter((item) => item.failed && now.getTime() - item.at.getTime() < HOUR_MS).length;
  const recent = newestFirst.slice(0, RECENT_SAMPLE);
  const failedRecently = recent.filter((item) => item.failed).length;
  if (lastHour === 0 || (lastHour < FAILURES_PER_HOUR && failedRecently <= FAILURES_IN_SAMPLE)) return null;
  return {
    kind: "provider_failure_rate",
    dedupeKey: "provider-failure-rate",
    title: `出片供应商最近一小时判失败 ${lastHour} 条`,
    lines: [
      `最近 ${recent.length} 次提交里失败 ${failedRecently} 次`,
      "商家的额度会自动退回。先到供应商后台看是不是普遍出问题，再决定要不要提醒商家晚点再试",
    ],
  };
}

async function loadSubmissionOutcomes(now: Date): Promise<SubmissionOutcome[]> {
  const since = new Date(now.getTime() - 24 * HOUR_MS);
  const [jobs, attempts] = await Promise.all([
    db.videoJob.findMany({
      where: {
        externalJobId: { not: null },
        status: { in: [VideoJobStatus.SUCCEEDED, VideoJobStatus.FAILED] },
        finishedAt: { gte: since },
      },
      orderBy: { finishedAt: "desc" },
      take: 100,
      select: { status: true, finishedAt: true, errorMessage: true },
    }),
    db.videoJobAttempt
      .findMany({
        where: { endedAt: { gte: since }, rawStatus: { in: SUPPLIER_FAILED_STATUSES } },
        orderBy: { endedAt: "desc" },
        take: 100,
        select: { endedAt: true },
      })
      .catch((error: unknown) => {
        if (isMissingTableError(error)) return [];
        throw error;
      }),
  ]);
  return [
    ...jobs.map((job) => ({
      at: job.finishedAt ?? now,
      /// 只数供应商自己判的失败；我们这边的超时、取消不算它头上
      failed: job.status === VideoJobStatus.FAILED && (job.errorMessage?.startsWith("[provider:failed]") ?? false),
    })),
    ...attempts.map((attempt) => ({ at: attempt.endedAt ?? now, failed: true })),
  ];
}

/** 还在跑的片子里最久的一条跑了多少分钟；没有在跑的回 null。 */
export async function readOldestRunning(now = new Date()): Promise<{ jobId: string; minutes: number } | null> {
  const job = await db.videoJob.findFirst({
    where: { status: VideoJobStatus.RUNNING, submittedAt: { not: null } },
    orderBy: { submittedAt: "asc" },
    select: { id: true, submittedAt: true },
  });
  if (!job?.submittedAt) return null;
  return { jobId: job.id, minutes: Math.max(0, Math.floor((now.getTime() - job.submittedAt.getTime()) / 60_000)) };
}

async function backlogAlert(now: Date): Promise<OpsAlert | null> {
  const oldest = await readOldestRunning(now);
  if (!oldest || oldest.minutes < BACKLOG_ALERT_MIN) return null;
  return {
    kind: "film_backlog",
    dedupeKey: "film-backlog",
    title: `有片子跑了 ${oldest.minutes} 分钟还没出来`,
    lines: [`最久的一条任务：${oldest.jobId}`, "到供应商后台核对它是不是还在排队"],
  };
}

async function schedulerAlert(now: Date): Promise<OpsAlert | null> {
  const ages = await readSchedulerAges(now);
  if (schedulerState(ages) !== "stale") return null;
  return {
    kind: "scheduler_stalled",
    dedupeKey: "scheduler-stalled",
    title: "定时任务停了，新片子出不来",
    lines: ESSENTIAL_SCHEDULERS.flatMap((name) => {
      const age = ages.get(name);
      return age !== undefined && age * 1000 > SCHEDULER_STALE_MS
        ? [`${name} 已经 ${Math.floor(age / 60)} 分钟没有正常跑完一轮`]
        : [];
    }),
  };
}

const REPORT_REASONS: Record<ContentReportReason, string> = {
  UNSAFE_CONTENT: "不安全内容",
  IP_OR_BRAND: "知识产权或品牌",
  PRIVACY: "隐私",
  MISLEADING: "误导",
  QUALITY_FAILURE: "严重质量问题",
  OTHER: "其他",
};

/** 还没人处理的举报：来了新的马上报一次，一直没处理每天提醒一次。客户写的说明不进告警。 */
async function contentReportAlert(): Promise<OpsAlert | null> {
  const open = await db.contentReport.findMany({
    where: { status: ContentReportStatus.OPEN },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, reason: true },
  });
  const [newest] = open;
  if (!newest) return null;
  return {
    kind: "content_report",
    dedupeKey: `content-report:${newest.id}`,
    window: "day",
    title: `有 ${open.length} 条视频举报还没处理`,
    lines: [
      `最新一条：${REPORT_REASONS[newest.reason]}，举报编号 ${newest.id}`,
      "涉及隐私、侵权的先下架再核实。怎么看明细、怎么下架：docs/ops/content-reports.md",
    ],
  };
}

/** 各查各的：一项查不了不影响别的。返回报了哪几类。 */
export async function checkFilmPipeline(
  options: { now?: Date; send?: typeof sendOpsAlert } = {},
): Promise<{ alerts: string[]; failedChecks: number }> {
  const now = options.now ?? new Date();
  const send = options.send ?? sendOpsAlert;
  const checks = await Promise.allSettled([
    loadSubmissionOutcomes(now).then((outcomes) => supplierFailureAlert(outcomes, now)),
    backlogAlert(now),
    schedulerAlert(now),
    contentReportAlert(),
  ]);
  const alerts: string[] = [];
  let failedChecks = 0;
  for (const check of checks) {
    if (check.status === "rejected") {
      failedChecks += 1;
      console.warn("[ops-monitor] check failed:", check.reason instanceof Error ? check.reason.name : "error");
    } else if (check.value) {
      alerts.push(check.value.kind);
      await send(check.value);
    }
  }
  return { alerts, failedChecks };
}
