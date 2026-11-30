import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * 机器上传素材契约（POST /api/machine/assets）。
 *
 * 外部机器人凭机器令牌把商品图放进绑定账号的素材库，拿回的 assetId 用作
 * POST /api/machine/video-tasks 的 assetIds。只收图片（png / jpg / webp）。
 * 两种提交方式：JSON `{ sourceUrl }`（服务端去下载），或 multipart 的 `file` 字段。
 */

export const MACHINE_ASSET_IDEMPOTENCY_KEY_MAX = 200;
export const MACHINE_ASSET_SOURCE_URL_MAX = 2048;
export const MACHINE_ASSET_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const machineAssetUrlRequestSchema = z
  .object({
    sourceUrl: z.string().trim().min(1).max(MACHINE_ASSET_SOURCE_URL_MAX),
  })
  .strict();

export type MachineAssetUrlRequest = z.infer<typeof machineAssetUrlRequestSchema>;

export const machineAssetUploadResponseSchema = z
  .object({
    ok: z.literal(true),
    assetId: z.string().min(1),
    mimeType: z.enum(MACHINE_ASSET_IMAGE_TYPES),
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
    bytes: z.number().int().positive(),
    replayed: z.boolean(),
  })
  .strict();

export type MachineAssetUploadResponse = z.infer<typeof machineAssetUploadResponseSchema>;

/**
 * 幂等哈希：链接按规范化后的写法算，文件按字节算；前缀区分两种来源，
 * 同一个键先传链接、再传文件必然算冲突。
 */
export function hashMachineAssetSource(
  source: { kind: "url"; normalizedUrl: string } | { kind: "file"; bytes: Uint8Array },
): string {
  const hash = createHash("sha256");
  if (source.kind === "url") hash.update("url:").update(source.normalizedUrl);
  else hash.update("file:").update(source.bytes);
  return hash.digest("hex");
}
