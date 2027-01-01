import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-auth";
import { quotaErrorResponse } from "@/lib/api-quota";
import { customerApiError } from "@/lib/contracts/customer-api";
import { uploadBlobSuccess } from "@/lib/contracts/upload-blob";
import { createOwnedMediaAsset } from "@/lib/services/media-asset-service";
import { assertQuotaForSession } from "@/lib/services/quota-service";
import { getStorageProvider } from "@/lib/storage";
import { validateFileMagicBytes } from "@/lib/upload/media-file-validation";
import { withoutImageMetadata } from "@/lib/upload/strip-image-metadata";
import {
  MAX_UPLOAD_BYTES,
  SAFE_UPLOAD_PREFIX,
  SUPPORTED_UPLOAD_TYPES,
  UPLOAD_TOO_LARGE_MESSAGE,
  UPLOAD_UNSUPPORTED_TYPE_MESSAGE,
  extensionForMime,
} from "@/lib/upload/upload-policy";

interface UploadBlobDependencies {
  requireAuth: typeof requireAuth;
  getStorageProvider: typeof getStorageProvider;
  validateFileMagicBytes: typeof validateFileMagicBytes;
  assertQuotaForSession: typeof assertQuotaForSession;
  createOwnedMediaAsset: typeof createOwnedMediaAsset;
  randomUUID: () => string;
}

const defaultDependencies: UploadBlobDependencies = {
  requireAuth,
  getStorageProvider,
  validateFileMagicBytes,
  assertQuotaForSession,
  createOwnedMediaAsset,
  randomUUID,
};

function validationError(message: string, status = 400) {
  return NextResponse.json(
    customerApiError({
      code: "VALIDATION_FAILED",
      message,
      retryable: false,
      action: "fix_request",
    }),
    { status },
  );
}

function unavailableError(args: {
  code: "STORAGE_UNAVAILABLE" | "QUOTA_CHECK_UNAVAILABLE" | "SERVICE_UNAVAILABLE";
  message: string;
  action?: "retry" | "wait" | "contact_support";
}) {
  return NextResponse.json(
    customerApiError({
      code: args.code,
      message: args.message,
      retryable: args.action !== "contact_support",
      action: args.action ?? "retry",
    }),
    { status: 503 },
  );
}

/**
 * 通用素材上传：前端以 POST multipart/form-data 上传单文件。
 * 用于产品参考图、自定义参考图等。
 *
 * 走 storage provider 抽象层，不直接 import @vercel/blob（现在只有 Vercel Blob 一个实现）。
 *
 * 鉴权：任何已登录账号（含 BUSINESS / PERSONAL / 内部 staff）均可调用，
 * 由 size + MIME 白名单 + 文件名 prefix 兜底防滥用。Phase 7a 已加单用户配额。
 *
 * 成功响应返回服务端持有的资产 ID；后续创作请求只提交 ID，不信任外部 URL。
 *
 * ⚠️ 部署在 Vercel 上时，这条中转路径只收得下 4.5MB 以内的文件：函数请求体超过上限，
 * 平台直接回 413 FUNCTION_PAYLOAD_TOO_LARGE（纯文本），本 handler 根本不会被调用
 * （10-30 CEO 演示翻车）。Vercel Blob 存储下，前端一律走 ticket → 直传 → complete
 * （src/lib/upload/blob-xhr.ts），不会再调这里；这条只给旧客户端兜底，也是发布后冒烟「5MB 必 413」的对照对象。
 */
export function createUploadBlobPostHandler(
  overrides: Partial<UploadBlobDependencies> = {},
) {
  const dependencies = { ...defaultDependencies, ...overrides };
  return async function uploadBlobPost(req: NextRequest) {
  const guard = await dependencies.requireAuth();
  if (!guard.ok) return guard.response;

  const form = await req.formData().catch(() => null);
  if (!form) {
    return validationError("无法读取上传内容，请重新选择文件后重试。");
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return validationError("缺少 file 字段");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return validationError(UPLOAD_TOO_LARGE_MESSAGE, 413);
  }
  if (!SUPPORTED_UPLOAD_TYPES.test(file.type)) {
    return validationError(UPLOAD_UNSUPPORTED_TYPE_MESSAGE, 415);
  }
  const magic = await dependencies.validateFileMagicBytes(file).catch(() => null);
  if (!magic) {
    return validationError("素材文件无法读取，请重新导出原始文件后再试。", 415);
  }
  if (!magic.ok) {
    return validationError(
      `素材上传失败：${magic.reason}。请重新导出原始文件后再试。`,
      415,
    );
  }
  /// 以文件签名为准：扩展名与内容不符的图（.png 名字、JPEG 内容）按真实类型存储与声明。
  const mimeType = magic.detected && magic.detected.split("/")[0] === "image" ? magic.detected : file.type;
  const prefix = (form.get("prefix") as string | null) ?? "uploads";
  if (!SAFE_UPLOAD_PREFIX.test(prefix)) {
    return validationError("上传目录不合法，请刷新页面后重试。");
  }
  const extension = extensionForMime(mimeType);
  const key = `${prefix}/${dependencies.randomUUID()}${extension}`;

  let storage: ReturnType<typeof getStorageProvider>;
  try {
    storage = dependencies.getStorageProvider();
  } catch {
    return unavailableError({
      code: "STORAGE_UNAVAILABLE",
      message: "素材上传服务暂不可用，请联系运营核对部署配置。",
      action: "contact_support",
    });
  }
  if (!storage.isConfigured()) {
    return unavailableError({
      code: "STORAGE_UNAVAILABLE",
      message: "素材上传服务暂不可用，请联系运营核对部署配置。",
      action: "contact_support",
    });
  }

  /// 照片里的拍摄地点等元数据在存之前去掉
  const original = new Uint8Array(await file.arrayBuffer());
  const bytes = await withoutImageMetadata(original);

  try {
    await dependencies.assertQuotaForSession(guard.session, "BLOB_UPLOAD_BYTES", bytes.byteLength);
  } catch (err) {
    const quotaRes = quotaErrorResponse(err);
    if (quotaRes) return quotaRes;
    return unavailableError({
      code: "QUOTA_CHECK_UNAVAILABLE",
      message: "暂时无法核对上传额度，请稍后重试。",
      action: "wait",
    });
  }

  /// 用户上传素材走 uploads bucket（与生成视频成品的 renders bucket 隔离）
  /// access=public：当前业务模型里素材 URL 需要长期可被 AI provider 拉取（Seedance / Ark vision），
  /// 不能用短时效 signed URL。
  let result: Awaited<ReturnType<typeof storage.uploadFile>> | null = null;
  let assetPersisted = false;
  let stage: "storage_upload" | "asset_persistence" = "storage_upload";
  try {
    result = await storage.uploadFile("uploads", bytes === original ? file : new Blob([Buffer.from(bytes)]), {
      key,
      access: "public",
      contentType: mimeType || undefined,
    });
    stage = "asset_persistence";
    const asset = await dependencies.createOwnedMediaAsset({
      userId: guard.session.user.id,
      storageKey: result.key,
      url: result.url,
      mimeType,
      bytes,
    });
    assetPersisted = true;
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
  } catch (error) {
    if (result && !assetPersisted) {
      await storage.deleteObject("uploads", result.key).catch(() => undefined);
    }
    console.error("[upload/blob] request failed", {
      stage,
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return result
      ? unavailableError({
          code: "SERVICE_UNAVAILABLE",
          message: "素材登记暂不可用，请稍后重试。",
          action: "retry",
        })
      : unavailableError({
          code: "STORAGE_UNAVAILABLE",
          message: "素材存储暂不可用，请稍后重试。",
          action: "retry",
        });
  }
  };
}

export const POST = createUploadBlobPostHandler();
