import {
  ProviderSubmissionState,
  StoryboardFrameStatus,
  VideoJobStatus,
} from "@prisma/client";
import { db } from "@/lib/db";
import { isMissingTableError, isUniqueViolation } from "@/lib/prisma-errors";
import { SHUYU_VIDEO_SUBMIT_TIMEOUT_MS } from "@/lib/providers/shuyu";
import {
  ACK_RECONCILE_ADAPTER,
  ACK_RECONCILE_ERROR_CLASS,
  ACK_RECONCILE_PER_TICK,
  ACK_RECONCILE_ROUTE,
  ACK_RECONCILE_WINDOW_MS,
  BALANCE_SAMPLE_REASON,
  OTHER_ACTIVITY_SLACK_MS,
  ackReconcileAction,
  ackReconcileCanChangeOutcome,
  ackReconcileIneligibility,
  balanceVerdict,
  chargedAgainLabel,
  isBalanceVerdict,
  submitAckReconcileMode,
  type AckReconcileContext,
  type BalanceVerdict,
  type SubmitAckReconcileMode,
} from "@/lib/video-generation/ack-reconcile-policy";
import { resolveVideoRouteUnitPoints } from "@/lib/video-generation/video-route-cost";
import {
  BALANCE_SAMPLE_PROVIDER,
  readBalanceSamplesForJobs,
  readShuyuBalancePoints,
  type BalanceSampleRow,
} from "./provider-balance-sample-service";
import { CUSTOMER_CANCELLED_CLASS } from "./single-video-cancel-service";
import {
  ACK_RECONCILE_JOB_SELECT,
  claimAckUnknownForSameKeyResubmit,
  rejectAckUnknownByBalanceVerdict,
  resubmitClaimedAckUnknownJob,
  type AckReconcileJobRow,
  type SameKeyResubmitResult,
} from "./video-service";

/**
 * 提交确认未知（SUBMISSION_ACK_UNKNOWN）的对账（2026-11-30）。由 /api/cron/poll-videos 每分钟调一次。
 * 规则（开关、判定、候选条件）在 ack-reconcile-policy.ts；改任务行的几步在 video-service.ts。
 *
 * 每条候选（失败后 3–30 分钟、传输层超时、第 1 次提交、Shuyu 现役线路、首派的当前段、没撤回没取消、账号没停用）：
 *   1. 余额判定——只判一次：结果连同当时的余额写成一行 reason=reconcile 的采样（(videoJobId, reason) 唯一）；
 *      开关关着也判、也记日志 `[ack-reconcile] job <id>: verdict=<v> delta=<n> expected=<n>`，任务一概不动。
 *   2. balance / on：判定 not_charged → 改成确认未建单（FAILED + REJECTED，不调供应商）。
 *   3. on：charged / inconclusive → 条件认领（第 1 次 → 第 2 次）后用同一个键重投一次；受理后再采一次余额，
 *      记 `[ack-reconcile] job <id>: resubmit charged_again=<true|false|unknown>`——供应商认不认幂等键的真机证据。
 * 只判不动的一轮（off）不碰 submitAttempts：之后切到 on，窗口内那一次重投机会还在。
 * 日志只有任务 id 与数字，不记供应商任务号、原始报错、提示词与密钥。
 */

const LOG = "[ack-reconcile]";
/// 一次同键重投最长要等一次提交的确认上限，再留 30 秒：剩余时间不够就这一轮不开始
export const ACK_RESUBMIT_BUDGET_MS = SHUYU_VIDEO_SUBMIT_TIMEOUT_MS + 30_000;
/// 每轮先取多少条候选（判过的会被跳过，取多一些免得新失败的排不上）
const CANDIDATE_SCAN = 20;

export interface AckReconcileCandidate {
  job: AckReconcileJobRow;
  context: AckReconcileContext;
}

export type SampleInsertResult = "stored" | "duplicate" | "table_missing";

export interface AckReconcileDeps {
  mode(): SubmitAckReconcileMode;
  now(): Date;
  listCandidates(now: Date, take: number): Promise<AckReconcileCandidate[]>;
  /// 这些任务的余额采样；null = 表还没建
  readSamples(jobIds: string[]): Promise<BalanceSampleRow[] | null>;
  readBalance(): Promise<number | null>;
  /// 除这条任务外，since 到 now 之间有没有别的会扣点 / 退点的 Shuyu 活动
  otherActivity(input: { jobId: string; since: Date; now: Date }): Promise<boolean>;
  expectedPoints(job: AckReconcileJobRow): Promise<number | null>;
  insertSample(row: BalanceSampleRow): Promise<SampleInsertResult>;
  claim(job: AckReconcileJobRow, now: Date): Promise<boolean>;
  resubmit(job: AckReconcileJobRow, now: Date): Promise<SameKeyResubmitResult>;
  reject(job: AckReconcileJobRow, now: Date): Promise<boolean>;
  alertCharged(job: AckReconcileJobRow, delta: number | null, expected: number | null): Promise<void>;
}

export interface AckReconcileTickResult {
  mode: SubmitAckReconcileMode;
  considered: number;
  verdicts: number;
  rejected: number;
  adopted: number;
  resubmitRejected: number;
  stillUnknown: number;
  stoppedBecause: "done" | "deadline";
}

function num(value: number | null | undefined): string {
  return value == null ? "null" : String(value);
}

export async function reconcileAckUnknownSubmissions(
  input: { limit?: number; deadlineMs?: number } = {},
  deps: AckReconcileDeps = prismaAckReconcileDeps,
): Promise<AckReconcileTickResult> {
  const mode = deps.mode();
  const now = deps.now();
  const limit = input.limit ?? ACK_RECONCILE_PER_TICK;
  const result: AckReconcileTickResult = {
    mode,
    considered: 0,
    verdicts: 0,
    rejected: 0,
    adopted: 0,
    resubmitRejected: 0,
    stillUnknown: 0,
    stoppedBecause: "done",
  };
  const candidates = (await deps.listCandidates(now, CANDIDATE_SCAN)).filter(
    (candidate) => ackReconcileIneligibility(candidate.job, candidate.context, now) === null,
  );
  if (candidates.length === 0) return result;
  const samples = await deps.readSamples(candidates.map((candidate) => candidate.job.id));
  const tableMissing = samples === null;

  for (const { job } of candidates) {
    if (result.considered >= limit) break;
    const jobSamples = (samples ?? []).filter((sample) => sample.videoJobId === job.id);
    const stored = jobSamples.find((sample) => sample.reason === BALANCE_SAMPLE_REASON.reconcile);
    const hasPlan = Boolean(job.providerPlanId);

    let verdict: BalanceVerdict;
    let reference: { points: number; takenAt: Date } | null = null;
    let fresh = false;
    let delta: number | null = null;
    let expected: number | null = null;
    if (stored && isBalanceVerdict(stored.verdict)) {
      verdict = stored.verdict;
      reference = { points: stored.points, takenAt: stored.takenAt };
      /// 已经判过：只有判定之后还要动手的才继续（off 下判过就完事；balance 下只有 not_charged 要改判）
      if (ackReconcileAction(mode, verdict, hasPlan) === "observe") continue;
    } else if (tableMissing) {
      /// 表没建 = 没有提交前采样 = 判不出来；只有 on 模式还要同键重投，其余什么都不做（也不每分钟刷日志）
      if (mode !== "on") continue;
      verdict = "inconclusive";
      fresh = true;
      console.log(`${LOG} job ${job.id}: verdict=inconclusive delta=null expected=null`);
    } else {
      const pre = jobSamples.find((sample) => sample.reason === BALANCE_SAMPLE_REASON.preSubmit) ?? null;
      const takenAt = deps.now();
      const nowPoints = await deps.readBalance();
      const otherActivity = pre && nowPoints != null
        ? await deps.otherActivity({
            jobId: job.id,
            since: new Date(pre.takenAt.getTime() - OTHER_ACTIVITY_SLACK_MS),
            now: takenAt,
          })
        : false;
      expected = await deps.expectedPoints(job);
      const judged = balanceVerdict({ samplePoints: pre?.points ?? null, nowPoints, otherActivity, expectedPoints: expected });
      verdict = judged.verdict;
      delta = judged.delta;
      fresh = true;
      if (nowPoints != null) {
        const stored = await deps.insertSample({
          provider: BALANCE_SAMPLE_PROVIDER,
          points: nowPoints,
          takenAt,
          reason: BALANCE_SAMPLE_REASON.reconcile,
          videoJobId: job.id,
          verdict,
          deltaPoints: delta,
          expectedPoints: expected,
        });
        /// 另一轮已经判过、正在处理这一条
        if (stored === "duplicate") continue;
        reference = { points: nowPoints, takenAt };
      }
      console.log(`${LOG} job ${job.id}: verdict=${verdict} delta=${num(delta)} expected=${num(expected)}`);
      /// 余额没拿到：不落采样，下一轮再判；只有 on 模式这一轮就按 inconclusive 重投
      if (nowPoints == null && mode !== "on") {
        result.considered += 1;
        result.verdicts += 1;
        continue;
      }
    }
    result.considered += 1;
    if (fresh) result.verdicts += 1;

    const action = ackReconcileAction(mode, verdict, hasPlan);
    if (action === "observe") {
      if (fresh && mode !== "off" && verdict === "charged") {
        console.warn(`${LOG} job ${job.id}: balance shows this submission was charged; stays unknown (needs a human to match it with the provider)`);
        await deps.alertCharged(job, delta, expected).catch(() => undefined);
      }
      if (fresh && mode === "on" && !hasPlan) {
        console.warn(`${LOG} job ${job.id}: no recorded plan, cannot rebuild the identical request; stays unknown`);
      }
      continue;
    }
    if (action === "reject") {
      if (await deps.reject(job, now)) {
        result.rejected += 1;
        console.log(`${LOG} job ${job.id}: rejected (balance shows no charge)`);
      }
      continue;
    }

    /// 同键重投：时间不够就留到下一轮（判定已经存下，下一轮直接用）
    if (input.deadlineMs !== undefined && deps.now().getTime() + ACK_RESUBMIT_BUDGET_MS > input.deadlineMs) {
      result.stoppedBecause = "deadline";
      break;
    }
    if (!(await deps.claim(job, deps.now()))) continue;
    const outcome = await deps.resubmit(job, deps.now());
    if (outcome.outcome === "adopted") {
      result.adopted += 1;
      console.log(`${LOG} job ${job.id}: adopted`);
      await recordChargedAgain(job, reference, deps);
    } else if (outcome.outcome === "rejected") {
      result.resubmitRejected += 1;
      console.log(`${LOG} job ${job.id}: rejected`);
    } else {
      result.stillUnknown += 1;
      console.log(`${LOG} job ${job.id}: still unknown`);
    }
  }
  return result;
}

/** 重投受理后再看一次余额：又少了一条的点数 = 这次重投自己扣了点（结合前面的 verdict 判断供应商认不认幂等键） */
async function recordChargedAgain(
  job: AckReconcileJobRow,
  reference: { points: number; takenAt: Date } | null,
  deps: AckReconcileDeps,
): Promise<void> {
  try {
    const takenAt = deps.now();
    const postPoints = await deps.readBalance();
    const otherActivity = reference && postPoints != null
      ? await deps.otherActivity({
          jobId: job.id,
          since: new Date(reference.takenAt.getTime() - OTHER_ACTIVITY_SLACK_MS),
          now: takenAt,
        })
      : false;
    const expected = await deps.expectedPoints(job);
    const judged = balanceVerdict({
      samplePoints: reference?.points ?? null,
      nowPoints: postPoints,
      otherActivity,
      expectedPoints: expected,
    });
    const label = chargedAgainLabel(judged.verdict);
    if (postPoints != null) {
      await deps.insertSample({
        provider: BALANCE_SAMPLE_PROVIDER,
        points: postPoints,
        takenAt,
        reason: BALANCE_SAMPLE_REASON.postResubmit,
        videoJobId: job.id,
        verdict: label,
        deltaPoints: judged.delta,
        expectedPoints: expected,
      });
    }
    console.log(`${LOG} job ${job.id}: resubmit charged_again=${label} delta=${num(judged.delta)} expected=${num(expected)}`);
  } catch {
    console.log(`${LOG} job ${job.id}: resubmit charged_again=unknown delta=null expected=null`);
  }
}

// ---------------------------------------------------------------------------
// 机器任务的完成回调：开关打开时，窗口内还可能变的确认未知先别报 failed
// ---------------------------------------------------------------------------

export interface AckReconcilePendingDeps {
  mode(): SubmitAckReconcileMode;
  listJobs(briefId: string, now: Date): Promise<AckReconcileJobRow[]>;
  readSamples(jobIds: string[]): Promise<BalanceSampleRow[] | null>;
}

/**
 * 这条视频有没有「对账还可能改结果」的确认未知段：开关 off 永远 false。失败还不到 3 分钟的也算；
 * 已经判过、而且按现在的开关判定之后不再动手的（balance 下 charged / inconclusive）不算。
 */
export async function ackReconcileMayChangeBrief(
  briefId: string,
  now: Date,
  deps: AckReconcilePendingDeps = prismaPendingDeps,
): Promise<boolean> {
  const mode = deps.mode();
  if (!ackReconcileCanChangeOutcome(mode)) return false;
  const jobs = (await deps.listJobs(briefId, now)).filter(
    (job) => ackReconcileIneligibility(job, null, now, { ignoreMinAge: true }) === null,
  );
  if (jobs.length === 0) return false;
  const samples = await deps.readSamples(jobs.map((job) => job.id)).catch(() => null);
  return jobs.some((job) => {
    const stored = samples?.find(
      (sample) => sample.videoJobId === job.id && sample.reason === BALANCE_SAMPLE_REASON.reconcile,
    );
    if (!stored || !isBalanceVerdict(stored.verdict)) return true;
    return ackReconcileAction(mode, stored.verdict, Boolean(job.providerPlanId)) !== "observe";
  });
}

// ---------------------------------------------------------------------------
// Prisma 实现
// ---------------------------------------------------------------------------

/** 任务行这一侧的候选条件（窗口按 finishedAt；所在那一单的状态在 JS 里按纯函数再判） */
function candidateJobWhere(now: Date) {
  return {
    status: VideoJobStatus.FAILED,
    submissionState: ProviderSubmissionState.ACK_UNKNOWN,
    submissionErrorClass: ACK_RECONCILE_ERROR_CLASS,
    submitAttempts: 1,
    externalJobId: null,
    providerRequestKey: { not: null },
    videoRouteSnapshot: ACK_RECONCILE_ROUTE,
    videoProviderAdapterSnapshot: ACK_RECONCILE_ADAPTER,
    videoBriefId: { not: null },
    batchJobId: null,
    finalVideoId: { not: null },
    segmentIndex: { not: null },
    replacesJobId: null,
    supersededAt: null,
    finishedAt: { gte: new Date(now.getTime() - ACK_RECONCILE_WINDOW_MS) },
  };
}

async function prismaOtherActivity({ jobId, since, now }: { jobId: string; since: Date; now: Date }): Promise<boolean> {
  /// 会动这个账户余额的我们这边的活动：窗口内的提交、此刻还在供应商那边跑的任务（可能失败退点）、
  /// 窗口内落成失败 / 取消的任务（可能已退点）。外部脚本（导演命令行）和人工充值看不见——判定因此偏保守。
  const jobs = await db.videoJob.count({
    where: {
      id: { not: jobId },
      videoProviderAdapterSnapshot: ACK_RECONCILE_ADAPTER,
      OR: [
        { submittedAt: { gte: since, lte: now } },
        { status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.PAUSED, VideoJobStatus.RUNNING] }, externalJobId: { not: null } },
        { submissionState: ProviderSubmissionState.SUBMITTING, status: { in: [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING] } },
        { status: { in: [VideoJobStatus.FAILED, VideoJobStatus.CANCELLED] }, finishedAt: { gte: since } },
      ],
    },
  });
  if (jobs > 0) return true;
  const frames = await db.storyboardFrame.count({
    where: {
      provider: ACK_RECONCILE_ADAPTER,
      OR: [
        { submittedAt: { gte: since, lte: now } },
        { status: { in: [StoryboardFrameStatus.QUEUED, StoryboardFrameStatus.PROCESSING] }, submittedAt: { not: null } },
        { status: StoryboardFrameStatus.FAILED, updatedAt: { gte: since } },
      ],
    },
  });
  return frames > 0;
}

export const prismaAckReconcileDeps: AckReconcileDeps = {
  mode: () => submitAckReconcileMode(),
  now: () => new Date(),
  async listCandidates(now, take) {
    const rows = await db.videoJob.findMany({
      where: candidateJobWhere(now),
      select: {
        ...ACK_RECONCILE_JOB_SELECT,
        videoBrief: {
          select: {
            takedownAt: true,
            videoJobs: { where: { submissionErrorClass: CUSTOMER_CANCELLED_CLASS }, select: { id: true }, take: 1 },
            contentAngle: {
              select: {
                round: {
                  select: {
                    deliveryOrder: { select: { status: true, createdBy: { select: { disabledAt: true } } } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { finishedAt: "asc" },
      take,
    });
    return rows.map(({ videoBrief, ...job }) => {
      const order = videoBrief?.contentAngle.round.deliveryOrder ?? null;
      return {
        job,
        context: {
          briefTakenDown: !videoBrief || videoBrief.takedownAt != null,
          orderCancelled: !order || order.status === "CANCELLED",
          customerCancelled: (videoBrief?.videoJobs.length ?? 0) > 0,
          /// 没有下单人的单不碰（拿不准是谁的账户）
          ownerDisabled: !order?.createdBy || order.createdBy.disabledAt != null,
        },
      };
    });
  },
  readSamples: readBalanceSamplesForJobs,
  readBalance: () => readShuyuBalancePoints(8_000),
  otherActivity: prismaOtherActivity,
  async expectedPoints(job) {
    if (job.providerUnitPoints != null) return job.providerUnitPoints;
    return resolveVideoRouteUnitPoints(ACK_RECONCILE_ROUTE, job.segmentDurationSec ?? 15, job.providerPlanId);
  },
  async insertSample(row) {
    try {
      await db.providerBalanceSample.create({ data: row });
      return "stored";
    } catch (error) {
      if (isUniqueViolation(error)) return "duplicate";
      if (isMissingTableError(error)) return "table_missing";
      throw error;
    }
  },
  claim: (job, now) => claimAckUnknownForSameKeyResubmit(job, now),
  resubmit: (job, now) => resubmitClaimedAckUnknownJob(job, now),
  reject: (job, now) => rejectAckUnknownByBalanceVerdict(job, now),
  async alertCharged(job, delta, expected) {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "submit_ack_unknown",
      dedupeKey: `submit-ack-unknown-charged:${job.id}`,
      window: "day",
      title: "提交确认未知的任务：余额显示已经扣点",
      lines: [
        `任务 ${job.id}：余额差 ${num(delta)} 点，与这条的预期 ${num(expected)} 点相符——供应商多半已经建单`,
        "系统不会自动重投（开关是 balance）：需要人工到供应商那边找到这条任务；找不到再让商家重提",
      ],
    });
  },
};

const prismaPendingDeps: AckReconcilePendingDeps = {
  mode: () => submitAckReconcileMode(),
  async listJobs(briefId, now) {
    return db.videoJob.findMany({
      where: { ...candidateJobWhere(now), videoBriefId: briefId },
      select: ACK_RECONCILE_JOB_SELECT,
    });
  },
  readSamples: readBalanceSamplesForJobs,
};
