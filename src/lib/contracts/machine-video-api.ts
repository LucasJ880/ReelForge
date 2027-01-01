import { createHash } from "node:crypto";
import { z } from "zod";
import {
  customerApiErrorCodes,
  customerRecoveryActions,
  isCustomerRecoverySemanticallyValid,
} from "@/lib/contracts/customer-api";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 机器视频任务契约。
 *
 * 缺省（不带 autoStart）创建任务 ≠ 开拍。POST 只落库并返回 taskId；故事板出图和视频供应商调用
 * 仍要账号本人在创作台走既有确认 / 派发。查询只读，不补派发、不重试。
 *
 * `autoStart: true`（机器开拍，2026-11-30）：同一条任务由定时任务 `/api/cron/machine-video-auto`
 * 自动建故事板（自动确认、只出一张开场画面）并派发，走与创作台同一套派发、额度与幂等。
 * 按周限量（MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT），没配就不开放。
 */

export const MACHINE_VIDEO_DURATIONS = [15, 30, 60] as const;

export const machineVideoTaskStatusSchema = z.enum([
  "awaiting_confirmation",
  "queued",
  "running",
  "failed",
  "processing_output",
  "deliverable",
  "cancelled",
]);

export const machineVideoTaskStageSchema = z.enum([
  "needs_storyboard",
  "storyboard_generating",
  "storyboard_ready",
  "storyboard_failed",
  "storyboard_approved",
  "storyboard_cancelled",
  "video_queued",
  "video_running",
  "video_failed",
  "video_ack_unknown",
  "output_pending",
  "deliverable",
  "taken_down",
  /// 机器开拍：已排队，还没开始写镜头脚本 / 出开场画面
  "auto_pending",
  /// 机器开拍：没开拍就停下了（故事板失败、额度不足、账号不可用等），failure 说明原因
  "auto_failed",
  /// 机器开拍：开拍前被取消
  "auto_cancelled",
]);

/** 机器开拍的风格 id 上限（与 unified-input 的 styleTemplateId 同长）。 */
export const MACHINE_VIDEO_STYLE_ID_MAX = 60;

export const machineVideoCreateRequestSchema = z
  .object({
    prompt: z.string().trim().min(8).max(4000),
    voiceoverScript: z.string().trim().max(2000).nullish(),
    durationSec: z.union([z.literal(15), z.literal(30), z.literal(60)]),
    aspectRatio: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
    assetIds: z.array(z.string().trim().min(1).max(64)).max(9).default([]),
    /// 机器开拍。缺省 false：行为与哈希都和以前一样。
    autoStart: z.boolean().default(false),
    /// 风格卡 id（只在 autoStart 时有意义；null / 不带 = 自动匹配）
    styleTemplateId: z.string().trim().max(MACHINE_VIDEO_STYLE_ID_MAX).nullish(),
    /// 片子里说哪种语言（null / 不带 = 按描述猜）
    spokenLanguage: z.enum(SPOKEN_LANGUAGES).nullish(),
  })
  .strict();

/// 服务层收的形状：autoStart 可以不带（= false），与解析后的请求体兼容
export type MachineVideoCreateRequest = Omit<z.infer<typeof machineVideoCreateRequestSchema>, "autoStart"> & {
  autoStart?: boolean;
};

const httpUrlSchema = z.string().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
}, "deliverable URL must use http(s)");

export const machineVideoFailureSchema = z
  .object({
    code: z.enum(customerApiErrorCodes),
    message: z.string().min(1),
    retryable: z.boolean(),
    action: z.enum(customerRecoveryActions),
  })
  .strict();

const machineVideoTaskShape = {
  ok: z.literal(true),
  taskId: z.string().min(1),
  briefId: z.string().min(1).nullable(),
  status: machineVideoTaskStatusSchema,
  stage: machineVideoTaskStageSchema,
  started: z.boolean(),
  deliverableUrl: httpUrlSchema.nullable(),
  failure: machineVideoFailureSchema.nullable(),
  confirmationPath: z.string().min(1),
  /// 是否机器开拍的任务
  autoStart: z.boolean(),
};

function refineMachineVideoTask(
  value: {
    status: z.infer<typeof machineVideoTaskStatusSchema>;
    stage: z.infer<typeof machineVideoTaskStageSchema>;
    deliverableUrl: string | null;
    started: boolean;
    briefId: string | null;
    autoStart: boolean;
    failure: { code: z.infer<typeof machineVideoFailureSchema>["code"]; retryable: boolean; action: z.infer<typeof machineVideoFailureSchema>["action"] } | null;
  },
  context: z.RefinementCtx,
) {
  if (value.status === "deliverable" && value.deliverableUrl == null) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["deliverableUrl"],
      message: "deliverable status requires a URL",
    });
  }
  if (value.status !== "deliverable" && value.deliverableUrl != null) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["deliverableUrl"],
      message: "only a deliverable task may expose a video URL",
    });
  }
  if (!value.started && value.briefId != null) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["briefId"],
      message: "brief id exists only after filming starts",
    });
  }
  if (!value.autoStart && value.stage.startsWith("auto_")) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["stage"],
      message: "auto stages belong to auto-start tasks only",
    });
  }
  if (value.autoStart && value.status === "awaiting_confirmation") {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message: "an auto-start task never waits for confirmation",
    });
  }
  if (value.stage === "auto_failed" && (value.status !== "failed" || value.failure == null)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["failure"],
      message: "auto_failed requires a failed status with a failure",
    });
  }
  if (value.status === "deliverable" && value.failure != null) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["failure"],
      message: "a deliverable task has no failure",
    });
  }
  if (
    value.failure &&
    !isCustomerRecoverySemanticallyValid({
      code: value.failure.code,
      retryable: value.failure.retryable,
      action: value.failure.action,
    })
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["failure"],
      message: "failure recovery semantics are invalid",
    });
  }
}

export const machineVideoTaskViewSchema = z
  .object(machineVideoTaskShape)
  .strict()
  .superRefine(refineMachineVideoTask);

export type MachineVideoTaskView = z.infer<typeof machineVideoTaskViewSchema>;

export const machineVideoCreateResponseSchema = z
  .object({ ...machineVideoTaskShape, replayed: z.boolean() })
  .strict()
  .superRefine(refineMachineVideoTask);

export function machineVideoConfirmationPath(taskId: string): string {
  return `/app/create?machineTask=${encodeURIComponent(taskId)}`;
}

export function hashMachineVideoRequest(input: {
  prompt: string;
  voiceoverScript?: string | null;
  durationSec: number;
  aspectRatio: string;
  assetIds: readonly string[];
  autoStart?: boolean;
  styleTemplateId?: string | null;
  spokenLanguage?: SpokenLanguage | null;
}): string {
  const canonical: Record<string, unknown> = {
    prompt: input.prompt.trim(),
    voiceoverScript: input.voiceoverScript?.trim() || null,
    durationSec: input.durationSec,
    aspectRatio: input.aspectRatio,
    assetIds: [...new Set(input.assetIds)].sort(),
  };
  /// 只有机器开拍才把这两项算进哈希：不带 autoStart 的老请求哈希逐字节不变，老键照旧回放
  if (input.autoStart === true) {
    canonical.autoStart = true;
    canonical.styleTemplateId = input.styleTemplateId?.trim() || null;
  }
  /// 同样只在带了的时候才算，老键照旧回放
  if (input.spokenLanguage) canonical.spokenLanguage = input.spokenLanguage;
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
