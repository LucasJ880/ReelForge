import { NextRequest, NextResponse } from "next/server";
import { quotaErrorResponse } from "@/lib/api-quota";
import { customerApiError } from "@/lib/contracts/customer-api";
import {
  machineAssetUploadResponseSchema,
  machineAssetUrlRequestSchema,
} from "@/lib/contracts/machine-asset-api";
import { authenticateMachineVideoRequest } from "@/lib/machine-video-auth";
import {
  MachineAssetUploadError,
  machineAssetIdempotencyKeyError,
  uploadMachineAsset,
  type MachineAssetSource,
} from "@/lib/services/machine-asset-upload-service";
import { MAX_UPLOAD_BYTES } from "@/lib/upload/upload-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/// 链接方式要下载（总时长上限 20 秒）、读尺寸、写存储、登记，给足余量。
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

interface MachineAssetRouteDependencies {
  authenticate: typeof authenticateMachineVideoRequest;
  upload: typeof uploadMachineAsset;
}

const defaultDependencies: MachineAssetRouteDependencies = {
  authenticate: authenticateMachineVideoRequest,
  upload: uploadMachineAsset,
};

function invalid(message: string, status = 400) {
  return NextResponse.json(
    customerApiError({ code: "VALIDATION_FAILED", message, retryable: false, action: "fix_request" }),
    { status, headers: NO_STORE },
  );
}

/**
 * 机器上传素材：外部机器人凭 MACHINE_VIDEO_API_TOKEN 把一张图放进绑定账号的素材库。
 * 两种提交：JSON `{ sourceUrl }`（服务端按防 SSRF 规则下载）或 multipart 的 `file` 字段
 * （Vercel 函数请求体上限 4.5MB，更大的图走 sourceUrl）。只做「鉴权 → 幂等头 → 解析 → service → 序列化」。
 */
export function createMachineAssetPostHandler(
  overrides: Partial<MachineAssetRouteDependencies> = {},
) {
  const dependencies = { ...defaultDependencies, ...overrides };
  return async function postMachineAsset(req: NextRequest) {
    const auth = dependencies.authenticate(req);
    if (!auth.ok) return auth.response;

    const rawKey = req.headers.get("idempotency-key");
    const keyError = machineAssetIdempotencyKeyError(rawKey);
    if (keyError) {
      return NextResponse.json(keyError.body, { status: keyError.status, headers: NO_STORE });
    }
    const idempotencyKey = rawKey!.trim();

    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    let source: MachineAssetSource;
    if (contentType.startsWith("application/json")) {
      const parsed = machineAssetUrlRequestSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return invalid("请求体不合法：只接受 { \"sourceUrl\": \"https://…\" }。");
      source = { kind: "url", sourceUrl: parsed.data.sourceUrl };
    } else if (contentType.startsWith("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      if (!form) return invalid("无法读取上传内容，请重新提交。");
      const file = form.get("file");
      if (!(file instanceof File)) return invalid("缺少 file 字段。");
      if (file.size > MAX_UPLOAD_BYTES) {
        return invalid("图片超过 100MB 上限，请压缩后再传。", 413);
      }
      source = {
        kind: "file",
        bytes: new Uint8Array(await file.arrayBuffer()),
        declaredType: file.type,
      };
    } else {
      return invalid("只接受 application/json（sourceUrl）或 multipart/form-data（file）。", 415);
    }

    try {
      const result = await dependencies.upload({ userId: auth.userId, idempotencyKey, source });
      return NextResponse.json(machineAssetUploadResponseSchema.parse(result.response), {
        status: result.httpStatus,
        headers: NO_STORE,
      });
    } catch (error) {
      if (error instanceof MachineAssetUploadError) {
        return NextResponse.json(error.body, { status: error.status, headers: NO_STORE });
      }
      const quota = quotaErrorResponse(error);
      if (quota) {
        quota.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
        return quota;
      }
      console.error("[machine-asset:upload]", error instanceof Error ? error.name : "Error");
      return NextResponse.json(
        customerApiError({
          code: "INTERNAL_ERROR",
          message: "暂时无法上传素材。",
          retryable: true,
          action: "retry",
        }),
        { status: 500, headers: NO_STORE },
      );
    }
  };
}

export const POST = createMachineAssetPostHandler();
