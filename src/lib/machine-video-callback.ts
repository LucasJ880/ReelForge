import { createHash, createHmac } from "node:crypto";
import type { MachineVideoTaskView } from "@/lib/contracts/machine-video-api";

/**
 * 机器开拍的完成回调（2026-11-30）。只从环境变量取地址和密钥，请求里不能指定回调地址。
 *
 *   MACHINE_VIDEO_CALLBACK_URL     必须是 https
 *   MACHINE_VIDEO_CALLBACK_SECRET  ≥ 16 位，不能和 CRON_SECRET / MACHINE_VIDEO_API_TOKEN 相同
 *
 * 任一项缺失或不合格 ⇒ 不发回调（调用方静默跳过，最多每轮记一行日志）。
 * 签名：`X-Aivora-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "." + rawBody)>`。
 */

export const MACHINE_CALLBACK_EVENT = "video_task.finished";
export const MACHINE_CALLBACK_TIMEOUT_MS = 10_000;
/// 第 n 次没送到之后，隔多少分钟再试；用完就放弃
export const MACHINE_CALLBACK_RETRY_MINUTES = [1, 5, 15, 60, 180] as const;
/// 派发出去之后还没到终态时，多久再看一次
export const MACHINE_CALLBACK_WATCH_INTERVAL_MS = 60_000;
/// 派发之后这么久还没到终态，就不再盯着发回调了（查询接口照常可用）
export const MACHINE_CALLBACK_WATCH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const MIN_SECRET_LENGTH = 16;

export interface MachineCallbackConfig {
  url: string;
  secret: string;
}

export function readMachineCallbackConfig(env: NodeJS.ProcessEnv = process.env): MachineCallbackConfig | null {
  const rawUrl = env.MACHINE_VIDEO_CALLBACK_URL?.trim() ?? "";
  const secret = env.MACHINE_VIDEO_CALLBACK_SECRET?.trim() ?? "";
  if (!rawUrl || secret.length < MIN_SECRET_LENGTH) return null;
  const cron = env.CRON_SECRET?.trim() ?? "";
  const token = env.MACHINE_VIDEO_API_TOKEN?.trim() ?? "";
  if ((cron && secret === cron) || (token && secret === token)) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return { url: url.toString(), secret };
}

export type MachineCallbackStatus = "deliverable" | "failed" | "cancelled";

export function isMachineCallbackStatus(status: string): status is MachineCallbackStatus {
  return status === "deliverable" || status === "failed" || status === "cancelled";
}

export interface MachineCallbackPayload {
  event: typeof MACHINE_CALLBACK_EVENT;
  taskId: string;
  status: MachineCallbackStatus;
  stage: MachineVideoTaskView["stage"];
  deliverableUrl: string | null;
  failure: MachineVideoTaskView["failure"];
  occurredAt: string;
}

export function buildMachineCallbackPayload(view: MachineVideoTaskView, occurredAt: Date): MachineCallbackPayload | null {
  if (!isMachineCallbackStatus(view.status)) return null;
  return {
    event: MACHINE_CALLBACK_EVENT,
    taskId: view.taskId,
    status: view.status,
    stage: view.stage,
    deliverableUrl: view.deliverableUrl,
    failure: view.failure,
    occurredAt: occurredAt.toISOString(),
  };
}

/** `sha256=<hex>`；签的是 `${timestamp}.${rawBody}`，timestamp 为 unix 秒。 */
export function signMachineCallback(secret: string, timestamp: number | string, rawBody: string): string {
  const digest = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `sha256=${digest}`;
}

/** 同一任务、同一终态的投递 id 固定：接收方按它去重。 */
export function machineCallbackDeliveryId(taskId: string, status: MachineCallbackStatus): string {
  const digest = createHash("sha256").update(`${taskId}:${status}`).digest("hex").slice(0, 24);
  return `vtf_${digest}`;
}

/** 第 attempts 次（从 1 起）投递失败之后，下一次的时间；null = 不再重试。 */
export function nextMachineCallbackAttemptAt(attempts: number, now: Date): Date | null {
  const minutes = MACHINE_CALLBACK_RETRY_MINUTES[attempts - 1];
  if (minutes === undefined) return null;
  return new Date(now.getTime() + minutes * 60_000);
}

export interface MachineCallbackDeliveryResult {
  delivered: boolean;
  /// 对方的 HTTP 状态；网络错误 / 超时为 null。只进日志，不存响应体
  httpStatus: number | null;
}

export async function deliverMachineCallback(input: {
  config: MachineCallbackConfig;
  payload: MachineCallbackPayload;
  now: Date;
  fetchImpl?: typeof fetch;
}): Promise<MachineCallbackDeliveryResult> {
  const rawBody = JSON.stringify(input.payload);
  const timestamp = Math.floor(input.now.getTime() / 1000);
  const fetcher = input.fetchImpl ?? fetch;
  try {
    const response = await fetcher(input.config.url, {
      method: "POST",
      /// 不跟随跳转：签过名的请求不能被转到别的地址
      redirect: "manual",
      signal: AbortSignal.timeout(MACHINE_CALLBACK_TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        "user-agent": "Aivora-Callback/1",
        "x-aivora-timestamp": String(timestamp),
        "x-aivora-signature": signMachineCallback(input.config.secret, timestamp, rawBody),
        "x-aivora-delivery": machineCallbackDeliveryId(input.payload.taskId, input.payload.status),
      },
      body: rawBody,
    });
    await response.body?.cancel().catch(() => undefined);
    return { delivered: response.status >= 200 && response.status < 300, httpStatus: response.status };
  } catch {
    return { delivered: false, httpStatus: null };
  }
}
