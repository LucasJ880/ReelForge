import { classifyCustomerGenerationError } from "@/lib/api/customer-generation-error";
import type { CustomerGenerationError } from "@/lib/api/customer-generation-error";
import {
  machineVideoConfirmationPath,
  machineVideoFailureSchema,
  machineVideoTaskViewSchema,
  type MachineVideoTaskView,
} from "@/lib/contracts/machine-video-api";
import { isCustomerRecoverySemanticallyValid } from "@/lib/contracts/customer-api";
import { isCurrentSegmentJob } from "@/lib/video-generation/segment-redo";

export interface MachineVideoStatusJob {
  status: string;
  submissionState?: string | null;
  submissionErrorClass?: string | null;
  errorMessage?: string | null;
  userSafeError?: string | null;
  outputVideoUrl?: string | null;
  replacesJobId?: string | null;
  supersededAt?: Date | string | null;
  finalVideoId?: string | null;
}

export interface MachineVideoStatusSnapshot {
  taskId: string;
  viewerUserId: string;
  storyboard: {
    status: string;
    frameStatuses?: readonly string[];
  } | null;
  brief: {
    id: string;
    ownerUserId: string;
    status?: string | null;
    brandedVideoUrl: string | null;
    brandedAt: Date | string | null;
    takedownAt: Date | string | null;
    finalVideoUrl?: string | null;
  } | null;
  finalVideo: {
    status: "PENDING" | "STITCHING" | "READY" | "FAILED" | string;
    /// 合成好的成片地址；只有机器开拍的任务拿它当可交付（见下）
    stitchedVideoUrl?: string | null;
  } | null;
  jobs: readonly MachineVideoStatusJob[];
  /// 机器开拍的自动化记录（独立表 MachineVideoAutomation）；null / 不带 = 普通任务，投影与以前一样
  automation?: MachineVideoAutomationSnapshot | null;
}

export interface MachineVideoAutomationSnapshot {
  state: string;
  failureCode?: string | null;
  failureMessage?: string | null;
  failureRetryable?: boolean | null;
  failureAction?: string | null;
}

/** 开场画面没做出来：没开拍、没扣视频额度。驱动器落 FAILED 时用同一句。 */
export const MACHINE_AUTO_STORYBOARD_FAILED: NonNullable<MachineVideoTaskView["failure"]> = {
  code: "QUALITY_BLOCKED",
  message: "开场画面没有生成成功，视频没有开拍，也没有扣视频额度。请换一张更清楚的商品图或改一下描述，再新建一个任务。",
  retryable: false,
  action: "fix_request",
};

const AUTO_FAILURE_FALLBACK: NonNullable<MachineVideoTaskView["failure"]> = {
  code: "INTERNAL_ERROR",
  message: "这个任务没能开拍，请联系支持核对。",
  retryable: false,
  action: "contact_support",
};

function storedAutoFailure(automation: MachineVideoAutomationSnapshot): NonNullable<MachineVideoTaskView["failure"]> {
  const parsed = machineVideoFailureSchema.safeParse({
    code: automation.failureCode,
    message: automation.failureMessage?.trim() || undefined,
    retryable: automation.failureRetryable,
    action: automation.failureAction,
  });
  if (!parsed.success || !isCustomerRecoverySemanticallyValid(parsed.data)) return AUTO_FAILURE_FALLBACK;
  return parsed.data;
}

function httpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function failureOf(
  error: CustomerGenerationError | null,
  fallback: CustomerGenerationError,
): MachineVideoTaskView["failure"] {
  const source = error ?? fallback;
  return {
    code: source.code,
    message: source.message,
    retryable: source.retryable,
    action: source.action,
  };
}

function view(input: Omit<MachineVideoTaskView, "ok" | "confirmationPath">): MachineVideoTaskView {
  return machineVideoTaskViewSchema.parse({
    ok: true,
    confirmationPath: machineVideoConfirmationPath(input.taskId),
    ...input,
  });
}

/**
 * 把故事板 / 视频任务投影成稳定状态。
 * 故事板帧成功、未封装的成片地址都不算出可交付。
 * 供应商任务号和原始错误不进入结果。
 */
export function projectMachineVideoTask(snapshot: MachineVideoStatusSnapshot): MachineVideoTaskView {
  const briefIsForeign =
    snapshot.brief != null && snapshot.brief.ownerUserId !== snapshot.viewerUserId;
  const currentJobs = (briefIsForeign ? [] : snapshot.jobs).filter((job) => isCurrentSegmentJob(job));
  const briefOwned = briefIsForeign ? null : snapshot.brief;
  const started = briefOwned != null || currentJobs.length > 0;
  const briefId = started ? briefOwned?.id ?? null : null;
  const automation = snapshot.automation ?? null;
  const autoStart = automation != null;

  /// 机器开拍、还没派发出视频：按自动化记录说清停在哪一步。派发出去之后（有了 brief）照常按视频任务投影。
  if (automation && !started) {
    return projectAutoBeforeDispatch(snapshot.taskId, automation, snapshot.storyboard);
  }

  if (briefOwned?.takedownAt) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "cancelled",
      stage: "taken_down",
      started: true,
      deliverableUrl: null,
      failure: {
        code: "FORBIDDEN",
        message: "成片已从交付中撤回。",
        retryable: false,
        action: "contact_support",
      },
    });
  }

  const unsafe = currentJobs.find((job) => {
    const classified = classifyCustomerGenerationError({
      status: job.status,
      submissionState: job.submissionState,
      submissionErrorClass: job.submissionErrorClass,
      errorMessage: job.errorMessage,
      userSafeError: job.userSafeError,
    });
    return classified?.code === "SUBMISSION_ACK_UNKNOWN";
  });
  if (unsafe) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "failed",
      stage: "video_ack_unknown",
      started: true,
      deliverableUrl: null,
      failure: failureOf(
        classifyCustomerGenerationError({
          status: "FAILED",
          submissionState: "ACK_UNKNOWN",
        }),
        {
          code: "SUBMISSION_ACK_UNKNOWN",
          message: "生成服务可能已接收任务。系统已停止重复提交以避免重复计费，请联系支持核对。",
          retryable: false,
          action: "contact_support",
        },
      ),
    });
  }

  const branded = briefOwned?.brandedAt ? httpUrl(briefOwned.brandedVideoUrl) : null;
  if (branded) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "deliverable",
      stage: "deliverable",
      started: true,
      deliverableUrl: branded,
      failure: null,
    });
  }

  /// 机器开拍没有人去点「品牌封装」：合成好的成片（READY）就是可交付的；封装过的地址仍然优先（上面）。
  if (autoStart && snapshot.finalVideo?.status === "READY") {
    const finalUrl = httpUrl(snapshot.finalVideo.stitchedVideoUrl ?? briefOwned?.finalVideoUrl ?? null);
    if (finalUrl) {
      return view({
        autoStart,
        taskId: snapshot.taskId,
        briefId,
        status: "deliverable",
        stage: "deliverable",
        started: true,
        deliverableUrl: finalUrl,
        failure: null,
      });
    }
  }

  if (currentJobs.some((job) => job.status === "RUNNING")) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "running",
      stage: "video_running",
      started: true,
      deliverableUrl: null,
      failure: null,
    });
  }
  if (currentJobs.some((job) => job.status === "QUEUED" || job.status === "PAUSED")) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "queued",
      stage: "video_queued",
      started: true,
      deliverableUrl: null,
      failure: null,
    });
  }

  const failedJob = currentJobs.find((job) => job.status === "FAILED");
  if (failedJob || briefOwned?.status === "RENDER_FAILED") {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "failed",
      stage: "video_failed",
      started: true,
      deliverableUrl: null,
      failure: failureOf(
        failedJob
          ? classifyCustomerGenerationError({
              status: failedJob.status,
              submissionState: failedJob.submissionState,
              submissionErrorClass: failedJob.submissionErrorClass,
              errorMessage: failedJob.errorMessage,
              userSafeError: failedJob.userSafeError,
            })
          : null,
        {
          code: "PROVIDER_ERROR",
          message: failedJob?.userSafeError?.trim() || "视频生成失败，请稍后重试。",
          retryable: true,
          action: "retry",
        },
      ),
    });
  }

  const succeeded = currentJobs.some((job) => job.status === "SUCCEEDED");
  if (succeeded || briefOwned?.status === "RENDER_SUCCEEDED" || briefOwned?.finalVideoUrl) {
    if (snapshot.finalVideo?.status === "FAILED") {
      return view({
        autoStart,
        taskId: snapshot.taskId,
        briefId,
        status: "failed",
        stage: "video_failed",
        started: true,
        deliverableUrl: null,
        failure: {
          code: "PROVIDER_ERROR",
          message: "成片拼接未完成，还不能交付。",
          retryable: false,
          action: "contact_support",
        },
      });
    }
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "processing_output",
      stage: "output_pending",
      started: true,
      deliverableUrl: null,
      failure: null,
    });
  }

  if (currentJobs.length > 0 && currentJobs.every((job) => job.status === "CANCELLED")) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId,
      status: "cancelled",
      stage: "storyboard_cancelled",
      started: true,
      deliverableUrl: null,
      failure: null,
    });
  }

  const storyboard = snapshot.storyboard;
  if (!storyboard) {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId: null,
      status: "awaiting_confirmation",
      stage: "needs_storyboard",
      started: false,
      deliverableUrl: null,
      failure: null,
    });
  }
  if (storyboard.status === "CANCELLED") {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId: null,
      status: "cancelled",
      stage: "storyboard_cancelled",
      started: false,
      deliverableUrl: null,
      failure: null,
    });
  }
  if (storyboard.status === "FAILED") {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId: null,
      status: "awaiting_confirmation",
      stage: "storyboard_failed",
      started: false,
      deliverableUrl: null,
      failure: {
        code: "QUALITY_BLOCKED",
        message: "故事板没有完成。请在创作台修改描述后重新确认，视频尚未开拍。",
        retryable: false,
        action: "fix_request",
      },
    });
  }
  if (storyboard.status === "APPROVED") {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId: null,
      status: "awaiting_confirmation",
      stage: "storyboard_approved",
      started: false,
      deliverableUrl: null,
      failure: null,
    });
  }
  if (storyboard.status === "AWAITING_APPROVAL") {
    return view({
      autoStart,
      taskId: snapshot.taskId,
      briefId: null,
      status: "awaiting_confirmation",
      stage: "storyboard_ready",
      started: false,
      deliverableUrl: null,
      failure: null,
    });
  }
  return view({
    autoStart,
    taskId: snapshot.taskId,
    briefId: null,
    status: "awaiting_confirmation",
    stage: "storyboard_generating",
    started: false,
    deliverableUrl: null,
    failure: null,
  });
}

function projectAutoBeforeDispatch(
  taskId: string,
  automation: MachineVideoAutomationSnapshot,
  storyboard: MachineVideoStatusSnapshot["storyboard"],
): MachineVideoTaskView {
  const base = { autoStart: true, taskId, briefId: null, started: false, deliverableUrl: null } as const;
  if (automation.state === "FAILED") {
    return view({ ...base, status: "failed", stage: "auto_failed", failure: storedAutoFailure(automation) });
  }
  if (automation.state === "CANCELLED" || storyboard?.status === "CANCELLED") {
    return view({ ...base, status: "cancelled", stage: "auto_cancelled", failure: null });
  }
  if (storyboard?.status === "FAILED") {
    return view({ ...base, status: "failed", stage: "auto_failed", failure: MACHINE_AUTO_STORYBOARD_FAILED });
  }
  if (!storyboard) {
    return view({ ...base, status: "queued", stage: "auto_pending", failure: null });
  }
  if (storyboard.status === "APPROVED") {
    return view({ ...base, status: "queued", stage: "storyboard_approved", failure: null });
  }
  return view({ ...base, status: "queued", stage: "storyboard_generating", failure: null });
}
