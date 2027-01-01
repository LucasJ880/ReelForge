import { createHash } from "node:crypto";
import {
  Prisma,
  VideoDispatchRequestState,
  type VideoDispatchRequest,
} from "@prisma/client";
import { db } from "@/lib/db";
import { toCustomerVideoDispatchResponse } from "@/lib/api/customer-video-dispatch";
import type { VideoRouteSnapshot } from "@/lib/video-generation/video-route-registry";
import { retryWrite } from "./retry-write";

export const IDEMPOTENCY_KEY_HEADER = "idempotency-key";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

export function hashVideoDispatchRequest(
  body: unknown,
  videoRouteSnapshot?: VideoRouteSnapshot,
): string {
  const hashInput = videoRouteSnapshot
    ? { body, videoRouteSnapshot }
    : body;
  return createHash("sha256").update(canonicalJson(hashInput)).digest("hex");
}

export function validateIdempotencyKey(raw: string | null): string | null {
  if (!raw || raw !== raw.trim() || raw.length > 200) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(raw)) return null;
  return raw;
}

type Acquired = {
  outcome: "acquired";
  request: VideoDispatchRequest;
};

type Existing =
  | {
      outcome: "replay";
      status: number;
      body: unknown;
    }
  | { outcome: "conflict" }
  | {
      outcome: "in_progress";
      /// 派发接口最长跑 300 秒：比这还久没有结果，就是中途断了，不会再有人接着做
      interrupted: boolean;
    };

export type VideoDispatchClaim = Acquired | Existing;

const DISPATCH_ROUTE_BOUND_MS = 300_000;

function inProgressSince(startedAt: Date): Existing {
  return { outcome: "in_progress", interrupted: Date.now() - startedAt.getTime() > DISPATCH_ROUTE_BOUND_MS };
}

function classifyExisting(
  existing: VideoDispatchRequest,
  requestHash: string,
): Existing {
  if (existing.requestHash !== requestHash) return { outcome: "conflict" };
  if (
    existing.state === VideoDispatchRequestState.PROCESSING ||
    existing.responseStatus == null ||
    existing.responseBody == null
  ) {
    return inProgressSince(existing.createdAt);
  }
  const body = toCustomerVideoDispatchResponse(existing.responseBody);
  return {
    outcome: "replay",
    status:
      !body.ok && existing.responseStatus >= 200 && existing.responseStatus < 300
        ? 409
        : existing.responseStatus,
    body,
  };
}

/**
 * 上一次没做成、什么都没留下（没扣额度、没建片子）：存的答复说「可以再提交」，或者说额度用完了——
 * 额度会变（升了档、退回来一条、到了下个月），再来时要重新数。
 * 这样的错误只说明当时不行，不能当成这个提交标识的最终答复一直重放。
 */
function canRunAgain(existing: VideoDispatchRequest, requestHash: string): boolean {
  if (
    existing.requestHash !== requestHash ||
    existing.state !== VideoDispatchRequestState.FAILED ||
    existing.quotaConsumedAt !== null ||
    existing.responseBody === null
  ) {
    return false;
  }
  const body = toCustomerVideoDispatchResponse(existing.responseBody);
  return !body.ok && (body.retryable || body.code === "QUOTA_EXCEEDED");
}

async function resolveExisting(
  existing: VideoDispatchRequest,
  requestHash: string,
): Promise<VideoDispatchClaim> {
  if (!canRunAgain(existing, requestHash)) return classifyExisting(existing, requestHash);
  /// 接着用同一行，不另建一行：扣费流水、故事板预留都认这个 id。条件更新保证两次点击只有一次接得走。
  const reopened = {
    state: VideoDispatchRequestState.PROCESSING,
    responseStatus: null,
    completedAt: null,
    /// 按条返还按「片子建在请求开始后一刻钟内」认领，清扫按它算这次停了多久：都从这一次重新起算
    createdAt: new Date(),
  };
  const taken = await db.videoDispatchRequest.updateMany({
    where: { id: existing.id, state: VideoDispatchRequestState.FAILED, quotaConsumedAt: null },
    data: { ...reopened, responseBody: Prisma.DbNull },
  });
  return taken.count === 1
    ? { outcome: "acquired", request: { ...existing, ...reopened, responseBody: null } }
    : inProgressSince(reopened.createdAt);
}

export async function claimVideoDispatchRequest(args: {
  userId: string;
  idempotencyKey: string;
  requestHash: string;
  videoRouteSnapshot?: VideoRouteSnapshot;
}): Promise<VideoDispatchClaim> {
  const existing = await db.videoDispatchRequest.findUnique({
    where: {
      userId_idempotencyKey: {
        userId: args.userId,
        idempotencyKey: args.idempotencyKey,
      },
    },
  });
  if (existing) return resolveExisting(existing, args.requestHash);

  try {
    const request = await db.videoDispatchRequest.create({
      data: {
        userId: args.userId,
        idempotencyKey: args.idempotencyKey,
        requestHash: args.requestHash,
        ...(args.videoRouteSnapshot ?? {}),
      },
    });
    return { outcome: "acquired", request };
  } catch (error) {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    ) {
      throw error;
    }
    const raced = await db.videoDispatchRequest.findUnique({
      where: {
        userId_idempotencyKey: {
          userId: args.userId,
          idempotencyKey: args.idempotencyKey,
        },
      },
    });
    if (!raced) throw error;
    return resolveExisting(raced, args.requestHash);
  }
}

/** 额度已扣，记在请求行上：返还要凭它。可以重复写——上一次可能写成了，只是没等到回音。 */
export async function markVideoDispatchQuotaConsumed(requestId: string) {
  const result = await retryWrite("dispatch quota marker", () =>
    db.videoDispatchRequest.updateMany({
      where: { id: requestId, state: VideoDispatchRequestState.PROCESSING },
      data: { quotaConsumedAt: new Date() },
    }),
  );
  if (result.count !== 1) {
    throw new VideoDispatchPersistenceConflictError(
      "quota ownership marker was not persisted",
    );
  }
  return result;
}

export class VideoDispatchPersistenceConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VideoDispatchPersistenceConflictError";
  }
}

export async function completeVideoDispatchRequest(args: {
  requestId: string;
  status: number;
  body: unknown;
}) {
  const safeBody = toCustomerVideoDispatchResponse(args.body);
  const responseStatus =
    !safeBody.ok && args.status >= 200 && args.status < 300 ? 409 : args.status;
  const state =
    responseStatus >= 200 && responseStatus < 300
      ? VideoDispatchRequestState.COMPLETED
      : VideoDispatchRequestState.FAILED;
  const completedAt = new Date();
  const result = await retryWrite("dispatch response", () =>
    db.videoDispatchRequest.updateMany({
      /// 带上自己写的 completedAt：上一次写成了、没等到回音时，再写一遍还认得出是自己那一份
      where: {
        id: args.requestId,
        OR: [{ state: VideoDispatchRequestState.PROCESSING }, { completedAt }],
      },
      data: {
        state,
        responseStatus,
        responseBody: safeBody as Prisma.InputJsonValue,
        completedAt,
      },
    }),
  );
  if (result.count !== 1) {
    throw new VideoDispatchPersistenceConflictError(
      "dispatch response was not persisted",
    );
  }
  return result;
}

export const __test__ = { canonicalJson, classifyExisting };
