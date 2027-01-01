import OpenAI from "openai";
import { isDryRun } from "@/lib/config/dry-run";
import { markCapability } from "@/lib/services/capability-status-service";
import { getStorageProvider } from "@/lib/storage";

/**
 * OpenAI 图像生成 Provider —— 内部代号「Image 2」。
 *
 * 用途：Logo。
 *
 * 模型：默认 gpt-image-2（OPENAI_IMAGE_MODEL 可覆盖）。
 *
 * Mock 模式触发条件（任一为真即不发起真实调用）：
 *   1) 缺少 OPENAI_API_KEY
 *   2) IMAGE_ENGINE_MOCK=true
 *
 * Mock 返回固定占位 URL（不消耗 OpenAI 额度），便于本地开发 / E2E 测试。
 */

export const DEFAULT_IMAGE_MODEL = "gpt-image-2";
const DEFAULT_SIZE = "1024x1024";
const DEFAULT_N = 3;

export interface GenerateImagesArgs {
  prompt: string;
  /// 候选张数；默认 3，最多 10
  n?: number;
  /// 用于在 Vercel Blob 上落盘的前缀（如 logos/{orderId}/）
  blobPrefix?: string;
  /// 强制 mock，便于测试调用
  forceMock?: boolean;
}

export interface GenerateImagesResult {
  urls: string[];
  modelUsed: string;
  fromMock: boolean;
}

export function isImageGenAvailable(): boolean {
  if (isDryRun()) return false;
  if (process.env.IMAGE_ENGINE_MOCK === "true") return false;
  return !!process.env.OPENAI_API_KEY;
}

export async function generateImages(
  args: GenerateImagesArgs,
): Promise<GenerateImagesResult> {
  const useMock = args.forceMock || !isImageGenAvailable();
  const n = clamp(args.n ?? DEFAULT_N, 1, 10);

  if (useMock) {
    return {
      urls: mockUrls(n),
      modelUsed: "mock",
      fromMock: true,
    };
  }

  const model = process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

  /// gpt-image-1/2 单次最多 10 张；同步调用即可。
  const response = await openai.images
    .generate({
      model,
      prompt: args.prompt,
      n,
      size: DEFAULT_SIZE,
    })
    .catch(async (err: unknown) => {
      /// C4 · 「Logo」能力（graphics）实时回写：额度 / 权限错误即暂停（超时与 5xx 不改状态）。
      await markCapability("graphics", { error: err }, { detail: { provider: "openai", model } });
      throw err;
    });
  await markCapability("graphics", "success", { detail: { provider: "openai", model } });

  /// gpt-image-1 默认返回 b64_json（不返回 url），需要我们把 base64 持久化成 Blob 拿到稳定 URL
  const items = (response.data ?? []).filter(Boolean);
  if (items.length === 0) {
    throw new Error("OpenAI 图像生成返回空结果");
  }
  const urls: string[] = [];
  for (const [i, item] of items.entries()) {
    if (item.url) {
      urls.push(item.url);
      continue;
    }
    if (!item.b64_json) {
      throw new Error("OpenAI 图像返回缺少 url / b64_json");
    }
    const buffer = Buffer.from(item.b64_json, "base64");
    const key = `${args.blobPrefix || "ai-images/"}${Date.now()}-${i}.png`;
    /// 强约束：storage provider 必须已配置；不再静默写 data URL。
    /// 历史问题：data:image/png;base64,... 写进 DB 会膨胀行 + 前端没办法分享。
    const storage = getStorageProvider();
    if (!storage.isConfigured()) {
      throw new Error(
        `Storage provider "${storage.id}" 未配置；无法持久化生成的 logo。` +
          ` 请配置 BLOB_READ_WRITE_TOKEN。`,
      );
    }
    /// AI 生成产物 → renders bucket（与用户上传素材的 uploads bucket 隔离）
    const obj = await storage.uploadBuffer("renders", buffer, {
      key,
      access: "public",
      contentType: "image/png",
    });
    urls.push(obj.url);
  }

  return {
    urls,
    modelUsed: model,
    fromMock: false,
  };
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

const MOCK_PALETTE = [
  "/template-previews/white-studio-standard.jpg",
  "/template-previews/lifestyle-use-demo.jpg",
  "/template-previews/dark-luxury-lighting.jpg",
  "/template-previews/macro-material-study.jpg",
];

function mockUrls(n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(MOCK_PALETTE[i % MOCK_PALETTE.length]);
  }
  return out;
}

/// 仅供测试导入
export const __test__ = {
  mockUrls,
};
