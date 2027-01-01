import { NextRequest, NextResponse } from "next/server";
import { getServerLocale } from "@/i18n/server";
import { requireUserOfTypeForGeneration } from "@/lib/api-auth";
import {
  toCustomerVideoDispatchError,
  type CustomerVideoDispatchErrorInput,
} from "@/lib/api/customer-video-dispatch";
import { executeVideoDispatch } from "@/lib/services/video-dispatch-runner";
import { rememberAccountLocale } from "@/lib/services/video-notification-service";

/// 派发要在请求里等供应商确认受理（上限 90 秒，见 SHUYU_VIDEO_SUBMIT_TIMEOUT_MS）。项目没开 Fluid Compute 时
/// 平台缺省时限只有 10–15 秒、提交会被半路掐断（落成「确认未知」）；显式给满 300 秒，与 cron 路由一致
export const maxDuration = 300;

function dispatchErrorResponse(
  status: number,
  error: CustomerVideoDispatchErrorInput,
) {
  return NextResponse.json(toCustomerVideoDispatchError(error), { status });
}

/**
 * POST /api/video-generation/dispatch
 *
 * 两种 body 形态（择一）：
 *
 *  A) { request: UnifiedVideoGenerationRequest }
 *     —— 服务端重新 buildPlan，再持久化 + 调 Seedance
 *     （推荐路径：避免 UI tamper 后送 Seedance 错误 prompt）
 *
 *  B) { request, plan: VideoGenerationPlan }
 *     —— UI 已经 preview 过；服务端会重新校验 plan 与 request 是否匹配
 *     （Phase 1 直接采用 server 端 buildPlan 二次生成，以保证 quality-reviewer 是最新规则）
 *
 * Response:
 *   { ok: true, deliveryOrderId, briefId, videoJobs: VideoJob[] }
 *
 * 失败时：HTTP 400 + 详细错误（不静默回退）。
 *
 * 守卫之后的全部逻辑在 `executeVideoDispatch`（src/lib/services/video-dispatch-runner.ts），
 * 机器开拍用同一个函数派发。
 */
export async function POST(req: NextRequest) {
  const guard = await requireUserOfTypeForGeneration();
  if (!guard.ok) {
    return guard.response.status === 401
      ? dispatchErrorResponse(401, {
          code: "AUTH_REQUIRED",
          message: "请先登录后再生成视频。",
          retryable: false,
          action: "sign_in",
        })
      : dispatchErrorResponse(403, {
          code: "FORBIDDEN",
          message: "当前账号暂时无法使用视频生成，请联系支持。",
          retryable: false,
          action: "contact_support",
        });
  }

  /// 片子做好时商家多半已经关了页面：邮件用他提交时看的那种语言写
  await rememberAccountLocale(guard.session.user.id, await getServerLocale());
  const body = await req.json().catch(() => null);
  return executeVideoDispatch({
    actor: guard.session,
    idempotencyKeyHeader: req.headers.get("idempotency-key"),
    body,
  });
}
