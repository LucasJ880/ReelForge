import { CUSTOMER_ERROR_COPY, type CustomerErrorTextCode } from "@/i18n/error-copy";
import { normalizeLocale } from "@/i18n/config";
import { CustomerFacingError } from "@/lib/api/customer-error-text";
import type { UploadTicketResponse } from "@/lib/contracts/upload-blob";
import { detectMediaMime } from "@/lib/upload/media-file-validation";
import { createStallWatchdog, mergeAbortSignals } from "@/lib/upload/stall-watchdog";

export interface BlobUploadResult {
  assetId: string;
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

/**
 * 上传没成。带错误码，界面用 `customerExceptionText` 按语言说话。
 * `message` 也是一句现成的话（跟着页面语言）：品牌页和欢迎页还在直接显示 `error.message`，不能让它们亮出一个错误码。
 */
export class UploadFailure extends CustomerFacingError {
  constructor(code: CustomerErrorTextCode, status: number | null = null) {
    super(code, status);
    this.name = "UploadFailure";
    const pageLocale = typeof document === "undefined" ? null : document.documentElement.lang;
    this.message = CUSTOMER_ERROR_COPY[normalizeLocale(pageLocale)][code];
  }
}

export interface BlobUploadOptions {
  file: File;
  endpoint?: string;
  prefix?: string;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

/// 超过这个大小走分片直传：分片并行、失败分片自动重试，手机网络传大视频更稳。
const MULTIPART_THRESHOLD_BYTES = 32 * 1024 * 1024;

interface AssetPayload {
  asset?: {
    id?: string;
    url?: string;
    mimeType?: string;
    width?: number | null;
    height?: number | null;
  };
  code?: string;
  reason?: string;
}

/**
 * 全站素材上传的唯一入口（创作页、品牌包、上手引导、批量、商品锚点、产品图共用）。
 *
 * 10-30 CEO 演示翻车：手机原图 3–8MB，而 Vercel 函数请求体上限是 4.5MB——文件只要
 * 穿过 /api/upload/blob，平台就直接回 413 FUNCTION_PAYLOAD_TOO_LARGE，我们的代码根本
 * 没被调用；本地 next dev 没有这个上限，所以本地怎么测都是好的。现在文件不经过函数：
 *   1. POST {endpoint}/ticket   只报类型与大小，换一张限定路径 / 类型 / 大小的写入凭证
 *   2. 浏览器直接 PUT 到 Vercel Blob（100MB 以内都行）
 *   3. POST {endpoint}/complete 服务端验签名、扣额度、登记资产，返回资产 ID
 * 文件永远不退回去穿过函数：旧的 multipart 中转（POST {endpoint}）在 Vercel 上收不了 4.5MB 以上。
 */
export async function uploadBlobWithProgress({
  file,
  endpoint = "/api/upload/blob",
  prefix = "unified-input",
  signal,
  onProgress,
}: BlobUploadOptions): Promise<BlobUploadResult> {
  if (signal?.aborted) throw abortError();
  const contentType = await uploadContentType(file);
  const ticket = await postJson<UploadTicketResponse>(
    `${endpoint}/ticket`,
    { contentType, size: file.size, prefix },
    signal,
  );

  const { put } = await import("@vercel/blob/client");
  /// 存储客户端遇到网络错误 / 5xx 会不声不响地重试十几分钟。卡住看门狗盯着「传到过的最远位置」，
  /// 太久不往前就中止并明说卡住了——不让商家对着一个永远「上传中」的格子干等。
  const stall = new AbortController();
  let stalled = false;
  const watchdog = createStallWatchdog({
    onStall: () => {
      stalled = true;
      stall.abort();
    },
  });
  const merged = mergeAbortSignals([signal, stall.signal]);
  try {
    /// 中止要当场算数：存储客户端在两次重试之间是干等的（越等越久，能到一两分钟），
    /// 那时收到中止也要等到下一次重试才理会。网断了的那张图会一直停在「上传中」，取消也没反应。
    await Promise.race([
      put(ticket.pathname, file, {
        access: "public",
        token: ticket.clientToken,
        contentType,
        multipart: file.size > MULTIPART_THRESHOLD_BYTES,
        abortSignal: merged.signal,
        onUploadProgress: ({ loaded, percentage }) => {
          watchdog.progress(loaded);
          /// 100 留给登记完成：对象传完、资产还没入库时不该显示「已完成」
          onProgress?.(Math.min(99, Math.round(percentage)));
        },
      }),
      rejectOnAbort(merged.signal),
    ]);
  } catch (error) {
    /// 商家自己取消的优先：取消就是取消，不报错
    if (signal?.aborted) throw abortError();
    if (stalled) {
      console.warn("[upload] direct upload stalled");
      /// 和「没传上去」分开说：商家知道不是文件的问题，再试一次就行
      throw new UploadFailure("UPLOAD_STALLED");
    }
    console.warn("[upload] direct upload failed", error instanceof Error ? error.name : error);
    throw new UploadFailure("UPLOAD_FAILED");
  } finally {
    watchdog.stop();
    merged.release();
  }

  const completed = await postJson<AssetPayload>(
    `${endpoint}/complete`,
    { ticket: ticket.ticket },
    signal,
  );
  const result = toUploadResult(completed);
  if (!result) throw new UploadFailure("UPLOAD_FAILED");
  onProgress?.(100);
  return result;
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(abortError());
    signal.addEventListener("abort", () => reject(abortError()), { once: true });
  });
}

function abortError(): DOMException {
  return new DOMException("上传已取消", "AbortError");
}

/// 手机相册、微信转存常见「.png 名字、JPEG 内容」，有的安卓文件管理器干脆不报类型：图片一律按文件签名声明类型，
/// 与服务端中转同一口径（签名对不上的交给 complete 拒收并删对象）。
async function uploadContentType(file: File): Promise<string> {
  try {
    const detected = detectMediaMime(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
    if (detected?.startsWith("image/") && (!file.type || file.type.startsWith("image/"))) return detected;
  } catch {
    // 读不到文件头就按浏览器报的类型走，由服务端兜底校验
  }
  return file.type;
}

function toUploadResult(payload: AssetPayload): BlobUploadResult | null {
  const asset = payload.asset;
  if (!asset?.id || !asset.url || !asset.mimeType) return null;
  return {
    assetId: asset.id,
    url: asset.url,
    mimeType: asset.mimeType,
    width: asset.width ?? null,
    height: asset.height ?? null,
  };
}

/**
 * 上传接口的失败 → 错误码。服务端给了细分原因就用它；没给就按状态码认。
 * 服务端的 `code` 说的是另一件事时不照搬：「额度用完」在这里是上传空间，不是视频条数。
 */
export function uploadFailureCode(
  status: number,
  payload: { code?: string; reason?: string } | null,
): CustomerErrorTextCode {
  const reason = payload?.reason;
  if (reason && Object.hasOwn(CUSTOMER_ERROR_COPY["zh-CN"], reason)) return reason as CustomerErrorTextCode;
  if (payload?.code === "QUOTA_EXCEEDED") return "UPLOAD_QUOTA_EXCEEDED";
  if (payload?.code === "STORAGE_UNAVAILABLE") return "STORAGE_UNAVAILABLE";
  if (status === 401) return "AUTH_REQUIRED";
  if (status === 413) return "FILE_TOO_LARGE";
  if (status === 415) return "FILE_TYPE_NOT_SUPPORTED";
  if (status === 429) return "RATE_LIMITED";
  return "UPLOAD_FAILED";
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    if (signal?.aborted) throw abortError();
    throw new UploadFailure("UPLOAD_FAILED");
  }
  const payload = (await response.json().catch(() => null)) as
    | (AssetPayload & { ok?: boolean })
    | null;
  if (!response.ok || !payload || payload.ok !== true) {
    throw new UploadFailure(uploadFailureCode(response.status, payload), response.status);
  }
  return payload as T;
}
