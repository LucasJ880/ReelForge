import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { AngleType, DeliveryOrderStatus, RoundStatus, VideoBriefStatus } from "@prisma/client";
import { quotaErrorResponse } from "@/lib/api-quota";
import { canUseRequestedBrandName } from "@/lib/brand/global-brand-access";
import {
  canSubmitStoryboardPersonRefs,
  hasPersonTaggedAttachment,
  storyboardPersonRefsMode,
} from "@/lib/video-generation/storyboard-person-refs";
import {
  dispatchFailureReason,
  toCustomerVideoDispatchError,
  toCustomerVideoDispatchResponse,
  type CustomerVideoDispatchErrorInput,
} from "@/lib/api/customer-video-dispatch";
import {
  assertQuotaBatchForSession,
  compensateDirectDispatchQuota,
  currentUsagePeriodKey,
} from "@/lib/services/quota-service";
import {
  BREAKER_USER_MESSAGE,
  evaluateDispatchBreaker,
} from "@/lib/services/dispatch-breaker";
import { db } from "@/lib/db";
import { buildPlan } from "@/lib/video-generation/generation-supervisor";
import { mapPlanToDirectorPlan } from "@/lib/video-generation/plan-to-director";
import { packDirectorScript } from "@/lib/video-generation/director-line";
import { findDispatchCharge } from "@/lib/services/quota-refund-service";
import { dispatchVideoForBrief } from "@/lib/services/video-service";
import { evaluateVoiceoverDrive } from "@/lib/services/voiceover-drive-service";
import {
  claimVideoDispatchRequest,
  completeVideoDispatchRequest,
  hashVideoDispatchRequest,
  markVideoDispatchQuotaConsumed,
  validateIdempotencyKey,
} from "@/lib/services/video-dispatch-idempotency";
import { deriveBusinessStatus } from "@/lib/video-generation/business-status";
import { deriveBusinessOrderTitle } from "@/lib/video-generation/business-display-title";
import {
  unifiedVideoGenerationRequestSchema,
  videoGenerationPlanSchema,
} from "@/lib/schemas/unified-input";
import { z } from "zod";
import { videoGenerationRuntimeReadiness } from "@/lib/config/env";
import {
  getVideoRouteSnapshotRuntimeAvailability,
  selectVideoRouteSnapshot,
  VideoRouteSelectionError,
} from "@/lib/video-generation/video-route-selection";
import type { VideoRouteSnapshot } from "@/lib/video-generation/video-route-registry";
import {
  resolveShuyuVideoPlan,
  shuyuVideoPlanPointsForDuration,
} from "@/lib/providers/shuyu";
import {
  MediaAssetNotFoundError,
  resolveOwnedCreationRequest,
} from "@/lib/services/media-asset-service";
import type { UnifiedVideoGenerationRequest } from "@/types/video-generation";
import {
  readStoryboardDirectorScriptForUser,
  getApprovedStoryboardVideoReferences,
  StoryboardRequestError,
} from "@/lib/video-generation/storyboard-service";

/*
 * 单条视频派发的核心（2026-11-30 从 `/api/video-generation/dispatch` 原样搬出）。
 *
 * 路由只做会话守卫和读请求体；机器开拍（machine-video-automation-service）用绑定账号拼一个同形状的
 * Session 调这里，走同一套幂等登记、故事板预留、额度与补偿，不另写一份。返回值仍是 NextResponse，
 * 状态码和响应体与搬出前完全一样。
 */
/**
 * 用户在创作页「确认脚本」时编辑过的分镜 prompt 覆盖。
 * 服务端仍然 buildPlan 防 tamper，但会把用户确认的 prompt 文本
 * 应用到对应 segmentOrder 的 AI 段（这是同行工作流的关键一步：
 * 脚本先给用户看 → 用户可改 → 再出片）。
 */
const confirmedPromptsSchema = z
  .array(
    z.object({
      segmentOrder: z.number().int().min(0),
      prompt: z.string().min(1).max(4000),
    }),
  )
  .max(20);

const batchCountSchema = z.number().int().min(1).max(3);

function dispatchErrorResponse(
  status: number,
  error: CustomerVideoDispatchErrorInput,
) {
  return NextResponse.json(toCustomerVideoDispatchError(error), { status });
}

export interface ExecuteVideoDispatchInput {
  /// 当前操作者：创作台是 NextAuth 会话；机器开拍是按绑定账号现读的同形状对象
  actor: Session;
  /// 原样的 Idempotency-Key 头（未校验）
  idempotencyKeyHeader: string | null;
  /// 已解析的 JSON 请求体（解析失败时为 null）
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export async function executeVideoDispatch({
  actor: session,
  idempotencyKeyHeader,
  body,
}: ExecuteVideoDispatchInput): Promise<NextResponse> {
  const idempotencyKey = validateIdempotencyKey(idempotencyKeyHeader);
  if (!idempotencyKey) {
    return dispatchErrorResponse(400, {
      code: "IDEMPOTENCY_KEY_REQUIRED",
      message: "提交标识缺失，请刷新页面后重新提交。",
      retryable: false,
      action: "fix_request",
    });
  }
  const reqParsed = unifiedVideoGenerationRequestSchema.safeParse(body?.request);
  if (!reqParsed.success) {
    return dispatchErrorResponse(400, {
      code: "VALIDATION_FAILED",
      message: "视频描述或生成设置不合法，请检查后重试。",
      retryable: false,
      action: "fix_request",
    });
  }

  /// 自填品牌名能触发受保护客户的尾卡锁（真实电话、地址），与全局品牌包同一权限。
  if (!(await canUseRequestedBrandName(session.user.id, reqParsed.data.brandKit?.brandName))) {
    return dispatchErrorResponse(403, {
      code: "FORBIDDEN",
      message: "这个品牌名属于受保护的客户品牌，当前账号不能使用。",
      retryable: false,
      action: "contact_support",
    });
  }

  /// 多批量出片：一次确认可同时出 1-3 支（同 plan 不同种子，提升可用率）。
  /// 必须在供应商余额预检前解析，避免只按一支视频检查合作方余额。
  let batchCount = 1;
  if (body?.batchCount != null) {
    const bcParse = batchCountSchema.safeParse(body.batchCount);
    if (!bcParse.success) {
      return dispatchErrorResponse(400, {
        code: "VALIDATION_FAILED",
        message: "一次可生成 1–3 支视频，请调整生成数量。",
        retryable: false,
        action: "fix_request",
      });
    }
    batchCount = bcParse.data;
  }

  /// Phase 5 — persona consistency 校验：
  /// 客户用户（非内部 staff）只能以自己的 persona 调度。
  /// 内部 staff（OPERATOR/SUPER_ADMIN）可代任意 persona 调用，便于客服 / debug。
  const sessionPersona = session.user.userType;
  // System authorization is derived only from AdminUser.role. userType is a
  // customer persona and must never grant access to another owner's order.
  const isInternalStaff =
    session.user.role === "OPERATOR" || session.user.role === "SUPER_ADMIN";
  if (!isInternalStaff && reqParsed.data.userType !== "platform") {
    const expected =
      sessionPersona === "BUSINESS"
        ? "business"
        : sessionPersona === "PERSONAL"
          ? "personal"
          : null;
    if (!expected || expected !== reqParsed.data.userType) {
      return dispatchErrorResponse(403, {
        code: "FORBIDDEN",
        message: "当前账号无权以所选身份提交生成请求。",
        retryable: false,
        action: "contact_support",
      });
    }
  }

  /// 主播参考图（userAssignedRole=person）与故事板走同一个开关 STORYBOARD_PERSON_REFS（P02-D(s)）。
  if (
    hasPersonTaggedAttachment(reqParsed.data.attachments) &&
    !canSubmitStoryboardPersonRefs({ mode: storyboardPersonRefsMode(), isInternal: isInternalStaff })
  ) {
    return dispatchErrorResponse(400, {
      code: "VALIDATION_FAILED",
      message: "主播参考图暂未开放，请去掉标为主播参考图的素材后再提交。",
      retryable: false,
      action: "fix_request",
    });
  }

  let request: UnifiedVideoGenerationRequest;
  try {
    request = await resolveOwnedCreationRequest({
      userId: session.user.id,
      request: reqParsed.data,
    });
  } catch (error) {
    if (error instanceof MediaAssetNotFoundError) {
      return dispatchErrorResponse(404, {
        code: "RESOURCE_NOT_FOUND",
        message: "素材不存在或无权访问。",
        retryable: false,
        action: "contact_support",
      });
    }
    throw error;
  }

  if (request.deliveryOrderId) {
    const ownedOrder = await db.deliveryOrder.findFirst({
      where: isInternalStaff
        ? { id: request.deliveryOrderId }
        : { id: request.deliveryOrderId, createdById: session.user.id },
      select: { id: true },
    });
    if (!ownedOrder) {
      return dispatchErrorResponse(404, {
        code: "RESOURCE_NOT_FOUND",
        message: "项目不存在或无权访问。",
        retryable: false,
        action: "contact_support",
      });
    }
  }

  let videoRouteSnapshot: VideoRouteSnapshot;
  try {
    videoRouteSnapshot = selectVideoRouteSnapshot({
      requestedRouteId: body?.videoRouteId,
      // `/app/create` is a customer-facing production surface even when an
      // operator is rehearsing it. Never inherit a legacy provider default.
      isInternalStaff: false,
    });
  } catch (error) {
    if (error instanceof VideoRouteSelectionError) {
      return dispatchErrorResponse(error.code === "FORBIDDEN" ? 403 : 400, {
        code: error.code === "FORBIDDEN" ? "FORBIDDEN" : "VALIDATION_FAILED",
        message:
          error.code === "FORBIDDEN"
            ? "当前账号无权选择视频生成线路。"
            : "所选视频生成线路不可用，请刷新后重试。",
        retryable: false,
        action: error.code === "FORBIDDEN" ? "contact_support" : "fix_request",
      });
    }
    throw error;
  }
  /// P04-D：所选口播驱动方式这条线路做不到就在登记与扣额之前拒绝（零提交）。
  const voiceover = request.audio?.voiceover;
  const driveCheck = await evaluateVoiceoverDrive({ voiceover, routeSnapshot: videoRouteSnapshot });
  if (!driveCheck.ok) {
    return dispatchErrorResponse(422, {
      code: "VALIDATION_FAILED",
      message: driveCheck.message,
      retryable: false,
      action: "fix_request",
    });
  }
  const requestHash = hashVideoDispatchRequest(body, videoRouteSnapshot);

  const runtimeReadiness = videoGenerationRuntimeReadiness();
  if (!runtimeReadiness.ok) {
    console.error("[dispatch] video runtime unavailable", {
      reason: runtimeReadiness.reason,
    });
    return dispatchErrorResponse(503, {
      code: "SERVICE_UNAVAILABLE",
      message: "视频生成服务正在配置中，请稍后再试。",
      retryable: true,
      action: "wait",
    });
  }

  /// Phase 1：始终服务端重建 plan 防 UI tamper
  let plan: Awaited<ReturnType<typeof buildPlan>>;
  /// 导演线路（11-17）：这轮故事板带着一份镜头脚本 → 方案不再调模型，整条片一个 AI 段，提示词就是脚本拼出来的
  let directorScript: Awaited<ReturnType<typeof readStoryboardDirectorScriptForUser>> = null;
  try {
    directorScript = await readStoryboardDirectorScriptForUser(session.user.id, body?.storyboardRunId);
    /// 导演线路是唯一的出片方式（2026-11-17 锁定）：没有镜头脚本的故事板是下线前的老版本，不再按老线路出片
    if (!directorScript) {
      return dispatchErrorResponse(422, {
        code: "VALIDATION_FAILED",
        message: "这一轮故事板是旧版本做的，不能再用来出片。请回创作页重新生成一轮（商品图和描述都还在）。",
        retryable: false,
        action: "fix_request",
      });
    }
    plan = await buildPlan(request, { director: { job: directorScript.job } });
  } catch (err) {
    /// 客户可见 error 走友好文案；详细 message 仅写日志 / dev 调试
    console.error("[/api/video-generation/dispatch] buildPlan failed", err);
    return dispatchErrorResponse(500, {
      code: "INTERNAL_ERROR",
      message: "暂时无法准备视频方案，请稍后重试。",
      retryable: true,
      action: "retry",
    });
  }

  /// 如果 body.plan 存在，校验它是个合法 plan（仅作 sanity check；最终用 server plan）
  if (body?.plan) {
    const optParse = videoGenerationPlanSchema.safeParse(body.plan);
    if (!optParse.success) {
      return dispatchErrorResponse(400, {
        code: "VALIDATION_FAILED",
        message: "提交的视频方案不合法，请刷新页面后重试。",
        retryable: false,
        action: "fix_request",
      });
    }
  }

  /// 用户确认过的脚本覆盖：只替换对应 AI 段的 prompt 文本，其余结构保持 server plan
  if (body?.confirmedPrompts != null) {
    const cpParse = confirmedPromptsSchema.safeParse(body.confirmedPrompts);
    if (!cpParse.success) {
      return dispatchErrorResponse(400, {
        code: "VALIDATION_FAILED",
        message: "确认的脚本内容不合法，请修改后重试。",
        retryable: false,
        action: "fix_request",
      });
    }
    const byOrder = new Map(
      cpParse.data.map((c) => [c.segmentOrder, c.prompt.trim()]),
    );
    for (const seg of plan.segments) {
      const override = byOrder.get(seg.order);
      if (override && seg.type === "ai_generated_clip") {
        seg.prompt = override;
      }
    }
    for (const sp of plan.seedancePrompts) {
      const override = byOrder.get(sp.segmentOrder);
      if (override) {
        sp.prompt = override;
      }
    }
  }

  /// quality blocker 守门：blocker > 0 → 拒绝
  if (!plan.qualityReview.canDispatch) {
    return dispatchErrorResponse(422, {
      code: "QUALITY_BLOCKED",
      message: "您的描述还需要更多细节才能生成视频，请补充后重试。",
      retryable: false,
      action: "fix_request",
      blockers: plan.qualityReview.blockers.map((blocker) => blocker.message),
    });
  }

  const storyboardRunId = z.string().min(1).max(200).safeParse(body?.storyboardRunId);
  if (!storyboardRunId.success) {
    return dispatchErrorResponse(422, {
      code: "VALIDATION_FAILED",
      message: "请先生成并确认 AI 故事板，再生成视频。",
      retryable: false,
      action: "fix_request",
    });
  }
  if (batchCount !== 1) {
    return dispatchErrorResponse(422, {
      code: "VALIDATION_FAILED",
      message: "多支视频请使用批量生产工作流，以便每支视频拥有独立故事板。",
      retryable: false,
      action: "fix_request",
    });
  }
  let storyboardReferences: string[];
  try {
    storyboardReferences = await getApprovedStoryboardVideoReferences({
      userId: session.user.id,
      runId: storyboardRunId.data,
    });
  } catch (error) {
    if (error instanceof StoryboardRequestError) {
      return dispatchErrorResponse(error.status, {
        code: "VALIDATION_FAILED",
        reason: dispatchFailureReason(error.code),
        message: error.message,
        retryable: false,
        action: "fix_request",
      });
    }
    throw error;
  }

  /// 入口熔断（2026-07 事故加固）：最近窗口内已提交任务僵死率超阈值时，
  /// 不再把用户额度/等待时间浪费在必死任务上。半开探测自动恢复。
  /// 熔断检查放在扣配额之前 —— 被拒绝的请求不消耗任何额度。
  const breaker = await evaluateDispatchBreaker().catch((err) => {
    /// 熔断器自身故障不阻塞主流程（fail-open）
    console.warn("[dispatch] breaker evaluation failed:", (err as Error).message);
    return null;
  });
  if (breaker && !breaker.allowed) {
    return dispatchErrorResponse(503, {
      code: "SERVICE_UNAVAILABLE",
      message: BREAKER_USER_MESSAGE,
      retryable: true,
      action: "wait",
    });
  }

  let dispatchClaim: Awaited<ReturnType<typeof claimVideoDispatchRequest>>;
  try {
    dispatchClaim = await claimVideoDispatchRequest({
      userId: session.user.id,
      idempotencyKey,
      requestHash,
      videoRouteSnapshot,
    });
  } catch (error) {
    console.error("[dispatch] idempotency claim failed", {
      userId: session.user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return dispatchErrorResponse(500, {
      code: "INTERNAL_ERROR",
      message: "暂时无法登记生成请求，请稍后重试。",
      retryable: true,
      action: "retry",
    });
  }
  if (dispatchClaim.outcome === "replay") {
    return NextResponse.json(toCustomerVideoDispatchResponse(dispatchClaim.body), {
      status: dispatchClaim.status,
    });
  }
  if (dispatchClaim.outcome === "conflict") {
    return dispatchErrorResponse(409, {
      code: "IDEMPOTENCY_CONFLICT",
      message: "该提交标识已用于另一份内容，请刷新页面后重试。",
      retryable: false,
      action: "fix_request",
    });
  }
  /** 这份脚本是不是已经拿去出片了：是的话指到成品库，不说成出错。 */
  const scriptAlreadyUsed = async () => {
    const run = await db.storyboardRun.findFirst({
      where: { id: storyboardRunId.data, userId: session.user.id },
      select: { videoBriefId: true },
    });
    return run?.videoBriefId != null;
  };
  if (dispatchClaim.outcome === "in_progress") {
    const reason = (await scriptAlreadyUsed())
      ? "STORYBOARD_ALREADY_USED"
      : dispatchClaim.interrupted
        ? "DISPATCH_INTERRUPTED"
        : undefined;
    return dispatchErrorResponse(409, {
      code: "REQUEST_IN_PROGRESS",
      message: "该视频请求正在处理中，请勿重复提交。",
      retryable: false,
      action: "refresh_status",
      reason,
    });
  }
  const dispatchRequestId = dispatchClaim.request.id;
  let providerSubmissionStarted = false;
  let quotaMayBeConsumed = false;
  let storyboardReservationHeld = false;
  async function finalResponse(body: unknown, status: number) {
    const safeBody = toCustomerVideoDispatchResponse(body);
    if (
      status >= 400 &&
      storyboardReservationHeld &&
      !providerSubmissionStarted &&
      !quotaMayBeConsumed
    ) {
      try {
        const released = await db.storyboardRun.updateMany({
          where: {
            id: storyboardRunId.data,
            userId: session.user.id,
            dispatchReservationKey: dispatchRequestId,
            videoBriefId: null,
          },
          data: { dispatchReservationKey: null },
        });
        if (released.count === 1) storyboardReservationHeld = false;
      } catch (error) {
        // Keep the fence if release cannot be proven. This can block reuse but
        // cannot double-submit or double-charge; support can inspect the key.
        console.error("[dispatch] storyboard reservation release failed", {
          requestId: dispatchRequestId,
          storyboardRunId: storyboardRunId.data,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    try {
      await completeVideoDispatchRequest({
        requestId: dispatchRequestId,
        status,
        body: safeBody,
      });
    } catch (error) {
      /// 答复没登记上，结果还是那个结果，照实说。请求行停在处理中，一刻钟后由清扫收口（dispatch-request-sweep）
      console.error("[dispatch] response persistence failed", {
        requestId: dispatchRequestId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return NextResponse.json(safeBody, { status });
  }

  /**
   * 额度扣没扣、片子建没建，这一刻说不准：不写最终答复，请求停在处理中、故事板继续占着。
   * 一刻钟后清扫照流水把额度退回、放开故事板，同一个提交标识就能原样再来一次。
   */
  function leaveForSweep() {
    return dispatchErrorResponse(503, {
      code: "REQUEST_IN_PROGRESS",
      message: "这次没有提交成功，片子没有开始做。扣过的额度会自动退回，请 20 分钟后再提交一次。",
      retryable: false,
      action: "refresh_status",
      reason: "DISPATCH_INTERRUPTED",
    });
  }

  const reservedStoryboard = await db.storyboardRun.updateMany({
    where: {
      id: storyboardRunId.data,
      userId: session.user.id,
      status: "APPROVED",
      videoBriefId: null,
      OR: [
        { dispatchReservationKey: null },
        { dispatchReservationKey: dispatchRequestId },
      ],
    },
    data: { dispatchReservationKey: dispatchRequestId },
  });
  if (reservedStoryboard.count !== 1) {
    if (await scriptAlreadyUsed()) {
      return finalResponse(
        toCustomerVideoDispatchError({
          code: "VALIDATION_FAILED",
          message: "该故事板已用于另一支视频，请重新生成故事板。",
          retryable: false,
          action: "fix_request",
          reason: "STORYBOARD_ALREADY_USED",
        }),
        409,
      );
    }
    /// 另一次提交正占着（别的标签页；或者中途断了、还没收口）：过一会儿就有结果，不能当成这次的最终答复
    return finalResponse(
      toCustomerVideoDispatchError({
        code: "SERVICE_UNAVAILABLE",
        message: "这份脚本正在提交中，请过几分钟再看。",
        retryable: true,
        action: "wait",
        reason: "REQUEST_IN_PROGRESS",
      }),
      503,
    );
  }
  storyboardReservationHeld = true;

  function uncompensatedProviderFailureResponse() {
    return finalResponse(
      toCustomerVideoDispatchError({
        code: "PROVIDER_ERROR",
        message: "这条片没能开始做，额度会自动退回。请过几分钟到成品库打开它重试。",
        retryable: false,
        action: "contact_support",
        reason: "FILM_NOT_ACCEPTED",
      }),
      503,
    );
  }

  // The idempotency claim/replay decision intentionally precedes the live
  // provider check: a completed request must replay its persisted response even
  // if the provider later runs out of points or becomes unavailable.
  /// 买断制线路按实时审计套餐估算积分需求(0803 起套餐/价格由 /prices 动态解析)。
  let buddyPerVideoPoints: number | undefined;
  if (videoRouteSnapshot.videoRouteSnapshot === "buddy") {
    try {
      const plan = await resolveShuyuVideoPlan();
      buddyPerVideoPoints = shuyuVideoPlanPointsForDuration(
        plan,
        request.selectedDuration ?? 15,
      );
    } catch {
      buddyPerVideoPoints = undefined;
    }
  }
  /// 没有备用线路：这条线路此刻接不了单就 503，用户可以用「取消这一轮」免费退出。
  const selectedRouteAvailability = await getVideoRouteSnapshotRuntimeAvailability({
    snapshot: videoRouteSnapshot,
    shuyuRequiredPoints:
      buddyPerVideoPoints !== undefined
        ? batchCount * buddyPerVideoPoints
        : undefined,
  });
  if (!selectedRouteAvailability.available) {
    console.error("[dispatch] selected video route unavailable", {
      videoRouteId: videoRouteSnapshot.videoRouteSnapshot,
      reason: selectedRouteAvailability.reason,
    });
  }
  if (
    !selectedRouteAvailability.available &&
    videoRouteSnapshot.videoRouteSnapshot === "buddy"
  ) {
    return finalResponse(
      toCustomerVideoDispatchError({
        code: "SERVICE_UNAVAILABLE",
        message:
          selectedRouteAvailability.reason === "insufficient_balance"
            ? "视频生成服务（Seedance）暂时接不了新任务，请稍后重试；若持续发生，请联系支持。"
            : "视频生成服务（Seedance）暂时不可用，请稍后重试；若持续发生，请联系支持。",
        retryable: true,
        action: "retry",
      }),
      503,
    );
  }

  const persona =
    request.userType === "business"
      ? "BUSINESS"
      : request.userType === "personal"
        ? "PERSONAL"
        : "PLATFORM";
  let directorPlanJson: ReturnType<typeof mapPlanToDirectorPlan>;
  try {
    directorPlanJson = mapPlanToDirectorPlan({
      plan,
      language: request.language ?? "en",
    });
    if (directorScript) {
      /// 脚本随 brief 走：派发不按故事板改写提示词、参考图按脚本的 image N 排、合成按台词时间烧字幕，都读这一份
      directorPlanJson = {
        ...directorPlanJson,
        directorLine: packDirectorScript(directorScript),
      };
    }
  } catch (error) {
    console.error("[dispatch] director plan mapping failed", {
      requestId: dispatchRequestId,
      error: error instanceof Error ? error.message : String(error),
    });
    return finalResponse(
      toCustomerVideoDispatchError({
        code: "INTERNAL_ERROR",
        message: "暂时无法准备视频方案，请稍后重试。",
        retryable: true,
        action: "retry",
      }),
      500,
    );
  }

  if (videoRouteSnapshot.videoRouteSnapshot === "buddy") {
    const hasInvalidReferenceUrl = plan.classifiedAssets
      .filter((asset) => asset.type === "IMAGE")
      .some((asset) => {
        try {
          return new URL(asset.url).protocol !== "https:";
        } catch {
          return true;
        }
      });
    const hasInvalidSegment = directorPlanJson.segmentPlan.some((segment) => {
      const mergedPrompt = segment.negativePrompt?.trim()
        ? `${segment.seedancePrompt}\nNegative constraints: ${segment.negativePrompt.trim()}`
        : segment.seedancePrompt;
      return (
        !Number.isInteger(segment.durationSec) ||
        segment.durationSec < 5 ||
        /// 老的分段出片一段最多 15 秒；导演线路整条一次生成，到 30 秒
        segment.durationSec > (directorScript ? 30 : 15) ||
        !mergedPrompt.trim() ||
        mergedPrompt.length > 5_000
      );
    });
    if (hasInvalidReferenceUrl || hasInvalidSegment) {
      return finalResponse(
        toCustomerVideoDispatchError({
          code: "VALIDATION_FAILED",
          message: hasInvalidReferenceUrl
            ? "视频模型（Seedance）只接受 HTTPS 图片地址，请更换素材后重试。"
            : "当前方案超出了视频模型（Seedance）的时长或提示词限制，请修改后重试。",
          retryable: false,
          action: "fix_request",
        }),
        422,
      );
    }
  }

  const seedanceSegmentCount = plan.segments.filter(
    (s) => s.type === "ai_generated_clip",
  ).length;
  const videoDispatchQuotaAmount = batchCount;
  const seedanceSegmentQuotaAmount =
    Math.max(1, seedanceSegmentCount) * batchCount;
  let quotaReceipt: Awaited<
    ReturnType<typeof assertQuotaBatchForSession>
  >;
  try {
    const receipt = await assertQuotaBatchForSession(session, [
      {
        resource: "VIDEO_DISPATCH",
        amount: videoDispatchQuotaAmount,
        metadata: {
          requestId: dispatchRequestId,
          phase: "direct_dispatch_authorization",
        },
      },
      {
        resource: "SEEDANCE_SEGMENT",
        amount: seedanceSegmentQuotaAmount,
        metadata: {
          requestId: dispatchRequestId,
          phase: "direct_dispatch_authorization",
        },
      },
    ]);
    // A few isolated route tests still stub the pre-receipt void contract.
    // Treat that legacy stub as unmetered; production always returns a receipt.
    quotaReceipt = receipt ?? {
      consumed: false,
      periodKey: currentUsagePeriodKey(),
    };
    quotaMayBeConsumed = quotaReceipt.consumed;
  } catch (err) {
    const quotaRes = quotaErrorResponse(err);
    if (quotaRes) {
      const quotaBody = (await quotaRes.clone().json()) as {
        code?: unknown;
        error?: unknown;
        resource?: unknown;
        used?: unknown;
        limit?: unknown;
        periodKey?: unknown;
      };
      const metadata = {
        ...(typeof quotaBody.resource === "string"
          ? { resource: quotaBody.resource }
          : {}),
        ...(typeof quotaBody.used === "number" ? { used: quotaBody.used } : {}),
        ...(typeof quotaBody.limit === "number"
          ? { limit: quotaBody.limit }
          : {}),
        ...(typeof quotaBody.periodKey === "string"
          ? { periodKey: quotaBody.periodKey }
          : {}),
      };
      if (quotaBody.code === "QUOTA_EXCEEDED") {
        return finalResponse(
          toCustomerVideoDispatchError({
            code: "QUOTA_EXCEEDED",
            message:
              typeof quotaBody.error === "string"
                ? quotaBody.error
                : "当前视频生成额度已用尽。",
            retryable: false,
            action: "view_usage",
            ...metadata,
          }),
          quotaRes.status,
        );
      }
      return finalResponse(
        toCustomerVideoDispatchError({
          code: "RATE_LIMITED",
          message:
            typeof quotaBody.error === "string"
              ? quotaBody.error
              : "操作过于频繁，请稍后重试。",
          retryable: true,
          action: "retry",
          ...metadata,
        }),
        quotaRes.status,
      );
    }
    console.error("[/api/video-generation/dispatch] quota check failed", err);
    /// 扣费时断了线，扣没扣成只有流水说得准：扣成了就接着做，不能请商家再点一次、又扣一次
    let charge: Awaited<ReturnType<typeof findDispatchCharge>>;
    try {
      charge = await findDispatchCharge({ requestId: dispatchRequestId, userId: session.user.id });
    } catch {
      return leaveForSweep();
    }
    if (!charge) {
      return finalResponse(
        toCustomerVideoDispatchError({
          code: "QUOTA_CHECK_UNAVAILABLE",
          message: "暂时无法确认剩余额度，请稍后重试。",
          retryable: true,
          action: "retry",
        }),
        503,
      );
    }
    quotaReceipt = { consumed: true, periodKey: charge.periodKey };
    quotaMayBeConsumed = true;
  }
  try {
    await markVideoDispatchQuotaConsumed(dispatchRequestId);
  } catch (error) {
    console.error("[dispatch] quota ownership marker failed", {
      requestId: dispatchRequestId,
      error: error instanceof Error ? error.message : String(error),
    });
    return leaveForSweep();
  }

  /// 单次「事务：创建 DeliveryOrder + Round + ContentAngle + VideoBrief」，
  /// 供 batch 循环复用。batchIndex > 0 时永远新建 order（多支成片各自独立）。
  async function createBriefTransaction(batchIndex: number) {
    return db.$transaction(async (tx) => {
      let orderId =
        batchIndex === 0 ? (request.deliveryOrderId ?? null) : null;

      if (!orderId) {
        const baseTitle =
          request.userType !== "personal"
            ? deriveBusinessOrderTitle({
                rawPrompt: request.rawPrompt,
                language: request.language,
                brandKit: request.brandKit,
                durationSec: request.selectedDuration,
                platform: request.platform,
              })
            : firstLine(request.rawPrompt) || "Untitled video";
        const orderTitle =
          batchCount > 1 ? `${baseTitle}（第 ${batchIndex + 1} 支）` : baseTitle;

        const order = await tx.deliveryOrder.create({
          data: {
            title: orderTitle,
            status: DeliveryOrderStatus.ROUND_ACTIVE,
            productCategory: "unified_input",
            targetPlatform: plan.inputClassification.targetPlatform,
            targetCountry: countryFromLanguage(request.language ?? "en"),
            targetLanguage: simpleLanguageCode(request.language ?? "en"),
            productInput: {
              source: "unified_input",
              // S5 provenance：与历史脚本写入的 unified_input 区分，供迁移/审计只读识别。
              requestOrigin: "web_app",
              userType: request.userType,
              rawPrompt: request.rawPrompt,
              brandKit: request.brandKit ? { ...request.brandKit } : null,
            },
            // Phase 3: every new customer project can flow through three
            // measured racing rounds; the first render still creates only R1.
            maxRounds: 3,
            createdById: session.user.id,
          },
        });
        orderId = order.id;
      }

      /// 找最大 roundIndex，新建下一轮（unified-input 永远新建一轮，便于后续 retry / 二次 dispatch）
      const lastRound = await tx.round.findFirst({
        where: { deliveryOrderId: orderId },
        orderBy: { roundIndex: "desc" },
      });
      const round = await tx.round.create({
        data: {
          deliveryOrderId: orderId,
          roundIndex: (lastRound?.roundIndex ?? 0) + 1,
          status: RoundStatus.ANGLES_READY,
          optimizationSlots: 1,
          explorationSlots: 0,
          startedAt: new Date(),
        },
      });

      const angle = await tx.contentAngle.create({
        data: {
          roundId: round.id,
          sortOrder: 0,
          type: AngleType.OPTIMIZATION,
          title: plan.creativeBrief.hook.slice(0, 200) || "Unified input angle",
          hook: plan.creativeBrief.hook,
          narrative: plan.creativeBrief.narrative,
          localeNotes: {
            unifiedInputUserType: request.userType,
            cta: plan.creativeBrief.cta ?? null,
            /// 这条片是哪次提交扣的额度：没成要退、重试要补扣都认它（quota-refund-service）
            dispatchRequestId,
          },
        },
      });

      const brief = await tx.videoBrief.create({
        data: {
          contentAngleId: angle.id,
          status: VideoBriefStatus.SCENE_PROMPT_READY,
          durationSec: request.selectedDuration,
          targetDurationSec: request.selectedDuration,
          aspectRatio: request.selectedAspectRatio,
          tone: plan.creativeBrief.emotionalAngle,
          referenceImageUrls: storyboardReferences,
          directorPlan: directorPlanJson as unknown as object,
          videoGenerationPlan: plan as unknown as object,
          persona,
          ...videoRouteSnapshot,
        },
      });

      const attachedStoryboard = await tx.storyboardRun.updateMany({
        where: {
          id: storyboardRunId.data,
          userId: session.user.id,
          status: "APPROVED",
          videoBriefId: null,
          dispatchReservationKey: dispatchRequestId,
        },
        data: { videoBriefId: brief.id, dispatchReservationKey: null },
      });
      if (attachedStoryboard.count !== 1) {
        throw new StoryboardRequestError(
          "故事板已用于另一支视频，请重新生成故事板。",
          "INVALID_STATE",
          409,
        );
      }

      return { briefId: brief.id, deliveryOrderId: orderId! };
    });
  }

  try {
    /// batch 循环：逐支创建 + 调度（Seedance 侧仍是每段一个 job）。
    /// 单支失败即中断并向用户报错 —— 已成功的支保留（用户可在成片库看到）。
    const batchResults: Array<{
      briefId: string;
      deliveryOrderId: string;
      videoJobs: unknown[];
    }> = [];
    for (let i = 0; i < batchCount; i++) {
      const { briefId, deliveryOrderId } = await createBriefTransaction(i);
      /// 调 Seedance（multi-segment 或 single-segment 自动选）
      providerSubmissionStarted = true;
      const dispatched = await dispatchVideoForBrief(briefId);
      batchResults.push({
        briefId,
        deliveryOrderId,
        videoJobs: Array.isArray(dispatched) ? dispatched : [dispatched],
      });
    }

    const submittedJobs = batchResults.flatMap((result) => result.videoJobs) as Array<{
      id?: string;
      videoBriefId?: string | null;
      status?: string;
      submissionState?: string;
      submissionErrorClass?: string | null;
      externalJobId?: string | null;
    }>;
    if (
      submittedJobs.length > 0 &&
      submittedJobs.every((job) => job?.status === "FAILED")
    ) {
      const acknowledgementUnknown = submittedJobs.some(
        (job) => job?.submissionState === "ACK_UNKNOWN",
      );
      if (acknowledgementUnknown) {
        return finalResponse(
          toCustomerVideoDispatchError({
            code: "SUBMISSION_ACK_UNKNOWN",
            message:
              "生成服务可能已接收任务。系统已停止重复提交以避免重复计费，请联系支持核对。",
            retryable: false,
            action: "contact_support",
          }),
          409,
        );
      }
      const briefIds = batchResults.map((result) => result.briefId);
      const briefIdSet = new Set(briefIds);
      const safelyRejectedBeforeCreation =
        batchResults.length === videoDispatchQuotaAmount &&
        submittedJobs.length === seedanceSegmentQuotaAmount &&
        submittedJobs.every(
          (job) =>
            typeof job.id === "string" &&
            typeof job.videoBriefId === "string" &&
            briefIdSet.has(job.videoBriefId) &&
            job.submissionState === "REJECTED" &&
            job.externalJobId == null &&
            /^definitely_not_created:(?:preflight|transport|provider_response)$/.test(
              job.submissionErrorClass ?? "",
            ),
        );
      if (!safelyRejectedBeforeCreation) {
        return uncompensatedProviderFailureResponse();
      }

      try {
        const compensation = await compensateDirectDispatchQuota({
          requestId: dispatchRequestId,
          userId: session.user.id,
          briefIds,
          videoDispatchAmount: videoDispatchQuotaAmount,
          seedanceSegmentAmount: seedanceSegmentQuotaAmount,
          periodKey: quotaReceipt.periodKey,
          quotaWasMetered: quotaReceipt.consumed,
          reason: "all_jobs_rejected_definitely_not_created",
          responseStatus: 503,
        });
        console.info("[dispatch] quota compensation completed", {
          requestId: dispatchRequestId,
          compensated: compensation.compensated,
          replayed: compensation.replayed,
          metered: quotaReceipt.consumed,
        });
      } catch (error) {
        console.error("[dispatch] quota compensation failed closed", {
          requestId: dispatchRequestId,
          error: error instanceof Error ? error.message : String(error),
        });
        return uncompensatedProviderFailureResponse();
      }

      return finalResponse(
        toCustomerVideoDispatchError({
          code: "PROVIDER_ERROR",
          message: quotaReceipt.consumed
            ? "这条片没能开始做，额度已自动返还。请过几分钟到成品库打开它重试。"
            : "这条片没能开始做。请过几分钟到成品库打开它重试。",
          retryable: false,
          action: "contact_support",
          reason: "FILM_NOT_ACCEPTED",
        }),
        503,
      );
    }

    const first = batchResults[0];
    /// 给前端一个明确「下一步去哪」+ user-facing status，避免 hardcode 路径。
    /// 直接到这条片自己的页面：进度、预计时间、取消都在那里（2026-12-31，之前先到列表、还要再点一次）
    const nextUrl =
      request.userType === "platform"
        ? `/app/library/${first.deliveryOrderId}`
        : request.userType === "business"
          ? `/business/products?highlight=${first.deliveryOrderId}`
          : `/personal/videos?highlight=${first.deliveryOrderId}`;
    const userStatus = deriveBusinessStatus({
      /// 提交途中在别的页面点了取消：取消算数，片子的页面会写明，这里不当成出错
      briefStatus: submittedJobs.every((job) => job?.status === "CANCELLED")
        ? VideoBriefStatus.RENDER_FAILED
        : VideoBriefStatus.RENDER_QUEUED,
      segmentsTotal: first.videoJobs.length,
      segmentsSucceeded: 0,
    });

    const responseBody = {
      ok: true,
      deliveryOrderId: first.deliveryOrderId,
      briefId: first.briefId,
      videoJobs: first.videoJobs,
      batch: batchResults.map((b) => ({
        briefId: b.briefId,
        deliveryOrderId: b.deliveryOrderId,
      })),
      planPreview: plan.planPreview,
      nextUrl,
      userStatus,
    };
    return finalResponse(responseBody, 200);
  } catch (err) {
    console.error("[/api/video-generation/dispatch]", err);
    /// 扣费之后抛异常（D1 / 1.4）：故事板能证明本请求一条任务都没落库
    /// （brief 事务已回滚、预留仍在；或 brief 挂上了故事板但没有任何 VideoJob）
    /// 时立即返还。证据不成立就失败关闭，交给清扫器按条对账。
    try {
      const compensation = await compensateDirectDispatchQuota({
        requestId: dispatchRequestId,
        userId: session.user.id,
        briefIds: [],
        videoDispatchAmount: videoDispatchQuotaAmount,
        seedanceSegmentAmount: seedanceSegmentQuotaAmount,
        periodKey: quotaReceipt.periodKey,
        quotaWasMetered: quotaReceipt.consumed,
        reason: "dispatch_threw_before_any_job",
        responseStatus: 500,
        evidence: "zero_jobs",
        storyboardRunId: storyboardRunId.data,
      });
      if (compensation.compensated) {
        const refundNote = quotaReceipt.consumed ? "本次额度已自动返还。" : "";
        // 额度已返还：没建出 brief 时 finalResponse 会顺带释放故事板预留，可直接重提。
        quotaMayBeConsumed = false;
        return finalResponse(
          toCustomerVideoDispatchError(
            providerSubmissionStarted
              ? {
                  code: "INTERNAL_ERROR",
                  message: `视频任务未能开始生成，${refundNote}请重新生成故事板后再提交；若持续发生，请联系支持。`,
                  retryable: false,
                  action: "contact_support",
                  reason: "SCRIPT_RESTART_NEEDED",
                }
              : {
                  code: "INTERNAL_ERROR",
                  message: `任务未能完成登记，${refundNote}可以直接重新提交。`,
                  retryable: true,
                  action: "retry",
                },
          ),
          500,
        );
      }
    } catch (compensationError) {
      console.warn("[dispatch] zero-job quota compensation not applicable", {
        requestId: dispatchRequestId,
        error:
          compensationError instanceof Error
            ? compensationError.message
            : String(compensationError),
      });
    }
    if (!providerSubmissionStarted) return leaveForSweep();
    return finalResponse(
      toCustomerVideoDispatchError({
        code: "SUBMISSION_ACK_UNKNOWN",
        message: "生成服务的接收状态尚未确认。为避免重复计费，请联系支持核对。",
        retryable: false,
        action: "contact_support",
      }),
      500,
    );
  }
}

function firstLine(text: string): string {
  const t = text.trim();
  if (!t) return "";
  return t.split("\n")[0].slice(0, 200);
}

function simpleLanguageCode(lang: string): string {
  return lang.split("-")[0].toLowerCase();
}

function countryFromLanguage(lang: string): string {
  const parts = lang.split("-");
  if (parts.length === 2) return parts[1].toUpperCase();
  switch (parts[0].toLowerCase()) {
    case "zh":
      return "CN";
    case "en":
      return "US";
    case "fr":
      return "FR";
    case "de":
      return "DE";
    case "ja":
      return "JP";
    case "es":
      return "ES";
    default:
      return "US";
  }
}
