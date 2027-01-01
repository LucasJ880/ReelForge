import { readSpokenLanguageNote } from "@/lib/create/spoken-language-note";
import { detectScriptLanguage } from "@/lib/video-generation/detect-script-language";
import { toOwnedCreationRequest, type OwnedUnifiedVideoGenerationRequest } from "@/types/video-generation";

/**
 * 机器开拍的派发请求体（纯函数）。
 *
 * 和创作台 `buildRequest()`（streamlined-video-studio.tsx）在「没选品牌包、收尾设置全是缺省」时拼出来的
 * 是同一个形状：字幕开（逐词、底部、导出 SRT）、不配乐、不带片尾落款和右上角 Logo、userType = platform。
 * 同一条任务每次拼出来逐字节相同——派发的幂等哈希靠它，重试只会回放、不会冲突。
 */

/** 机器任务没有界面语言：按描述本身判（含汉字 → zh-CN，拉丁字母 → en-US，都没有按中文）。 */
const MACHINE_FALLBACK_LOCALE = "zh-CN";

export interface MachineDispatchTaskInput {
  prompt: string;
  voiceoverScript: string | null;
  durationSec: number;
  aspectRatio: string;
  assetIds: readonly string[];
  styleTemplateId: string | null;
}

export class MachineDispatchRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MachineDispatchRequestError";
  }
}

export function buildMachineDispatchRequest(task: MachineDispatchTaskInput): OwnedUnifiedVideoGenerationRequest {
  if (task.durationSec !== 15 && task.durationSec !== 30) {
    throw new MachineDispatchRequestError("machine auto-start supports 15 or 30 seconds only");
  }
  if (task.aspectRatio !== "9:16" && task.aspectRatio !== "16:9" && task.aspectRatio !== "1:1") {
    throw new MachineDispatchRequestError("unsupported aspect ratio");
  }
  /// 指定了台词语言的任务：语言以它为准，那一行记号不进标题和成品库
  const { description, spokenLanguage } = readSpokenLanguageNote(task.prompt);
  const rawPrompt = description.trim();
  const locale = spokenLanguage ?? detectScriptLanguage(rawPrompt, MACHINE_FALLBACK_LOCALE);
  const script = task.voiceoverScript?.trim() ?? "";
  const scriptLanguage = spokenLanguage ?? detectScriptLanguage(script, locale);
  const assetIds = [...new Set(task.assetIds)];
  return toOwnedCreationRequest({
    userType: "platform",
    rawPrompt,
    attachments: assetIds.map((assetId, index) => ({
      /// 服务端会按 assetId 重新解析地址与类型（resolveOwnedCreationRequest）；这里只带身份和标注
      id: assetId,
      assetId,
      type: "IMAGE",
      url: "",
      mimeType: "image/*",
      fileName: `product-image-${index + 1}`,
      width: null,
      height: null,
      durationSeconds: null,
      inferredRole: "product_image",
      roleConfidence: 1,
      userAssignedRole: "product_image",
      suggestedUse: "已从视频任务载入。",
      warnings: [],
    })),
    selectedDuration: task.durationSec,
    selectedAspectRatio: task.aspectRatio,
    selectedBrandEndingMode: "none",
    cta: null,
    platform: null,
    brandKit: null,
    language: locale,
    styleTemplateId: task.styleTemplateId?.trim() || null,
    audio: {
      voiceover: {
        enabled: script.length > 0,
        voiceId: "warm-confident",
        language: scriptLanguage,
        script,
      },
      bgm: { trackId: "none", volume: 0 },
    },
    captions: {
      enabled: true,
      style: "word_by_word",
      language: scriptLanguage,
      position: "bottom",
      exportSrt: true,
    },
  });
}
