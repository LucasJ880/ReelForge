"use client";

import { uploadBlobWithProgress } from "@/lib/upload/blob-xhr";
import type { AssetRole, UploadedAsset } from "@/types/video-generation";

/**
 * 共享上传管线（创作页、品牌页、欢迎页共用）：
 * 直传对象存储并登记（uploadBlobWithProgress）→ 读媒体元数据 → 资产分类，产出 UploadedAsset。
 * 第一张失败就抛出：要「坏一张不影响其它」的页面一张一张地调（创作页就是这样）。
 */
export async function uploadFilesToAssets(
  files: File[],
  opts?: {
    forceRole?: AssetRole;
    skipAiClassification?: boolean;
    signal?: AbortSignal;
    /// 当前这个文件传了百分之几（0–100）
    onProgress?: (percent: number) => void;
  },
): Promise<UploadedAsset[]> {
  const out: UploadedAsset[] = [];
  for (const file of files) {
    const stored = await uploadBlobWithProgress({
      file,
      prefix: "unified-input",
      signal: opts?.signal,
      onProgress: opts?.onProgress,
    });
    const asset = {
      id: stored.assetId,
      url: stored.url,
      mimeType: stored.mimeType,
      width: stored.width,
      height: stored.height,
    };

    const { width, height, durationSeconds } = await readMediaMetadata(file);

    let inferredRole: AssetRole = "unknown";
    let roleConfidence = 0.3;
    let suggestedUse: string | null = null;
    let warnings: string[] = [];
    if (!opts?.skipAiClassification) try {
      const classifyRes = await fetch("/api/video-generation/classify-asset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: asset.url,
          mimeType: file.type,
          fileName: file.name,
          width,
          height,
          durationSeconds,
          fileSizeBytes: file.size,
        }),
      });
      if (classifyRes.ok) {
        const j = (await classifyRes.json()) as {
          classification: {
            inferredRole: AssetRole;
            roleConfidence: number;
            suggestedUse: string;
            warnings: string[];
          };
        };
        inferredRole = j.classification.inferredRole;
        roleConfidence = j.classification.roleConfidence;
        suggestedUse = j.classification.suggestedUse;
        warnings = j.classification.warnings;
      }
    } catch {
      /* 分类失败不阻塞上传 */
    }

    const type: UploadedAsset["type"] = file.type.startsWith("video/")
      ? "VIDEO"
      : file.type.startsWith("audio/")
        ? "AUDIO"
        : "IMAGE";

    out.push({
      id: asset.id,
      assetId: asset.id,
      type,
      inferredRole,
      roleConfidence,
      url: asset.url,
      mimeType: asset.mimeType,
      fileName: file.name,
      width: asset.width ?? width ?? null,
      height: asset.height ?? height ?? null,
      durationSeconds: durationSeconds ?? null,
      suggestedUse,
      warnings,
      userAssignedRole: opts?.forceRole ?? null,
    });
  }
  return out;
}

async function readMediaMetadata(
  file: File,
): Promise<{ width: number | null; height: number | null; durationSeconds: number | null }> {
  return new Promise((resolve) => {
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      const img = new window.Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({
          width: img.naturalWidth,
          height: img.naturalHeight,
          durationSeconds: null,
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ width: null, height: null, durationSeconds: null });
      };
      img.src = url;
      return;
    }
    if (file.type.startsWith("video/")) {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => {
        URL.revokeObjectURL(url);
        resolve({
          width: v.videoWidth || null,
          height: v.videoHeight || null,
          durationSeconds: Number.isFinite(v.duration) ? v.duration : null,
        });
      };
      v.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ width: null, height: null, durationSeconds: null });
      };
      v.src = url;
      return;
    }
    resolve({ width: null, height: null, durationSeconds: null });
  });
}
