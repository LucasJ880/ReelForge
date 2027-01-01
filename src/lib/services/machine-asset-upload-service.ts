import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { customerApiError, type CustomerApiError } from "@/lib/contracts/customer-api";
import {
  MACHINE_ASSET_IDEMPOTENCY_KEY_MAX,
  MACHINE_ASSET_IMAGE_TYPES,
  hashMachineAssetSource,
  type MachineAssetUploadResponse,
} from "@/lib/contracts/machine-asset-api";
import { isDemoAccountEmail } from "@/lib/demo-account";
import { db } from "@/lib/db";
import {
  createOwnedMediaAsset,
  UnreadableImageError,
  type MediaAssetRecord,
} from "@/lib/services/media-asset-service";
import {
  QuotaExceededError,
  RateLimitExceededError,
  assertQuotaForUser,
} from "@/lib/services/quota-service";
import { bumpRateLimit, hourlyWindowKey } from "@/lib/services/rate-limit-service";
import { getStorageProvider, type StorageProvider } from "@/lib/storage";
import { detectMediaMime } from "@/lib/upload/media-file-validation";
import {
  PublicFetchError,
  fetchPublicUrl,
  normalizePublicUrl,
} from "@/lib/upload/public-url-fetch";
import { withoutImageMetadata } from "@/lib/upload/strip-image-metadata";
import { MAX_UPLOAD_BYTES, uploadsObjectPathname } from "@/lib/upload/upload-policy";

/**
 * 机器上传素材：把一张图放进机器令牌绑定账号的素材库。
 *
 * 与人工上传同一口径：同一个大小上限、按文件签名定类型（只收 png / jpg / webp）、
 * 同一个额度资源（BLOB_UPLOAD_BYTES，新资产扣一次）、同一个 uploads 桶与目录规则，
 * 所以 resolveOwnedImageAssets 对它与人工上传的图一视同仁。
 *
 * 幂等：先按 (userId, idempotencyKey) 唯一键占一行，再下载 / 存储 / 登记；
 * 同键同内容重放返回同一条资产，不再下载、不再存、不再扣额度；同键不同内容 409。
 * 占着但还没登记完的行在 2 分钟内算「进行中」，过期可被接手；失败时把占位立刻放掉，
 * 调用方用同一个键重试即可（不删行，只把占位时间拨回去）。
 */

export const MACHINE_ASSET_CLAIM_STALE_MS = 2 * 60 * 1000;
export const MACHINE_ASSET_UPLOAD_PREFIX = "unified-input";
const DEFAULT_RATE_LIMIT_PER_HOUR = 60;

export class MachineAssetUploadError extends Error {
  readonly status: number;
  readonly body: CustomerApiError;

  constructor(status: number, body: CustomerApiError) {
    super(body.error);
    this.name = "MachineAssetUploadError";
    this.status = status;
    this.body = body;
  }
}

function uploadError(
  status: number,
  code: CustomerApiError["code"],
  message: string,
  action: CustomerApiError["action"],
  retryable = false,
): MachineAssetUploadError {
  return new MachineAssetUploadError(status, customerApiError({ code, message, retryable, action }));
}

export function machineAssetIdempotencyKeyError(raw: string | null): MachineAssetUploadError | null {
  const key = raw?.trim() ?? "";
  if (!key || key.length > MACHINE_ASSET_IDEMPOTENCY_KEY_MAX) {
    return uploadError(400, "IDEMPOTENCY_KEY_REQUIRED", "缺少有效的提交标识。", "fix_request");
  }
  return null;
}

/** 下载失败的几类原因 → 给调用方看的话。不带链接、解析出的地址或对方的响应体。 */
export function machineAssetFetchError(error: PublicFetchError): MachineAssetUploadError {
  switch (error.kind) {
    case "invalid_url":
      return uploadError(400, "VALIDATION_FAILED", "图片链接不合法：只支持 https 默认端口、不带账号密码的公网链接。", "fix_request");
    case "blocked_address":
      return uploadError(400, "VALIDATION_FAILED", "链接指向的地址不允许访问。", "fix_request");
    case "too_large":
      return uploadError(413, "VALIDATION_FAILED", "图片超过 100MB 上限，请压缩后再传。", "fix_request");
    case "too_many_redirects":
      return uploadError(422, "VALIDATION_FAILED", "图片链接跳转次数过多，请直接给出图片本身的链接。", "fix_request");
    case "bad_status":
      if (error.upstreamStatus !== null && (error.upstreamStatus >= 500 || error.upstreamStatus === 429)) {
        return uploadError(502, "PROVIDER_ERROR", "图片所在的网站暂时没有正常响应，请稍后重试。", "retry", true);
      }
      return uploadError(422, "VALIDATION_FAILED", "图片链接下载不到图片，请确认链接可以公开访问。", "fix_request");
    case "timeout":
      return uploadError(504, "PROVIDER_TIMEOUT", "下载图片超时，请稍后重试或改用直接上传文件。", "retry", true);
    case "unreachable":
    default:
      return uploadError(502, "PROVIDER_ERROR", "暂时连不上图片所在的网站，请稍后重试。", "retry", true);
  }
}

export interface MachineAssetUploadRecord {
  id: string;
  userId: string;
  idempotencyKey: string;
  requestHash: string;
  assetId: string | null;
  claimedAt: Date;
}

export interface MachineAssetUser {
  id: string;
  email: string;
  disabledAt: Date | null;
  role: string | null;
  userType: string | null;
}

export interface MachineAssetUploadStore {
  findUser(userId: string): Promise<MachineAssetUser | null>;
  findClaim(userId: string, idempotencyKey: string): Promise<MachineAssetUploadRecord | null>;
  /** 插入占位行；撞上 (userId, idempotencyKey) 唯一键时抛 Prisma P2002（或 MACHINE_ASSET_CLAIM_CONFLICT）。 */
  insertClaim(input: { userId: string; idempotencyKey: string; requestHash: string }): Promise<MachineAssetUploadRecord>;
  /** 接手过期占位：只有 assetId 仍为空、占位时间仍早于 staleBefore 时才成功。 */
  takeOverStaleClaim(input: { id: string; staleBefore: Date; now: Date }): Promise<boolean>;
  completeClaim(id: string, assetId: string): Promise<void>;
  /** 失败后放掉占位：把占位时间拨回去，同一个键可以立刻重试。只动 assetId 为空的行。 */
  releaseClaim(id: string): Promise<void>;
  findAsset(userId: string, assetId: string): Promise<MediaAssetRecord | null>;
}

export interface MachineAssetUploadDependencies {
  store: MachineAssetUploadStore;
  fetchSource: (normalizedUrl: string, maxBytes: number) => Promise<Uint8Array>;
  getStorageProvider: () => Pick<StorageProvider, "isConfigured" | "uploadBuffer" | "deleteObject">;
  assertQuota: typeof assertQuotaForUser;
  createOwnedMediaAsset: typeof createOwnedMediaAsset;
  /** 每账号每小时新上传次数；超了抛 RateLimitExceededError。 */
  bumpRateLimit: (userId: string) => Promise<void>;
  randomUUID: () => string;
  now: () => Date;
}

export type MachineAssetSource =
  | { kind: "url"; sourceUrl: string }
  | { kind: "file"; bytes: Uint8Array; declaredType: string };

export interface MachineAssetUploadResult {
  httpStatus: 200 | 201;
  response: MachineAssetUploadResponse;
}

function isUniqueConflict(error: unknown): boolean {
  return (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
    || (error instanceof Error && error.message === "MACHINE_ASSET_CLAIM_CONFLICT");
}

const IMAGE_TYPES = new Set<string>(MACHINE_ASSET_IMAGE_TYPES);

/// multipart 声明的类型：空 / 通用二进制按签名判；明说是别的（视频、音频、文本……）直接 415。
function declaredTypeAcceptable(declared: string): boolean {
  const normalized = declared.trim().toLowerCase().split(";")[0]!.trim();
  if (normalized === "" || normalized === "application/octet-stream") return true;
  return normalized === "image/png" || normalized === "image/jpeg" || normalized === "image/jpg" || normalized === "image/webp";
}

const NOT_AN_IMAGE_MESSAGE = "只支持 png、jpg、webp 图片，文件内容不是支持的图片格式。";

function toResponse(asset: MediaAssetRecord, replayed: boolean): MachineAssetUploadResponse {
  return {
    ok: true,
    assetId: asset.id,
    mimeType: asset.mimeType as MachineAssetUploadResponse["mimeType"],
    width: asset.width,
    height: asset.height,
    bytes: asset.byteSize,
    replayed,
  };
}

async function replayOrReject(
  store: MachineAssetUploadStore,
  existing: MachineAssetUploadRecord,
  requestHash: string,
  now: Date,
): Promise<MachineAssetUploadResult | "take_over"> {
  if (existing.requestHash !== requestHash) {
    throw uploadError(409, "IDEMPOTENCY_CONFLICT", "这个提交标识已经用于另一张图片。", "fix_request");
  }
  if (existing.assetId) {
    const asset = await store.findAsset(existing.userId, existing.assetId);
    if (!asset) {
      throw uploadError(409, "IDEMPOTENCY_CONFLICT", "这个提交标识对应的素材已不可用，请换一个提交标识重新上传。", "fix_request");
    }
    return { httpStatus: 200, response: toResponse(asset, true) };
  }
  if (now.getTime() - existing.claimedAt.getTime() < MACHINE_ASSET_CLAIM_STALE_MS) {
    throw uploadError(409, "REQUEST_IN_PROGRESS", "同一个提交标识的上传正在进行，请稍后再查。", "refresh_status");
  }
  return "take_over";
}

/**
 * 占到这个键：返回占位行（本次请求负责上传），或直接返回重放结果。
 */
async function claim(
  deps: MachineAssetUploadDependencies,
  input: { userId: string; idempotencyKey: string; requestHash: string },
): Promise<MachineAssetUploadRecord | MachineAssetUploadResult> {
  const { store } = deps;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const now = deps.now();
    const existing = await store.findClaim(input.userId, input.idempotencyKey);
    if (existing) {
      const outcome = await replayOrReject(store, existing, input.requestHash, now);
      if (outcome !== "take_over") return outcome;
      const taken = await store.takeOverStaleClaim({
        id: existing.id,
        staleBefore: new Date(now.getTime() - MACHINE_ASSET_CLAIM_STALE_MS),
        now,
      });
      if (taken) return { ...existing, claimedAt: now };
      continue; // 别人先接手了：重读一次
    }
    try {
      return await store.insertClaim(input);
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      // 并发的同键请求先插进去了：重读，按重放 / 进行中处理
    }
  }
  throw uploadError(409, "REQUEST_IN_PROGRESS", "同一个提交标识的上传正在进行，请稍后再查。", "refresh_status");
}

export async function uploadMachineAssetWithDeps(
  deps: MachineAssetUploadDependencies,
  input: { userId: string; idempotencyKey: string; source: MachineAssetSource },
): Promise<MachineAssetUploadResult> {
  const user = await deps.store.findUser(input.userId);
  if (!user || user.disabledAt || isDemoAccountEmail(user.email)) {
    throw uploadError(403, "FORBIDDEN", "当前凭证不能上传素材。", "contact_support");
  }

  let requestHash: string;
  let normalizedUrl: string | null = null;
  if (input.source.kind === "url") {
    try {
      normalizedUrl = normalizePublicUrl(input.source.sourceUrl);
    } catch (error) {
      if (error instanceof PublicFetchError) throw machineAssetFetchError(error);
      throw error;
    }
    requestHash = hashMachineAssetSource({ kind: "url", normalizedUrl });
  } else {
    if (input.source.bytes.byteLength > MAX_UPLOAD_BYTES) {
      throw uploadError(413, "VALIDATION_FAILED", "图片超过 100MB 上限，请压缩后再传。", "fix_request");
    }
    if (input.source.bytes.byteLength === 0) {
      throw uploadError(400, "VALIDATION_FAILED", "上传的文件是空的。", "fix_request");
    }
    if (!declaredTypeAcceptable(input.source.declaredType)) {
      throw uploadError(415, "VALIDATION_FAILED", NOT_AN_IMAGE_MESSAGE, "fix_request");
    }
    requestHash = hashMachineAssetSource({ kind: "file", bytes: input.source.bytes });
  }

  const claimed = await claim(deps, {
    userId: user.id,
    idempotencyKey: input.idempotencyKey,
    requestHash,
  });
  if ("httpStatus" in claimed) return claimed;

  let completed = false;
  let stored: { key: string } | null = null;
  let storage: ReturnType<MachineAssetUploadDependencies["getStorageProvider"]> | null = null;
  let assetPersisted = false;
  try {
    await deps.bumpRateLimit(user.id);

    let bytes: Uint8Array;
    if (input.source.kind === "url") {
      try {
        bytes = await deps.fetchSource(normalizedUrl!, MAX_UPLOAD_BYTES);
      } catch (error) {
        if (error instanceof PublicFetchError) throw machineAssetFetchError(error);
        throw machineAssetFetchError(new PublicFetchError("unreachable"));
      }
    } else {
      bytes = input.source.bytes;
    }
    if (bytes.byteLength === 0) {
      throw uploadError(422, "VALIDATION_FAILED", NOT_AN_IMAGE_MESSAGE, "fix_request");
    }
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      throw uploadError(413, "VALIDATION_FAILED", "图片超过 100MB 上限，请压缩后再传。", "fix_request");
    }

    /// 以文件签名为准（与人工上传同一口径），不信声明类型、不信对方的 Content-Type。
    const detected = detectMediaMime(bytes.subarray(0, 32));
    if (!detected || !IMAGE_TYPES.has(detected)) {
      throw uploadError(415, "VALIDATION_FAILED", NOT_AN_IMAGE_MESSAGE, "fix_request");
    }
    const mimeType = detected;
    /// 拍摄地点等元数据去掉再存。幂等比对用的是调用方发来的原始内容（requestHash），不受影响
    bytes = await withoutImageMetadata(bytes);

    try {
      storage = deps.getStorageProvider();
    } catch {
      storage = null;
    }
    if (!storage || !storage.isConfigured()) {
      throw uploadError(503, "STORAGE_UNAVAILABLE", "素材上传服务暂不可用，请联系运营核对部署配置。", "contact_support");
    }

    try {
      await deps.assertQuota(
        { id: user.id, userType: user.userType, role: user.role },
        "BLOB_UPLOAD_BYTES",
        bytes.byteLength,
        { source: "machine_asset_upload" },
      );
    } catch (error) {
      if (error instanceof QuotaExceededError || error instanceof RateLimitExceededError) {
        throw error;
      }
      throw uploadError(503, "QUOTA_CHECK_UNAVAILABLE", "暂时无法核对上传额度，请稍后重试。", "wait", true);
    }

    const pathname = uploadsObjectPathname(MACHINE_ASSET_UPLOAD_PREFIX, deps.randomUUID(), mimeType);
    let uploaded: Awaited<ReturnType<StorageProvider["uploadBuffer"]>>;
    try {
      uploaded = await storage.uploadBuffer("uploads", bytes, {
        key: pathname,
        access: "public",
        contentType: mimeType,
      });
    } catch {
      throw uploadError(503, "STORAGE_UNAVAILABLE", "素材存储暂不可用，请稍后重试。", "retry", true);
    }
    stored = { key: uploaded.key };

    let asset: MediaAssetRecord;
    try {
      asset = await deps.createOwnedMediaAsset({
        userId: user.id,
        storageKey: uploaded.key,
        url: uploaded.url,
        mimeType,
        bytes,
      });
    } catch (error) {
      if (error instanceof UnreadableImageError) throw uploadError(415, "VALIDATION_FAILED", NOT_AN_IMAGE_MESSAGE, "fix_request");
      throw uploadError(503, "SERVICE_UNAVAILABLE", "素材登记暂不可用，请稍后重试。", "retry", true);
    }
    assetPersisted = true;

    try {
      await deps.store.completeClaim(claimed.id, asset.id);
      completed = true;
    } catch (error) {
      /// 资产已经登记成功：照常返回。占位过期后同键重放会再传一张，但不会丢图。
      console.error("[machine-asset-upload] claim completion failed", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
    }
    return { httpStatus: 201, response: toResponse(asset, false) };
  } catch (error) {
    if (stored && !assetPersisted && storage) {
      await storage.deleteObject("uploads", stored.key).catch(() => undefined);
    }
    throw error;
  } finally {
    if (!completed && !assetPersisted) {
      await deps.store.releaseClaim(claimed.id).catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------------
// 默认实现（Prisma / 真实存储 / 真实下载）
// ---------------------------------------------------------------------------

const prismaStore: MachineAssetUploadStore = {
  async findUser(userId) {
    const user = await db.adminUser.findUnique({
      where: { id: userId },
      select: { id: true, email: true, disabledAt: true, role: true, userType: true },
    });
    return user ? { ...user, role: user.role ?? null, userType: user.userType ?? null } : null;
  },
  async findClaim(userId, idempotencyKey) {
    return db.machineAssetUpload.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: { id: true, userId: true, idempotencyKey: true, requestHash: true, assetId: true, claimedAt: true },
    });
  },
  async insertClaim(input) {
    return db.machineAssetUpload.create({
      data: { userId: input.userId, idempotencyKey: input.idempotencyKey, requestHash: input.requestHash },
      select: { id: true, userId: true, idempotencyKey: true, requestHash: true, assetId: true, claimedAt: true },
    });
  },
  async takeOverStaleClaim(input) {
    const result = await db.machineAssetUpload.updateMany({
      where: { id: input.id, assetId: null, claimedAt: { lt: input.staleBefore } },
      data: { claimedAt: input.now },
    });
    return result.count === 1;
  },
  async completeClaim(id, assetId) {
    await db.machineAssetUpload.update({ where: { id }, data: { assetId } });
  },
  async releaseClaim(id) {
    await db.machineAssetUpload.updateMany({
      where: { id, assetId: null },
      data: { claimedAt: new Date(0) },
    });
  },
  async findAsset(userId, assetId) {
    return db.mediaAsset.findFirst({ where: { id: assetId, userId } });
  },
};

function machineAssetRateLimitPerHour(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number.parseInt(env.MACHINE_ASSET_UPLOAD_RATE_LIMIT_PER_HOUR ?? "", 10);
  const value = Number.isFinite(configured) ? configured : DEFAULT_RATE_LIMIT_PER_HOUR;
  return Math.max(1, Math.min(value, 1000));
}

const defaultDependencies: MachineAssetUploadDependencies = {
  store: prismaStore,
  fetchSource: async (normalizedUrl, maxBytes) => (await fetchPublicUrl(normalizedUrl, { maxBytes })).bytes,
  getStorageProvider,
  assertQuota: assertQuotaForUser,
  createOwnedMediaAsset,
  bumpRateLimit: async (userId) => {
    await bumpRateLimit(
      `machine-asset-upload:user:${userId}`,
      hourlyWindowKey(),
      machineAssetRateLimitPerHour(),
      "素材上传过于频繁，请一小时后再试。",
    );
  },
  randomUUID,
  now: () => new Date(),
};

export async function uploadMachineAsset(input: {
  userId: string;
  idempotencyKey: string;
  source: MachineAssetSource;
}): Promise<MachineAssetUploadResult> {
  return uploadMachineAssetWithDeps(defaultDependencies, input);
}

export const __test__ = { machineAssetRateLimitPerHour, declaredTypeAcceptable };
