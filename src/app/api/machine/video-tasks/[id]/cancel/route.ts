import { NextRequest, NextResponse } from "next/server";
import { customerApiError } from "@/lib/contracts/customer-api";
import { machineVideoTaskViewSchema } from "@/lib/contracts/machine-video-api";
import { authenticateMachineVideoRequest } from "@/lib/machine-video-auth";
import {
  cancelMachineVideoTask,
  type MachineCancelOutcome,
} from "@/lib/services/machine-video-automation-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CancelDependencies {
  authenticate: typeof authenticateMachineVideoRequest;
  cancelTask: (userId: string, taskId: string) => Promise<MachineCancelOutcome>;
}

const defaultDependencies: CancelDependencies = {
  authenticate: authenticateMachineVideoRequest,
  cancelTask: cancelMachineVideoTask,
};

function notFound() {
  return NextResponse.json(
    customerApiError({
      code: "RESOURCE_NOT_FOUND",
      message: "视频任务不存在。",
      retryable: false,
      action: "contact_support",
    }),
    { status: 404 },
  );
}

/**
 * POST /api/machine/video-tasks/{id}/cancel —— 取消一条机器视频任务（铁律 #7）。
 * 还没开拍：停掉排队 / 故事板，不再产生费用，每周名额在建故事板之前取消时退回。
 * 已经开拍：走成品库同一个取消（素材保留，额度按原规则返还）。
 * 重复取消返回 200 和当前状态；取消后原提交标识被腾出，可以用它重新提交。
 */
export function createMachineVideoTaskCancelHandler(overrides: Partial<CancelDependencies> = {}) {
  const dependencies = { ...defaultDependencies, ...overrides };
  return async function cancelMachineVideoTaskRoute(
    req: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) {
    const auth = dependencies.authenticate(req);
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    if (!/^[a-z0-9]{8,32}$/i.test(id)) return notFound();
    try {
      const outcome = await dependencies.cancelTask(auth.userId, id);
      if (!outcome.ok) {
        if (outcome.status === 404) return notFound();
        return NextResponse.json(
          customerApiError({
            code: outcome.code,
            message: outcome.message,
            retryable: false,
            action: outcome.action,
          }),
          { status: outcome.status },
        );
      }
      return NextResponse.json(machineVideoTaskViewSchema.parse(outcome.view), {
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      console.error("[machine-video-task:cancel]", error instanceof Error ? error.name : "Error");
      return NextResponse.json(
        customerApiError({
          code: "INTERNAL_ERROR",
          message: "暂时无法取消视频任务，请稍后重试。",
          retryable: true,
          action: "retry",
        }),
        { status: 500 },
      );
    }
  };
}

export const POST = createMachineVideoTaskCancelHandler();
