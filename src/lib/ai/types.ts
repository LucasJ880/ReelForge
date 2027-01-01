/**
 * AI Provider 抽象接口（lib/ai）
 *
 * 设计原则：
 * - 业务代码 (services/) 只 import 这里的 type + getAiProvider()，
 *   绝不直接 import OpenAI SDK。
 */

export type AiTier =
  | "director"
  | "script"
  | "videoPrompt"
  | "creative"
  | "qa"
  | "fast"
  | "research"
  | "vision";

export interface AiChatJsonByTierOptions {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  tier: AiTier;
  /// 阶段名（用于日志，例如 "douyin_publish_copy"）
  stage?: string;
}

export interface AiChatJsonResult<T> {
  data: T;
  modelUsed: string;
}

export interface AiImageGenerationOptions {
  prompt: string;
  n?: number;
  /// 用于在对象存储上落盘的前缀（如 "logos/{orderId}/"）
  storagePrefix?: string;
  /// 强制 mock（测试 / demo）
  forceMock?: boolean;
}

export interface AiImageGenerationResult {
  urls: string[];
  modelUsed: string;
  fromMock: boolean;
}

export interface AiVisionAnalyzeOptions {
  imageUrls: string[];
  system: string;
  user: string;
  /** 图片解析精度（OpenAI `image_url.detail`）。默认 "low"；要看清商品细节用 "high"。 */
  detail?: "low" | "high" | "auto";
  /** 回答 token 上限，默认 1200（长结构化输出自己加）。 */
  maxTokens?: number;
  /**
   * 用哪一档模型看图：缺省 "vision"（最强、最慢）。"fast" 走 fast 档的回退链（同样支持图像输入），
   * 给「要看图但更在乎响应时间」的调用用。
   * "director" 走 director 档的回退链：看着商品图写客户最终看到的镜头脚本（导演写手）。
   */
  tier?: "vision" | "fast" | "director";
  /** 点名一个模型排在这一档回退链的最前：只给这一次调用换模型（导演写手的 OPENAI_DIRECTOR_WRITER_MODEL）。 */
  model?: string;
  /** 调用方等不下去时用它把请求停掉（导演写手有时间预算）。 */
  signal?: AbortSignal;
}

/** AI Provider 接口：文本、看图、出图三种能力。 */
export interface AiProvider {
  readonly id: "openai";

  /**
   * 是否对外宣称"已配置"。
   * - openai → 看 OPENAI_API_KEY
   * 未配置时调用 chat/image 必须抛清晰错误（不允许静默 fall back 到 mock，
   * 由 caller 的 mock guard 决定）。
   */
  isConfigured(): boolean;

  /**
   * 强制 mock 模式判定（LLM_FORCE_MOCK / DIRECTOR_FORCE_MOCK 等）。
   * Provider 实现需保持与历史行为一致：mock=true 时 chat 路径会主动 throw，
   * 让漏配 mock 的 service 立刻爆栈。
   */
  isForceMock(): boolean;

  /**
   * 按业务 tier 选模型，带 fallback chain。强烈推荐业务代码统一用这个。
   */
  chatJsonByTier<T = unknown>(
    options: AiChatJsonByTierOptions,
  ): Promise<AiChatJsonResult<T>>;

  /** 视觉分析（参考图理解）。 */
  analyzeImages(
    options: AiVisionAnalyzeOptions,
  ): Promise<AiChatJsonResult<Record<string, unknown>>>;

  /** 图像生成（Logo）。 */
  generateImages(
    options: AiImageGenerationOptions,
  ): Promise<AiImageGenerationResult>;
}
