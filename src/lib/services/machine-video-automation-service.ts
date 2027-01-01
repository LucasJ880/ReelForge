import type { Session } from "next-auth";
import { isInternalRole, normalizeUserTypeForRole } from "@/lib/auth-role-policy";
import {
  customerApiErrorCodes,
  customerRecoveryActions,
  isCustomerRecoverySemanticallyValid,
  type CustomerApiErrorCode,
  type CustomerRecoveryAction,
} from "@/lib/contracts/customer-api";
import type { MachineVideoTaskView } from "@/lib/contracts/machine-video-api";
import { isDemoAccountEmail } from "@/lib/demo-account";
import { db } from "@/lib/db";
import { isMissingTableError } from "@/lib/prisma-errors";
import {
  MACHINE_AUTOMATION_ACTIVE_STATES,
  machineAutoDispatchIdempotencyKey,
  machineAutoStartBucketKey,
  machineAutoStoryboardIdempotencyKey,
  machineTaskTombstoneKey,
} from "@/lib/machine-video-auto-start";
import {
  MACHINE_CALLBACK_WATCH_INTERVAL_MS,
  MACHINE_CALLBACK_WATCH_MAX_AGE_MS,
  buildMachineCallbackPayload,
  deliverMachineCallback,
  nextMachineCallbackAttemptAt,
  readMachineCallbackConfig,
  type MachineCallbackConfig,
  type MachineCallbackDeliveryResult,
  type MachineCallbackPayload,
} from "@/lib/machine-video-callback";
import {
  MachineVideoTaskError,
  attachMachineVideoTaskStoryboard,
  readMachineVideoTask,
} from "@/lib/services/machine-video-task-service";
import { MACHINE_AUTO_STORYBOARD_FAILED } from "@/lib/services/machine-video-task-status";
import { SHUYU_VIDEO_SUBMIT_TIMEOUT_MS } from "@/lib/providers/shuyu";
import { ackReconcileMayChangeBrief } from "@/lib/services/ack-reconcile-service";
import { releaseRateLimit } from "@/lib/services/rate-limit-service";
import { cancelUnifiedOrderForUser } from "@/lib/services/single-video-cancel-service";
import { executeVideoDispatch } from "@/lib/services/video-dispatch-runner";
import {
  MachineDispatchRequestError,
  buildMachineDispatchRequest,
} from "@/lib/video-generation/machine-dispatch-request";
import {
  StoryboardRequestError,
  cancelStoryboardRun,
  createStoryboardRun,
  regenerateStoryboardFrame,
} from "@/lib/video-generation/storyboard-service";

/**
 * 机器开拍的驱动器（2026-11-30）。每分钟由 `/api/cron/machine-video-auto` 调一次。
 *
 *   QUEUED      → 复核绑定账号 → 建故事板（AUTO 批准，只出一张开场画面）→ STORYBOARD
 *   STORYBOARD  → 等开场画面：APPROVED 就派发；没等到结果的重画一次；画不了 / CANCELLED 就停
 *   DISPATCHING → 用与创作台同一个 executeVideoDispatch 派发；幂等键只由任务 id 决定 → DISPATCHED。
 *                 供应商暂时接不了单的，隔一阵用同一个键再交；两次之间可以取消
 *   DISPATCHED / FAILED / CANCELLED → 只剩完成回调（配了才发）
 *
 * 每一步都是带源状态的条件更新：两轮重叠的定时任务不会同时处理一行，被取消的任务不会被驱动器救活。
 * 日志前缀 `[machine-auto]`；不记令牌、供应商任务号和供应商原始报错。
 */

const LOG = "[machine-auto]";

export const MACHINE_AUTO_STORYBOARD_MAX_ATTEMPTS = 3;
export const MACHINE_AUTO_DISPATCH_MAX_ATTEMPTS = 5;
/// 第 n 次可重试的失败之后隔多久再试（分钟）
const STORYBOARD_BACKOFF_MINUTES = [2, 10, 30];
const DISPATCH_BACKOFF_MINUTES = [1, 3, 10, 30, 60];
/// 等开场画面出来时多久看一次
const STORYBOARD_WAIT_MS = 30_000;
/// 写镜头脚本最长约 200 秒：剩余时间不够就这一轮不开始新的故事板
const STORYBOARD_MIN_REMAINING_MS = 230_000;
/// 派发里最慢的一步是向供应商提交（确认上限 SHUYU_VIDEO_SUBMIT_TIMEOUT_MS = 90 秒）：剩余时间至少要够它再加一分钟
/// （查价目 / 余额、写库、同键重投的退避）。11-30 第一条真机任务就是在提交那一步被 45 秒的上限掐断的
export const DISPATCH_MIN_REMAINING_MS = SHUYU_VIDEO_SUBMIT_TIMEOUT_MS + 60_000;
const CALLBACK_MIN_REMAINING_MS = 15_000;
/// 租约：比单步最长耗时长一些；进程中途死掉，过期后下一轮接手（幂等键保证不重复提交）
const STORYBOARD_LEASE_MS = 6 * 60_000;
const DISPATCH_LEASE_MS = 5 * 60_000;
const CALLBACK_LEASE_MS = 60_000;
const CANCEL_LEASE_MS = 60_000;

export const MACHINE_AUTO_STORYBOARD_PURPOSE = "machine-auto-storyboard";

export interface MachineAutomationRecord {
  id: string;
  taskId: string;
  userId: string;
  state: string;
  styleTemplateId: string | null;
  attempts: number;
  nextAttemptAt: Date | null;
  leaseUntil: Date | null;
  weeklyWindowKey: string | null;
  weeklySlotReleased: boolean;
  callbackState: string | null;
  callbackAttempts: number;
  callbackNextAt: Date | null;
  callbackLastStatus: string | null;
  createdAt: Date;
}

export interface MachineAutomationTask {
  id: string;
  userId: string;
  idempotencyKey: string;
  prompt: string;
  voiceoverScript: string | null;
  durationSec: number;
  aspectRatio: string;
  assetIds: string[];
  storyboardRunId: string | null;
}

export type MachineAutomationUpdate = Partial<{
  state: string;
  attempts: number;
  nextAttemptAt: Date | null;
  leaseUntil: Date | null;
  failureCode: string | null;
  failureMessage: string | null;
  failureRetryable: boolean | null;
  failureAction: string | null;
  weeklySlotReleased: boolean;
  callbackState: string | null;
  callbackAttempts: number;
  callbackNextAt: Date | null;
  callbackDeliveredAt: Date | null;
  callbackLastStatus: string | null;
}>;

export type MachineUserCheck = { ok: true; actor: Session } | { ok: false };

export interface MachineStoryboardStatus {
  status: string;
  videoBriefId: string | null;
  /// 当前那张开场画面（机器开拍只出一张）
  openingFrame?: { id: string; attempt: number; errorCode: string | null; externalTaskId: string | null } | null;
}

export interface MachineAutomationDeps {
  now(): Date;
  listDue(input: { now: Date; limit: number; includeCallbacks: boolean }): Promise<MachineAutomationRecord[]>;
  /// 条件认领：状态仍是 expectedState 且没有有效租约时才写上租约
  claim(id: string, expectedState: string, now: Date, leaseUntil: Date): Promise<boolean>;
  /// 条件更新：状态仍是 expectedState 才写
  update(id: string, expectedState: string, data: MachineAutomationUpdate): Promise<boolean>;
  readState(id: string): Promise<string | null>;
  readTask(taskId: string): Promise<MachineAutomationTask | null>;
  checkUser(userId: string, now: Date): Promise<MachineUserCheck>;
  createStoryboard(input: {
    userId: string;
    idempotencyKey: string;
    prompt: string;
    durationSec: number;
    aspectRatio: "9:16" | "16:9" | "1:1";
    sourceAssetIds: string[];
    voiceoverScript: string | null;
    styleTemplateId: string | null;
  }): Promise<{ id: string }>;
  attachStoryboard(input: { userId: string; taskId: string; storyboardRunId: string }): Promise<void>;
  readStoryboardStatus(runId: string, userId: string): Promise<MachineStoryboardStatus | null>;
  /// 原样重画开场画面；这一轮的状态刚变了、不能画，返回 false
  redrawOpeningFrame(input: { runId: string; userId: string; frameId: string }): Promise<boolean>;
  cancelStoryboard(runId: string, userId: string): Promise<void>;
  dispatch(input: { actor: Session; idempotencyKey: string; body: unknown }): Promise<{ status: number; body: unknown }>;
  releaseWeeklySlot(bucketKey: string, windowKey: string): Promise<void>;
  readView(userId: string, taskId: string): Promise<MachineVideoTaskView | null>;
  callbackConfig(): MachineCallbackConfig | null;
  deliverCallback(input: { config: MachineCallbackConfig; payload: MachineCallbackPayload; now: Date }): Promise<MachineCallbackDeliveryResult>;
  /// 提交确认未知的对账（开关 balance / on）在窗口内还可能改这条视频的结果；不带 = 永不等
  ackReconcileMayChange?(briefId: string, now: Date): Promise<boolean>;
}

export interface MachineAutomationTickResult {
  outcome: "ok" | "idle" | "table_missing";
  claimed: number;
  storyboardsStarted: number;
  dispatched: number;
  failed: number;
  waiting: number;
  callbacksDelivered: number;
  callbacksFailed: number;
  callbacks: "enabled" | "disabled";
  stoppedBecause: "done" | "deadline";
}

interface StoredFailure {
  code: CustomerApiErrorCode;
  message: string;
  retryable: boolean;
  action: CustomerRecoveryAction;
}

function failureData(failure: StoredFailure): MachineAutomationUpdate {
  const safe = isCustomerRecoverySemanticallyValid(failure)
    ? failure
    : { code: "INTERNAL_ERROR" as const, message: failure.message, retryable: false, action: "contact_support" as const };
  return {
    failureCode: safe.code,
    failureMessage: safe.message,
    failureRetryable: safe.retryable,
    failureAction: safe.action,
  };
}

function backoff(minutes: readonly number[], attempts: number, now: Date): Date {
  const step = minutes[Math.min(attempts, minutes.length) - 1] ?? minutes[minutes.length - 1];
  return new Date(now.getTime() + step * 60_000);
}

const ACCOUNT_UNAVAILABLE: StoredFailure = {
  code: "FORBIDDEN",
  message: "绑定账号当前不能开拍（已停用、演示账号或工作区未就绪），视频没有开拍。",
  retryable: false,
  action: "contact_support",
};

const TASK_MISSING: StoredFailure = {
  code: "INTERNAL_ERROR",
  message: "这个任务的记录不完整，视频没有开拍，请联系支持核对。",
  retryable: false,
  action: "contact_support",
};

const STORYBOARD_WRITER_EXHAUSTED: StoredFailure = {
  code: "SERVICE_UNAVAILABLE",
  message: "AI 导演连续几次没能写出镜头脚本，视频没有开拍，也没有扣视频额度。请稍后用新的提交标识重新创建任务。",
  retryable: true,
  action: "retry",
};

/// 不是商品图或描述的问题，别让对方去改它们
const OPENING_FRAME_TIMED_OUT: StoredFailure = {
  code: "PROVIDER_TIMEOUT",
  message: "开场画面画了两次都没等到结果，视频没有开拍，也没有扣视频额度。请过一会儿用新的提交标识重新创建任务。",
  retryable: true,
  action: "retry",
};

const DISPATCH_STATE_UNKNOWN: StoredFailure = {
  code: "SUBMISSION_ACK_UNKNOWN",
  message: "提交视频生成的结果一直没能确认。为避免重复计费，系统不会再自动提交，请联系支持核对。",
  retryable: false,
  action: "contact_support",
};

function storyboardErrorFailure(error: StoryboardRequestError): StoredFailure {
  if (error.status === 404) {
    return { code: "RESOURCE_NOT_FOUND", message: error.message, retryable: false, action: "contact_support" };
  }
  if (error.status === 409) {
    return { code: "INVALID_STATE", message: error.message, retryable: false, action: "contact_support" };
  }
  return { code: "VALIDATION_FAILED", message: error.message, retryable: false, action: "fix_request" };
}

function isRetryableStoryboardError(error: unknown): boolean {
  if (error instanceof StoryboardRequestError) {
    return error.code === "DIRECTOR_SCRIPT_FAILED" || error.status >= 500;
  }
  return !(error instanceof MachineVideoTaskError);
}

/** 派发失败体是客户 API 错误；只取四个字段，别的（额度明细、拦截原因）不存。 */
export function readDispatchFailure(body: unknown): StoredFailure | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const code = record.code;
  const message = record.error;
  const retryable = record.retryable;
  const action = record.action;
  if (
    typeof code !== "string" ||
    !(customerApiErrorCodes as readonly string[]).includes(code) ||
    typeof message !== "string" ||
    !message.trim() ||
    typeof retryable !== "boolean" ||
    typeof action !== "string" ||
    !(customerRecoveryActions as readonly string[]).includes(action)
  ) {
    return null;
  }
  return {
    code: code as CustomerApiErrorCode,
    message: message.trim(),
    retryable,
    action: action as CustomerRecoveryAction,
  };
}

function isAspectRatio(value: string): value is "9:16" | "16:9" | "1:1" {
  return value === "9:16" || value === "16:9" || value === "1:1";
}

export async function advanceMachineVideoAutomations(
  input: { limit?: number; deadlineMs: number },
  deps: MachineAutomationDeps = prismaDeps,
): Promise<MachineAutomationTickResult> {
  const callbackConfig = deps.callbackConfig();
  const result: MachineAutomationTickResult = {
    outcome: "idle",
    claimed: 0,
    storyboardsStarted: 0,
    dispatched: 0,
    failed: 0,
    waiting: 0,
    callbacksDelivered: 0,
    callbacksFailed: 0,
    callbacks: callbackConfig ? "enabled" : "disabled",
    stoppedBecause: "done",
  };
  let due: MachineAutomationRecord[];
  try {
    due = await deps.listDue({ now: deps.now(), limit: input.limit ?? 20, includeCallbacks: callbackConfig != null });
  } catch (error) {
    if (isMissingTableError(error)) {
      console.warn(`${LOG} automation table missing; run the migration before enabling auto-start`);
      return { ...result, outcome: "table_missing" };
    }
    throw error;
  }
  if (due.length === 0) return result;
  result.outcome = "ok";
  let storyboardStartedThisTick = false;

  for (const row of due) {
    const remaining = input.deadlineMs - deps.now().getTime();
    if (remaining < CALLBACK_MIN_REMAINING_MS) {
      result.stoppedBecause = "deadline";
      break;
    }
    try {
      if (row.state === "QUEUED") {
        /// 写镜头脚本最长约 200 秒：每轮最多开一条，时间不够留给下一轮
        if (storyboardStartedThisTick || remaining < STORYBOARD_MIN_REMAINING_MS) continue;
        const now = deps.now();
        if (!(await deps.claim(row.id, "QUEUED", now, new Date(now.getTime() + STORYBOARD_LEASE_MS)))) continue;
        result.claimed += 1;
        storyboardStartedThisTick = true;
        await advanceQueued(row, deps, result);
      } else if (row.state === "STORYBOARD") {
        if (remaining < DISPATCH_MIN_REMAINING_MS) continue;
        const now = deps.now();
        if (!(await deps.claim(row.id, "STORYBOARD", now, new Date(now.getTime() + DISPATCH_LEASE_MS)))) continue;
        result.claimed += 1;
        await advanceStoryboard(row, deps, result);
      } else if (row.state === "DISPATCHING") {
        if (remaining < DISPATCH_MIN_REMAINING_MS) continue;
        const now = deps.now();
        if (!(await deps.claim(row.id, "DISPATCHING", now, new Date(now.getTime() + DISPATCH_LEASE_MS)))) continue;
        result.claimed += 1;
        await advanceDispatching(row, deps, result);
      } else if (callbackConfig) {
        const now = deps.now();
        if (!(await deps.claim(row.id, row.state, now, new Date(now.getTime() + CALLBACK_LEASE_MS)))) continue;
        result.claimed += 1;
        await advanceCallback(row, callbackConfig, deps, result);
      }
    } catch (error) {
      /// 单条出错不拖垮整轮：租约到期后下一轮接手。只记错误类名，不记原文（可能带供应商细节）
      console.error(`${LOG} task ${row.taskId}: unexpected ${error instanceof Error ? error.name : "error"} in ${row.state}`);
    }
  }
  return result;
}

async function failAutomation(
  row: MachineAutomationRecord,
  fromState: string,
  failure: StoredFailure,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
  options: { releaseSlot: boolean },
): Promise<void> {
  const moved = await deps.update(row.id, fromState, {
    state: "FAILED",
    leaseUntil: null,
    nextAttemptAt: null,
    ...failureData(failure),
  });
  if (!moved) return;
  result.failed += 1;
  console.warn(`${LOG} task ${row.taskId}: ${fromState} -> FAILED (${failure.code})`);
  if (options.releaseSlot) await releaseSlotOnce(row, "FAILED", deps);
}

/** 名额只还一次：先条件地把 weeklySlotReleased 置真，置成功的那一方去还。 */
export async function releaseSlotOnce(
  row: Pick<MachineAutomationRecord, "id" | "taskId" | "userId" | "weeklyWindowKey" | "weeklySlotReleased">,
  currentState: string,
  deps: Pick<MachineAutomationDeps, "update" | "releaseWeeklySlot">,
): Promise<void> {
  if (!row.weeklyWindowKey || row.weeklySlotReleased) return;
  const marked = await deps.update(row.id, currentState, { weeklySlotReleased: true });
  if (!marked) return;
  try {
    await deps.releaseWeeklySlot(machineAutoStartBucketKey(row.userId), row.weeklyWindowKey);
  } catch {
    console.error(`${LOG} task ${row.taskId}: weekly slot release failed`);
  }
}

async function retryOrFail(
  row: MachineAutomationRecord,
  fromState: "QUEUED" | "DISPATCHING",
  exhausted: StoredFailure,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<void> {
  const attempts = row.attempts + 1;
  const max = fromState === "QUEUED" ? MACHINE_AUTO_STORYBOARD_MAX_ATTEMPTS : MACHINE_AUTO_DISPATCH_MAX_ATTEMPTS;
  if (attempts >= max) {
    await failAutomation(row, fromState, exhausted, deps, result, { releaseSlot: fromState === "QUEUED" });
    return;
  }
  const now = deps.now();
  const next = backoff(fromState === "QUEUED" ? STORYBOARD_BACKOFF_MINUTES : DISPATCH_BACKOFF_MINUTES, attempts, now);
  await deps.update(row.id, fromState, { attempts, nextAttemptAt: next, leaseUntil: null });
  result.waiting += 1;
  console.warn(`${LOG} task ${row.taskId}: ${fromState} retry ${attempts}/${max} scheduled`);
}

async function advanceQueued(
  row: MachineAutomationRecord,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<void> {
  const task = await deps.readTask(row.taskId);
  if (!task || task.userId !== row.userId || !isAspectRatio(task.aspectRatio)) {
    await failAutomation(row, "QUEUED", TASK_MISSING, deps, result, { releaseSlot: true });
    return;
  }
  const user = await deps.checkUser(row.userId, deps.now());
  if (!user.ok) {
    await failAutomation(row, "QUEUED", ACCOUNT_UNAVAILABLE, deps, result, { releaseSlot: true });
    return;
  }

  let runId = task.storyboardRunId;
  if (!runId) {
    try {
      const run = await deps.createStoryboard({
        userId: task.userId,
        idempotencyKey: machineAutoStoryboardIdempotencyKey(task.id),
        prompt: task.prompt,
        durationSec: task.durationSec,
        aspectRatio: task.aspectRatio,
        sourceAssetIds: task.assetIds,
        voiceoverScript: task.voiceoverScript,
        styleTemplateId: row.styleTemplateId,
      });
      runId = run.id;
      result.storyboardsStarted += 1;
    } catch (error) {
      if (isRetryableStoryboardError(error)) {
        const exhausted =
          error instanceof StoryboardRequestError && error.code === "DIRECTOR_SCRIPT_FAILED"
            ? STORYBOARD_WRITER_EXHAUSTED
            : { ...STORYBOARD_WRITER_EXHAUSTED, code: "INTERNAL_ERROR" as const, message: "开场画面一直没能开始生成，视频没有开拍，也没有扣视频额度。请稍后用新的提交标识重新创建任务。" };
        console.warn(`${LOG} task ${row.taskId}: storyboard create failed (${error instanceof StoryboardRequestError ? error.code : "error"})`);
        await retryOrFail(row, "QUEUED", exhausted, deps, result);
        return;
      }
      const failure = error instanceof StoryboardRequestError
        ? storyboardErrorFailure(error)
        : TASK_MISSING;
      await failAutomation(row, "QUEUED", failure, deps, result, { releaseSlot: true });
      return;
    }
    try {
      await deps.attachStoryboard({ userId: task.userId, taskId: task.id, storyboardRunId: runId });
    } catch (error) {
      if (!(error instanceof MachineVideoTaskError)) throw error;
      /// 有人先在创作台给这个任务建了故事板：用已经挂上的那一轮，自己这一轮取消（不再出图）
      const current = await deps.readTask(task.id);
      const attached = current?.storyboardRunId ?? null;
      if (!attached) throw error;
      if (attached !== runId) {
        await deps.cancelStoryboard(runId, task.userId).catch(() => undefined);
        runId = attached;
      }
    }
  }

  const moved = await deps.update(row.id, "QUEUED", {
    state: "STORYBOARD",
    attempts: 0,
    nextAttemptAt: new Date(deps.now().getTime() + STORYBOARD_WAIT_MS),
    leaseUntil: null,
  });
  if (!moved) {
    /// 写脚本的这段时间里任务被取消了：不救活，把刚建的故事板也停掉
    const state = await deps.readState(row.id);
    if (state === "CANCELLED") {
      await deps.cancelStoryboard(runId, task.userId).catch(() => undefined);
      console.log(`${LOG} task ${row.taskId}: cancelled while the storyboard was being created`);
    }
    return;
  }
  console.log(`${LOG} task ${row.taskId}: QUEUED -> STORYBOARD`);
}

async function advanceStoryboard(
  row: MachineAutomationRecord,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<void> {
  const task = await deps.readTask(row.taskId);
  const run = task?.storyboardRunId ? await deps.readStoryboardStatus(task.storyboardRunId, row.userId) : null;
  if (!task?.storyboardRunId || !run) {
    await failAutomation(row, "STORYBOARD", TASK_MISSING, deps, result, { releaseSlot: false });
    return;
  }
  if (run.status === "CANCELLED") {
    if (await deps.update(row.id, "STORYBOARD", { state: "CANCELLED", leaseUntil: null, nextAttemptAt: null })) {
      console.log(`${LOG} task ${row.taskId}: storyboard cancelled -> CANCELLED`);
    }
    return;
  }
  if (run.status === "FAILED") {
    await advanceFailedStoryboard(row, task.storyboardRunId, run, deps, result);
    return;
  }
  if (run.status !== "APPROVED") {
    await waitForStoryboard(row, deps, result);
    return;
  }
  /// 进入派发：租约保留（同一轮接着派发）
  if (!(await deps.update(row.id, "STORYBOARD", { state: "DISPATCHING", attempts: 0, nextAttemptAt: null }))) return;
  console.log(`${LOG} task ${row.taskId}: STORYBOARD -> DISPATCHING`);
  await advanceDispatching({ ...row, state: "DISPATCHING", attempts: 0 }, deps, result, task);
}

/** 过半分钟再看。返回 false = 任务这会儿被取消了。 */
async function waitForStoryboard(
  row: MachineAutomationRecord,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<boolean> {
  const waiting = await deps.update(row.id, "STORYBOARD", {
    nextAttemptAt: new Date(deps.now().getTime() + STORYBOARD_WAIT_MS),
    leaseUntil: null,
  });
  result.waiting += 1;
  return waiting;
}

/// 开场画面「没等到结果」的两种：画到期限还没好、交出去没收到确认（都是故事板那边记在画面上的 errorCode）
const OPENING_FRAME_UNANSWERED_CODES = ["FRAME_TIMED_OUT", "SUBMISSION_ACK_UNKNOWN"];

/** 开场画面没成。画不了的就此停下；没等到结果的原样重画一次（最多多花一张图的点数），还是没等到才算失败。 */
async function advanceFailedStoryboard(
  row: MachineAutomationRecord,
  runId: string,
  run: MachineStoryboardStatus,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<void> {
  const frame = run.openingFrame;
  if (!frame || !OPENING_FRAME_UNANSWERED_CODES.includes(frame.errorCode ?? "")) {
    await failAutomation(row, "STORYBOARD", MACHINE_AUTO_STORYBOARD_FAILED, deps, result, { releaseSlot: false });
    return;
  }
  /// 没收到确认、但留下了任务号：poll-videos 正按它查真实状态，这一轮会自己接回来
  const stillChecking = frame.errorCode === "SUBMISSION_ACK_UNKNOWN" && frame.externalTaskId !== null;
  if (!stillChecking) {
    const redrawn = frame.attempt === 1 && (await deps.redrawOpeningFrame({ runId, userId: row.userId, frameId: frame.id }));
    /// 没能重画多半是状态刚变（被取消、有人在创作台先重画了）：还停在没画成，才算到头
    if (!redrawn && (await deps.readStoryboardStatus(runId, row.userId))?.status === "FAILED") {
      await failAutomation(row, "STORYBOARD", OPENING_FRAME_TIMED_OUT, deps, result, { releaseSlot: false });
      return;
    }
    if (redrawn) console.warn(`${LOG} task ${row.taskId}: opening frame got no answer, drawing it once more`);
  }
  if (!(await waitForStoryboard(row, deps, result))) await deps.cancelStoryboard(runId, row.userId).catch(() => undefined);
}

async function advanceDispatching(
  row: MachineAutomationRecord,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
  loadedTask?: MachineAutomationTask,
): Promise<void> {
  const task = loadedTask ?? (await deps.readTask(row.taskId));
  if (!task || !task.storyboardRunId) {
    await failAutomation(row, "DISPATCHING", TASK_MISSING, deps, result, { releaseSlot: false });
    return;
  }
  const user = await deps.checkUser(row.userId, deps.now());
  if (!user.ok) {
    await failAutomation(row, "DISPATCHING", ACCOUNT_UNAVAILABLE, deps, result, { releaseSlot: false });
    return;
  }
  let request: ReturnType<typeof buildMachineDispatchRequest>;
  try {
    request = buildMachineDispatchRequest({ ...task, styleTemplateId: row.styleTemplateId });
  } catch (error) {
    if (!(error instanceof MachineDispatchRequestError)) throw error;
    await failAutomation(row, "DISPATCHING", {
      code: "VALIDATION_FAILED",
      message: "机器开拍只做 15 秒和 30 秒、9:16 / 16:9 / 1:1 的片，这个任务的参数不符合。",
      retryable: false,
      action: "fix_request",
    }, deps, result, { releaseSlot: false });
    return;
  }

  let response: { status: number; body: unknown };
  try {
    response = await deps.dispatch({
      actor: user.actor,
      idempotencyKey: machineAutoDispatchIdempotencyKey(task.id),
      body: { request, storyboardRunId: task.storyboardRunId },
    });
  } catch (error) {
    /// 派发函数自己没接住的异常：同一个幂等键重试只会回放或被登记拦住，不会重复提交
    console.error(`${LOG} task ${row.taskId}: dispatch threw ${error instanceof Error ? error.name : "error"}`);
    await retryOrFail(row, "DISPATCHING", DISPATCH_STATE_UNKNOWN, deps, result);
    return;
  }

  const filmStarted = async () => {
    if (!(await deps.update(row.id, "DISPATCHING", {
      state: "DISPATCHED",
      leaseUntil: null,
      nextAttemptAt: null,
      attempts: 0,
    }))) return;
    result.dispatched += 1;
    console.log(`${LOG} task ${row.taskId}: DISPATCHING -> DISPATCHED`);
  };
  if (response.status >= 200 && response.status < 300) {
    await filmStarted();
    return;
  }

  const failure = readDispatchFailure(response.body) ?? {
    code: "INTERNAL_ERROR" as const,
    message: "视频没能开拍，请联系支持核对。",
    retryable: false,
    action: "contact_support" as const,
  };
  console.warn(`${LOG} task ${row.taskId}: dispatch answered ${response.status} ${failure.code}`);
  const run = await deps.readStoryboardStatus(task.storyboardRunId, row.userId).catch(() => null);
  /// 片子已经建出来了（上一次提交中途断开，或者有人在创作台先开拍了）：开拍这一步到此为止，成败都看那条片
  if (run?.videoBriefId) {
    await filmStarted();
    return;
  }
  if (failure.code === "SUBMISSION_ACK_UNKNOWN") {
    /// 供应商可能已经接单：永不自动重试
    await failAutomation(row, "DISPATCHING", failure, deps, result, { releaseSlot: false });
    return;
  }
  if (failure.code === "REQUEST_IN_PROGRESS") {
    await retryOrFail(row, "DISPATCHING", DISPATCH_STATE_UNKNOWN, deps, result);
    return;
  }
  if (failure.retryable) {
    await retryOrFail(row, "DISPATCHING", failure, deps, result);
    return;
  }
  /// 故事板在派发前被取消了（取消接口先停了故事板）：记成取消而不是失败
  if (run?.status === "CANCELLED") {
    if (await deps.update(row.id, "DISPATCHING", { state: "CANCELLED", leaseUntil: null, nextAttemptAt: null })) {
      console.log(`${LOG} task ${row.taskId}: storyboard cancelled before dispatch -> CANCELLED`);
    }
    return;
  }
  await failAutomation(row, "DISPATCHING", failure, deps, result, { releaseSlot: false });
}

async function advanceCallback(
  row: MachineAutomationRecord,
  config: MachineCallbackConfig,
  deps: MachineAutomationDeps,
  result: MachineAutomationTickResult,
): Promise<void> {
  const now = deps.now();
  const view = await deps.readView(row.userId, row.taskId);
  if (!view) {
    await deps.update(row.id, row.state, { callbackState: "GAVE_UP", callbackNextAt: null, leaseUntil: null });
    return;
  }
  const payload = buildMachineCallbackPayload(view, now);
  /// 提交确认未知：开关打开时对账可能在 30 分钟内把它变回「生成中」或「可重试的失败」——先别把 failed 发出去。
  /// 已经发出去的回调不追发（首个终态规则不变）：之后变成可交付，接收方要靠轮询查询接口拿到。
  if (
    payload?.status === "failed" &&
    payload.failure?.code === "SUBMISSION_ACK_UNKNOWN" &&
    view.briefId &&
    deps.ackReconcileMayChange &&
    (await deps.ackReconcileMayChange(view.briefId, now).catch(() => false))
  ) {
    await deps.update(row.id, row.state, {
      callbackNextAt: new Date(now.getTime() + MACHINE_CALLBACK_WATCH_INTERVAL_MS),
      leaseUntil: null,
    });
    console.log(`${LOG} task ${row.taskId}: callback deferred (submission acknowledgement still reconciling)`);
    return;
  }
  if (!payload) {
    /// 还没到终态（视频在生成 / 合成）：过一会儿再看；太久了就不再盯
    const tooOld = now.getTime() - row.createdAt.getTime() > MACHINE_CALLBACK_WATCH_MAX_AGE_MS;
    await deps.update(row.id, row.state, tooOld
      ? { callbackState: "GAVE_UP", callbackNextAt: null, leaseUntil: null }
      : { callbackNextAt: new Date(now.getTime() + MACHINE_CALLBACK_WATCH_INTERVAL_MS), leaseUntil: null });
    return;
  }
  const delivery = await deps.deliverCallback({ config, payload, now });
  if (delivery.delivered) {
    await deps.update(row.id, row.state, {
      callbackState: "DELIVERED",
      callbackAttempts: row.callbackAttempts + 1,
      callbackDeliveredAt: now,
      callbackLastStatus: payload.status,
      callbackNextAt: null,
      leaseUntil: null,
    });
    result.callbacksDelivered += 1;
    console.log(`${LOG} task ${row.taskId}: callback delivered (${payload.status})`);
    return;
  }
  const attempts = row.callbackAttempts + 1;
  const next = nextMachineCallbackAttemptAt(attempts, now);
  await deps.update(row.id, row.state, {
    callbackState: next ? "PENDING" : "GAVE_UP",
    callbackAttempts: attempts,
    callbackNextAt: next,
    callbackLastStatus: payload.status,
    leaseUntil: null,
  });
  result.callbacksFailed += 1;
  console.warn(
    `${LOG} task ${row.taskId}: callback not delivered (${delivery.httpStatus ?? "network"}), attempt ${attempts}${next ? "" : ", giving up"}`,
  );
}

// ---------------------------------------------------------------------------
// 取消（铁律 #7：每一轮任务都可取消，取消清幂等键、保留素材）
// ---------------------------------------------------------------------------

export type MachineCancelOutcome =
  | { ok: true; view: MachineVideoTaskView }
  | { ok: false; status: 404 | 409; code: "RESOURCE_NOT_FOUND" | "INVALID_STATE"; message: string; action: "contact_support" | "refresh_status" };

export interface MachineCancelDeps {
  readTask(userId: string, taskId: string): Promise<MachineAutomationTask | null>;
  readAutomation(taskId: string): Promise<Pick<MachineAutomationRecord, "id" | "taskId" | "userId" | "state" | "weeklyWindowKey" | "weeklySlotReleased"> | null>;
  claim: MachineAutomationDeps["claim"];
  update(id: string, expectedState: string, data: MachineAutomationUpdate): Promise<boolean>;
  releaseWeeklySlot(bucketKey: string, windowKey: string): Promise<void>;
  readStoryboard(runId: string, userId: string): Promise<{ status: string; videoBriefId: string | null; deliveryOrderId: string | null } | null>;
  cancelStoryboard(runId: string, userId: string): Promise<void>;
  cancelOrder(userId: string, orderId: string): Promise<{ ok: true } | { ok: false; reason: "not_found" | "already_finished" }>;
  tombstoneTaskKey(taskId: string, idempotencyKey: string): Promise<void>;
  readView(userId: string, taskId: string): Promise<MachineVideoTaskView | null>;
}

const NOT_FOUND = {
  ok: false,
  status: 404,
  code: "RESOURCE_NOT_FOUND",
  message: "视频任务不存在。",
  action: "contact_support",
} as const;

function invalidState(message: string, action: "refresh_status" | "contact_support" = "refresh_status"): MachineCancelOutcome {
  return { ok: false, status: 409, code: "INVALID_STATE", message, action };
}

export async function cancelMachineVideoTaskWithDeps(
  userId: string,
  taskId: string,
  deps: MachineCancelDeps,
): Promise<MachineCancelOutcome> {
  const task = await deps.readTask(userId, taskId);
  if (!task) return NOT_FOUND;
  const automation = await deps.readAutomation(task.id);

  const finish = async (): Promise<MachineCancelOutcome> => {
    /// 腾出提交标识：同一个键可以重新提交一条新任务。素材、故事板图都保留
    await deps.tombstoneTaskKey(task.id, task.idempotencyKey);
    const view = await deps.readView(userId, task.id);
    return view ? { ok: true, view } : NOT_FOUND;
  };

  if (automation?.state === "CANCELLED") return finish();
  if (automation?.state === "DISPATCHING") {
    /// 供应商接不了单时会隔一阵再交，这中间可以取消：先拿到租约，驱动器就不会同时再交一次。拿不到 = 正在提交
    const now = new Date();
    if (!(await deps.claim(automation.id, "DISPATCHING", now, new Date(now.getTime() + CANCEL_LEASE_MS)))) {
      return invalidState("这个任务正在提交给视频生成，请过一分钟查询状态后再取消。");
    }
  }

  const run = task.storyboardRunId ? await deps.readStoryboard(task.storyboardRunId, userId) : null;

  /// 已经开拍：走成品库同一个取消（素材保留，额度按原规则返还）
  if (run?.videoBriefId) {
    if (!run.deliveryOrderId) return invalidState("这条视频的记录不完整，请在创作台的成品库里取消。", "contact_support");
    const cancelled = await deps.cancelOrder(userId, run.deliveryOrderId);
    if (!cancelled.ok) {
      if (cancelled.reason === "not_found") return NOT_FOUND;
      const view = await deps.readView(userId, task.id);
      if (view?.status === "cancelled") return finish();
      return invalidState("这条视频已经结束（已出片或已失败），不能再取消。");
    }
    if (automation) await deps.update(automation.id, automation.state, { state: "CANCELLED", leaseUntil: null, nextAttemptAt: null });
    return finish();
  }

  /// 开场画面没等到结果时驱动器会重画一次：这一轮停在没画成，不等于任务停了
  const redrawPending = automation?.state === "STORYBOARD" && run?.status === "FAILED";
  if (automation && (automation.state === "QUEUED" || automation.state === "DISPATCHING" || redrawPending)) {
    const moved = await deps.update(automation.id, automation.state, {
      state: "CANCELLED",
      leaseUntil: null,
      nextAttemptAt: null,
    });
    if (!moved) {
      /// 刚好被驱动器推进：按最新状态再判一次（只重判一次，避免绕圈）
      const latest = await deps.readAutomation(task.id);
      if (latest?.state === "CANCELLED") return finish();
      return invalidState("任务状态刚刚变化，请再取消一次。");
    }
    /// 已经出过开场画面的不退名额
    if (automation.state === "QUEUED") await releaseSlotOnce(automation, "CANCELLED", deps);
    /// 故事板一起停掉（排队中的任务：驱动器可能刚建好、还没来得及换状态）
    if (task.storyboardRunId && run && run.status !== "CANCELLED") {
      await deps.cancelStoryboard(task.storyboardRunId, userId).catch(() => undefined);
    }
    return finish();
  }

  if (run && task.storyboardRunId) {
    if (run.status === "CANCELLED") {
      if (automation && automation.state !== "CANCELLED" && automation.state !== "FAILED") {
        await deps.update(automation.id, automation.state, { state: "CANCELLED", leaseUntil: null, nextAttemptAt: null });
      }
      return finish();
    }
    if (run.status === "FAILED" || automation?.state === "FAILED") {
      return invalidState("这个任务已经停止（没开拍），不会再产生费用，不需要取消。");
    }
    try {
      await deps.cancelStoryboard(task.storyboardRunId, userId);
    } catch (error) {
      if (error instanceof StoryboardRequestError) {
        return invalidState(
          error.code === "STORYBOARD_IN_DISPATCH"
            ? "这个任务正在提交给视频生成，请过一分钟查询状态后再取消。"
            : "任务状态刚刚变化，请查询状态后再取消。",
        );
      }
      throw error;
    }
    if (automation && automation.state === "STORYBOARD") {
      await deps.update(automation.id, "STORYBOARD", { state: "CANCELLED", leaseUntil: null, nextAttemptAt: null });
    }
    return finish();
  }

  if (automation?.state === "FAILED") {
    return invalidState("这个任务已经停止（没开拍），不会再产生费用，不需要取消。");
  }
  /// 普通任务（没带 autoStart）还没建故事板：什么都没开始，没有可以取消的东西
  return invalidState("这个任务还没有开始生成，不会产生费用。不想要了直接不用它即可。");
}

// ---------------------------------------------------------------------------
// Prisma 实现
// ---------------------------------------------------------------------------

const automationSelect = {
  id: true,
  taskId: true,
  userId: true,
  state: true,
  styleTemplateId: true,
  attempts: true,
  nextAttemptAt: true,
  leaseUntil: true,
  weeklyWindowKey: true,
  weeklySlotReleased: true,
  callbackState: true,
  callbackAttempts: true,
  callbackNextAt: true,
  callbackLastStatus: true,
  createdAt: true,
} as const;

const taskSelect = {
  id: true,
  userId: true,
  idempotencyKey: true,
  prompt: true,
  voiceoverScript: true,
  durationSec: true,
  aspectRatio: true,
  assetIds: true,
  storyboardRunId: true,
} as const;

/** 和 requireUserOfTypeForGeneration + 建任务时的判断同一条规则，按库里现在的样子拼一个会话。 */
async function checkGenerationUser(userId: string, now: Date): Promise<MachineUserCheck> {
  const user = await db.adminUser.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, userType: true, disabledAt: true },
  });
  if (!user || user.disabledAt || isDemoAccountEmail(user.email)) return { ok: false };
  if (user.role === "CUSTOMER") {
    const workspace = await db.workspace.findUnique({ where: { ownerId: user.id }, select: { id: true } });
    if (!workspace) return { ok: false };
  } else if (!isInternalRole(user.role) && user.role !== "REVIEWER") {
    return { ok: false };
  }
  return {
    ok: true,
    actor: {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        image: null,
        role: user.role,
        userType: normalizeUserTypeForRole(user.userType, user.role),
      },
      expires: new Date(now.getTime() + 10 * 60_000).toISOString(),
    },
  };
}

const prismaDeps: MachineAutomationDeps = {
  now: () => new Date(),
  async listDue({ now, limit, includeCallbacks }) {
    const leaseFree = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };
    const active = {
      state: { in: [...MACHINE_AUTOMATION_ACTIVE_STATES] },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    };
    const callbacks = {
      AND: [
        { state: { in: ["DISPATCHED", "FAILED", "CANCELLED"] } },
        { OR: [{ callbackState: null }, { callbackState: "PENDING" }] },
        { OR: [{ callbackNextAt: null }, { callbackNextAt: { lte: now } }] },
        { createdAt: { gte: new Date(now.getTime() - MACHINE_CALLBACK_WATCH_MAX_AGE_MS) } },
      ],
    };
    return db.machineVideoAutomation.findMany({
      where: { AND: [leaseFree, { OR: includeCallbacks ? [active, callbacks] : [active] }] },
      orderBy: { updatedAt: "asc" },
      take: limit,
      select: automationSelect,
    });
  },
  async claim(id, expectedState, now, leaseUntil) {
    const claimed = await db.machineVideoAutomation.updateMany({
      where: { id, state: expectedState, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
      data: { leaseUntil },
    });
    return claimed.count === 1;
  },
  async update(id, expectedState, data) {
    const updated = await db.machineVideoAutomation.updateMany({ where: { id, state: expectedState }, data });
    return updated.count === 1;
  },
  async readState(id) {
    const row = await db.machineVideoAutomation.findUnique({ where: { id }, select: { state: true } });
    return row?.state ?? null;
  },
  async readTask(taskId) {
    return db.machineVideoTask.findUnique({ where: { id: taskId }, select: taskSelect });
  },
  checkUser: checkGenerationUser,
  async createStoryboard(input) {
    const run = await createStoryboardRun({
      ...input,
      approvalPolicy: "AUTO",
      purpose: MACHINE_AUTO_STORYBOARD_PURPOSE,
      /// 不是商家在创作台点的：不占每小时的故事板名额（机器开拍有自己的每周名额）
      userInitiated: false,
    });
    return { id: run.id };
  },
  attachStoryboard: attachMachineVideoTaskStoryboard,
  async readStoryboardStatus(runId, userId) {
    const run = await db.storyboardRun.findFirst({
      where: { id: runId, userId },
      select: {
        status: true,
        videoBriefId: true,
        frames: { where: { isCurrent: true }, select: { id: true, attempt: true, errorCode: true, externalTaskId: true } },
      },
    });
    return run && { status: run.status, videoBriefId: run.videoBriefId, openingFrame: run.frames[0] ?? null };
  },
  async redrawOpeningFrame(input) {
    try {
      await regenerateStoryboardFrame(input);
      return true;
    } catch (error) {
      if (error instanceof StoryboardRequestError) return false;
      throw error;
    }
  },
  async cancelStoryboard(runId, userId) {
    await cancelStoryboardRun(runId, userId);
  },
  async dispatch({ actor, idempotencyKey, body }) {
    const response = await executeVideoDispatch({ actor, idempotencyKeyHeader: idempotencyKey, body });
    return { status: response.status, body: await response.json().catch(() => null) };
  },
  releaseWeeklySlot: releaseRateLimit,
  readView: readMachineVideoTask,
  callbackConfig: () => readMachineCallbackConfig(),
  deliverCallback: (input) => deliverMachineCallback(input),
  ackReconcileMayChange: (briefId, now) => ackReconcileMayChangeBrief(briefId, now),
};

const prismaCancelDeps: MachineCancelDeps = {
  async readTask(userId, taskId) {
    return db.machineVideoTask.findFirst({ where: { id: taskId, userId }, select: taskSelect });
  },
  async readAutomation(taskId) {
    try {
      return await db.machineVideoAutomation.findUnique({
        where: { taskId },
        select: { id: true, taskId: true, userId: true, state: true, weeklyWindowKey: true, weeklySlotReleased: true },
      });
    } catch (error) {
      if (isMissingTableError(error)) return null;
      throw error;
    }
  },
  claim: prismaDeps.claim,
  update: prismaDeps.update,
  releaseWeeklySlot: releaseRateLimit,
  async readStoryboard(runId, userId) {
    const run = await db.storyboardRun.findFirst({
      where: { id: runId, userId },
      select: {
        status: true,
        videoBriefId: true,
        videoBrief: { select: { contentAngle: { select: { round: { select: { deliveryOrderId: true } } } } } },
      },
    });
    if (!run) return null;
    return {
      status: run.status,
      videoBriefId: run.videoBriefId,
      deliveryOrderId: run.videoBrief?.contentAngle.round.deliveryOrderId ?? null,
    };
  },
  async cancelStoryboard(runId, userId) {
    await cancelStoryboardRun(runId, userId);
  },
  async cancelOrder(userId, orderId) {
    const result = await cancelUnifiedOrderForUser(userId, orderId);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  },
  async tombstoneTaskKey(taskId, idempotencyKey) {
    if (idempotencyKey.includes("#cancelled:")) return;
    await db.machineVideoTask.updateMany({
      where: { id: taskId, idempotencyKey },
      data: { idempotencyKey: machineTaskTombstoneKey(taskId, idempotencyKey) },
    });
  },
  readView: readMachineVideoTask,
};

export function cancelMachineVideoTask(userId: string, taskId: string): Promise<MachineCancelOutcome> {
  return cancelMachineVideoTaskWithDeps(userId, taskId, prismaCancelDeps);
}

export const __test__ = { prismaDeps, checkGenerationUser };
