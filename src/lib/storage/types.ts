/**
 * Storage Provider 抽象。
 *
 * 设计原则：
 * - 业务代码不直接 import @vercel/blob。
 * - 区分两种 bucket：uploads（用户素材）/ renders（生成视频成品）。
 *   两个 bucket 默认可以指向同一个，但建议分开（uploads 限制更紧，renders 走 CDN）。
 */

export type StorageBucketKind = "uploads" | "renders";

export interface StorageUploadOptions {
  /// 路径（不带 bucket，例如 "video-briefs/{id}/segment-0.mp4"）
  key: string;
  contentType?: string;
  /// Vercel Blob 只有公开直链：这一项写什么都是公开的
  access?: "public" | "private";
  /// 是否允许覆盖已存在对象；默认 false（写入冲突时 throw）
  overwrite?: boolean;
  /// 是否在文件名末尾加随机后缀（防止覆盖；默认 false）
  addRandomSuffix?: boolean;
}

export interface StorageObjectInfo {
  key: string;
  url: string;
}

export interface StorageProvider {
  readonly id: "vercel_blob";

  isConfigured(): boolean;

  /**
   * 上传 File 对象（Web 标准 File / Blob）。Vercel Blob 原生支持。
   */
  uploadFile(
    bucket: StorageBucketKind,
    file: File | Blob,
    options: StorageUploadOptions,
  ): Promise<StorageObjectInfo>;

  /**
   * 上传二进制 buffer。
   */
  uploadBuffer(
    bucket: StorageBucketKind,
    buffer: Buffer | Uint8Array,
    options: StorageUploadOptions,
  ): Promise<StorageObjectInfo>;

  /**
   * 删除对象。
   */
  deleteObject(bucket: StorageBucketKind, key: string): Promise<void>;
}
