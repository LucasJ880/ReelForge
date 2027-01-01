import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-auth";
import { quotaErrorResponse } from "@/lib/api-quota";
import type { CustomerErrorTextCode } from "@/i18n/error-copy";
import { customerApiError } from "@/lib/contracts/customer-api";
import {
  uploadBlobSuccess,
  uploadCompleteRequestSchema,
} from "@/lib/contracts/upload-blob";
import { cleanCopyPathname } from "@/lib/services/direct-upload-service";
import {
  createOwnedMediaAsset,
  findOwnedMediaAssetByStorageKey,
  UnreadableImageError,
  type MediaAssetRecord,
} from "@/lib/services/media-asset-service";
import { assertQuotaForSession } from "@/lib/services/quota-service";
import { getStorageProvider } from "@/lib/storage";
import { verifyDirectUploadTicket } from "@/lib/upload/direct-upload-ticket";
import { validateMediaMagicBytes } from "@/lib/upload/media-file-validation";
import { withoutImageMetadata } from "@/lib/upload/strip-image-metadata";
import { MAX_UPLOAD_BYTES, UPLOAD_TOO_LARGE_MESSAGE } from "@/lib/upload/upload-policy";

/// 登记要把对象读回来算哈希与尺寸；100MB 视频在同区读一遍要几秒，给足余量。
export const maxDuration = 60;

interface StoredObject {
  url: string;
  size: number;
}

interface UploadCompleteDependencies {
  requireAuth: typeof requireAuth;
  verifyTicket: typeof verifyDirectUploadTicket;
  findExistingAsset: typeof findOwnedMediaAssetByStorageKey;
  headObject: (pathname: string) => Promise<StoredObject | null>;
  readObject: (url: string) => Promise<Uint8Array>;
  storeObject: (pathname: string, bytes: Uint8Array, contentType: string) => Promise<{ url: string }>;
  deleteObject: (pathname: string) => Promise<void>;
  assertQuotaForSession: typeof assertQuotaForSession;
  createOwnedMediaAsset: typeof createOwnedMediaAsset;
}

const defaultDependencies: UploadCompleteDependencies = {
  requireAuth,
  verifyTicket: verifyDirectUploadTicket,
  findExistingAsset: findOwnedMediaAssetByStorageKey,
  headObject: async (pathname) => {
    const { BlobNotFoundError, head } = await import("@vercel/blob");
    try {
      const blob = await head(pathname, { token: process.env.BLOB_READ_WRITE_TOKEN });
      return { url: blob.url, size: blob.size };
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  },
  readObject: async (url) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`object read failed: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  },
  /// 覆盖写：上一次存完没来得及登记就断了，重试时还是这个地址、同样的内容
  storeObject: (pathname, bytes, contentType) =>
    getStorageProvider().uploadBuffer("uploads", bytes, {
      key: pathname,
      access: "public",
      contentType,
      overwrite: true,
    }),
  deleteObject: async (pathname) => {
    const { del } = await import("@vercel/blob");
    await del(pathname, { token: process.env.BLOB_READ_WRITE_TOKEN });
  },
  assertQuotaForSession,
  createOwnedMediaAsset,
};

function assetResponse(asset: MediaAssetRecord) {
  return NextResponse.json(
    uploadBlobSuccess({
      asset: {
        id: asset.id,
        url: asset.url,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
      },
    }),
    { status: 201 },
  );
}

function errorResponse(args: {
  status: number;
  code: "VALIDATION_FAILED" | "ASSET_MISSING" | "STORAGE_UNAVAILABLE" | "QUOTA_CHECK_UNAVAILABLE" | "SERVICE_UNAVAILABLE";
  message: string;
  action: "fix_request" | "replace_asset" | "retry" | "wait";
  /** 页面按它说得更细：见 uploadFailureCode */
  reason?: CustomerErrorTextCode;
}) {
  return NextResponse.json(
    {
      ...customerApiError({
        code: args.code,
        message: args.message,
        /// 与 customer-api 的恢复语义表一致：只有「重试 / 稍等」是可重试的
        retryable: args.action === "retry" || args.action === "wait",
        action: args.action,
      }),
      ...(args.reason ? { reason: args.reason } : {}),
    },
    { status: args.status },
  );
}

/**
 * 浏览器直传第三步：凭票据登记资产。
 *
 * 只信票据里签过的路径与类型，再把对象从存储读回来亲自验：大小、文件签名、额度。
 * 照片带着拍摄地点等元数据的，登记的是去掉之后的副本，原图删掉。
 * 任何一关不过都删掉对象，不留没人认领的文件；同一张票据重复登记返回同一条资产，
 * 不重复扣额度（网络抖动时前端会重试这一步）。
 */
export function createUploadCompletePostHandler(
  overrides: Partial<UploadCompleteDependencies> = {},
) {
  const dependencies = { ...defaultDependencies, ...overrides };
  return async function uploadCompletePost(req: NextRequest) {
    const guard = await dependencies.requireAuth();
    if (!guard.ok) return guard.response;
    const userId = guard.session.user.id;

    const parsed = uploadCompleteRequestSchema.safeParse(await req.json().catch(() => null));
    const ticket = parsed.success
      ? dependencies.verifyTicket(parsed.data.ticket, { userId })
      : null;
    if (!ticket) {
      return errorResponse({
        status: 400,
        code: "VALIDATION_FAILED",
        message: "上传凭证无效或已过期，请重新选择文件上传。",
        action: "fix_request",
      });
    }

    const cleanPathname = cleanCopyPathname(ticket.pathname);
    const findRegistered = async () => {
      for (const storageKey of [ticket.pathname, cleanPathname]) {
        const asset = await dependencies.findExistingAsset({ userId, storageKey }).catch(() => null);
        if (asset) return asset;
      }
      return null;
    };
    const existing = await findRegistered();
    if (existing) return assetResponse(existing);

    const discard = (pathname = ticket.pathname) => dependencies.deleteObject(pathname).catch(() => undefined);

    let stored: StoredObject | null;
    let bytes: Uint8Array;
    try {
      stored = await dependencies.headObject(ticket.pathname);
      if (!stored) {
        /// 同一张票据的另一个请求可能刚登记完、把原图删了
        const raced = await findRegistered();
        if (raced) return assetResponse(raced);
        return errorResponse({
          status: 409,
          code: "ASSET_MISSING",
          message: "文件还没有传完，请重新选择文件上传。",
          action: "replace_asset",
        });
      }
      if (stored.size > MAX_UPLOAD_BYTES) {
        await discard();
        return errorResponse({
          status: 413,
          code: "VALIDATION_FAILED",
          message: UPLOAD_TOO_LARGE_MESSAGE,
          action: "fix_request",
        });
      }
      bytes = await dependencies.readObject(stored.url);
    } catch (error) {
      console.error("[upload/blob/complete] storage read failed", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
      return errorResponse({
        status: 503,
        code: "STORAGE_UNAVAILABLE",
        message: "素材存储暂不可用，请稍后重试。",
        action: "retry",
      });
    }

    const magic = validateMediaMagicBytes(bytes.subarray(0, 32), ticket.contentType);
    if (!magic.ok) {
      await discard();
      return errorResponse({
        status: 415,
        code: "VALIDATION_FAILED",
        message: `素材上传失败：${magic.reason}。请重新导出原始文件后再试。`,
        action: "fix_request",
      });
    }
    /// 以文件签名为准（与中转上传同一口径）：「.png 名字、JPEG 内容」按真实类型入库。
    const mimeType = magic.detected.startsWith("image/") ? magic.detected : ticket.contentType;

    const clean = await withoutImageMetadata(bytes);
    let object = { storageKey: ticket.pathname, url: stored.url, bytes };
    const discardAll = async () => {
      await discard();
      if (object.storageKey !== ticket.pathname) await discard(object.storageKey);
    };
    if (clean !== bytes) {
      try {
        const copy = await dependencies.storeObject(cleanPathname, clean, mimeType);
        object = { storageKey: cleanPathname, url: copy.url, bytes: clean };
      } catch (error) {
        /// 隐私政策写着「上传时去掉拍摄地点」：副本没存上就不登记，不拿带着地点的原图顶上。
        /// 再试一次是从头重传（浏览器不会拿旧票据再来），所以带着地点的原图也不留在存储里
        await discard();
        console.error("[upload/blob/complete] clean copy not stored", {
          name: error instanceof Error ? error.name : "UnknownError",
        });
        return errorResponse({
          status: 503,
          code: "STORAGE_UNAVAILABLE",
          message: "素材存储暂不可用，请稍后重试。",
          action: "retry",
        });
      }
    }

    try {
      await dependencies.assertQuotaForSession(guard.session, "BLOB_UPLOAD_BYTES", clean.byteLength);
    } catch (error) {
      await discardAll();
      const quotaResponse = quotaErrorResponse(error);
      if (quotaResponse) return quotaResponse;
      return errorResponse({
        status: 503,
        code: "QUOTA_CHECK_UNAVAILABLE",
        message: "暂时无法核对上传额度，请稍后重试。",
        action: "wait",
      });
    }

    try {
      const asset = await dependencies.createOwnedMediaAsset({ userId, mimeType, ...object });
      if (object.storageKey !== ticket.pathname) await discard();
      return assetResponse(asset);
    } catch (error) {
      /// 并发重放撞上 storageKey 唯一键：另一个请求已经登记成功，返回那一条，对象不能删。
      const raced = await findRegistered();
      if (raced) return assetResponse(raced);
      await discardAll();
      if (error instanceof UnreadableImageError) {
        return errorResponse({
          status: 415,
          code: "VALIDATION_FAILED",
          message: "这张图片读不出来，文件可能已经损坏。请换一张，或重新导出后再传。",
          action: "fix_request",
          reason: "FILE_DAMAGED",
        });
      }
      console.error("[upload/blob/complete] asset persistence failed", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
      return errorResponse({
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        message: "素材登记暂不可用，请稍后重试。",
        action: "retry",
      });
    }
  };
}

export const POST = createUploadCompletePostHandler();
