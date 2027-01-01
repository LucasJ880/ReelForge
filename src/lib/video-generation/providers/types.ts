/**
 * 视频生成 Provider 抽象接口。
 *
 * 设计目标：
 * - 业务代码 (video-service / cron) 只 import 这里的 type + createVideoProviderByRouteSnapshot()，
 *   不直接 import 任何供应商客户端。
 * - 不同 provider 的"原始状态"全部归一到统一 6 态。
 * - VideoJob DB 记录至少携带：provider / providerJobId / providerRawStatus /
 *   normalizedStatus / errorMessage / createdAt / updatedAt / finishedAt
 *   （Prisma VideoJob 已经有大部分字段，本次新增 `provider` enum 已存在 + lastProviderStatus）。
 */

export type NormalizedVideoStatus =
  | "queued"
  | "processing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "unknown";

export interface VideoJobReferenceImage {
  url: string;
  /// "first_frame" | "last_frame" | 任意辅助
  role?: "first_frame" | "last_frame" | "content";
}

export interface CreateVideoJobOptions {
  /** Stable per-attempt request key persisted before the provider call (Shuyu: Idempotency-Key). */
  providerRequestKey?: string;
  prompt: string;
  /// 固定负面词；Provider 不支持独立字段时应确定性并入 prompt
  negativePrompt?: string;
  referenceImages?: VideoJobReferenceImage[];
  /// Provider-specific interpretation for reference images when supported.
  referenceMode?: "i2v" | "reference";
  durationSec?: number;
  /// "9:16" | "16:9" | "1:1" | "21:9"...
  aspectRatio?: string;
  /// "720p" | "1080p"
  resolution?: string;
  /// 线路快照里的模型；和适配器的模型对不上就拒绝提交
  model?: string;
  /// 合作方(买断制)线路的套餐 ID;必须在实时审计清单内,缺省用默认套餐。
  providerPlanId?: string | null;
  /// Seedance 2+ 是否生成原生音频；保留通用名让 caller 友好
  generateAudio?: boolean;
  /// 确定性变体 seed（只有 mock 用）
  seed?: number;

  /**
   * Mock 模式下渲染唯一 placeholder 视频的提示（briefId / segmentIndex 等）。
   * 真实 provider 永远忽略此字段。
   */
  mockHints?: {
    briefId: string;
    segmentIndex: number;
    segmentCount: number;
    durationSec: number;
    aspectRatio: string;
    purpose?: string;
    /// Mock 故障注入用于模拟“首次失败、用户重试后恢复”；真实 Provider 忽略。
    retryAttempt?: number;
  };
}

export interface CreateVideoJobResult {
  providerJobId: string;
  /// 实际提交所用的合作方套餐与单支积分成本。提交级降级可能与创建时的
  /// 预估套餐不同,调用方应以此回写计价快照,避免账实不符。
  providerPlanId?: string;
  providerUnitPoints?: number;
}

export interface VideoJobStatusResult {
  providerJobId: string;
  /// 6 态归一
  normalizedStatus: NormalizedVideoStatus;
  /// Provider 原始状态字符串（queued / running / succeeded / failed / expired / ...）
  rawProviderStatus: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  lastFrameUrl?: string;
  errorMessage?: string;
  progress?: number;
  /// 完整 Provider 响应（仅 admin/debug 区使用）
  rawProviderResponse?: unknown;
}

export interface VideoProvider {
  readonly id: "shuyu" | "mock";
  createVideoJob(options: CreateVideoJobOptions): Promise<CreateVideoJobResult>;
  getVideoJobStatus(providerJobId: string): Promise<VideoJobStatusResult>;
}
