/**
 * 「帮我写 / 帮我润色」：看商品图写一段视频描述（2026-10-28 晚，上线审核 §3，回应 CEO「没有自动生成提示词，商家嫌麻烦」）。
 *
 * 学 Runway Product Shot Video Builder 的「上传商品图，自动提炼一份简报」：商家不用写提示词，只要点一下，
 * AI 用商家的语言写两三句「拍什么」，商家可以直接改。写的是给人看的描述，不是镜头脚本——
 * 后者由导演写手（director-writer）照着这段描述去写。
 * 任何失败都返回 null，界面保留商家原来的字，不卡住。
 */
import { analyzeImages, isLLMAvailable, isLLMForcedMock } from "@/lib/ai";
import { guessSpokenLanguage, normalizeSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

export interface PromptDraftInput {
  imageUrls: readonly string[];
  /// 商家已经写的字：有就在它的基础上润色，不推翻商家的意思
  hint?: string | null;
  /// 商家还没写什么时用哪种语言写（已经写了几句的，跟着他写的语言）
  language: string;
  durationSec: number;
}

export interface PromptDraftDeps {
  llmAvailable?: () => boolean;
  vision?: typeof analyzeImages;
  timeoutMs?: number;
}

const DRAFT_TIMEOUT_MS = 30_000;
/// 上限中文按字、英法文按词：够写清「什么商品、在哪、谁、做什么、记住哪一点」，又不至于变成一篇作文
const DRAFT_LANGUAGES: Record<SpokenLanguage, { name: string; max: number; unit: string }> = {
  "en-CA": { name: "Canadian English (Canadian spelling, such as colour and centre)", max: 90, unit: "words" },
  "fr-CA": { name: "Québec French (the everyday French of Québec, not of France)", max: 105, unit: "words" },
  "zh-CN": { name: "Simplified Chinese", max: 220, unit: "Chinese characters" },
};
/// 少于这么多个词的外文看不出是哪种语言（常常只是一个品牌名）
const MIN_WORDS_TO_TELL_LANGUAGE = 4;

export const PROMPT_DRAFT_SYSTEM_PROMPT = `You help a small business owner describe a short vertical ad video for their product.
Look at the product photos and write the video idea the owner would tell a camera operator, in the requested language.
Rules:
- 2-3 plain sentences: what the product is, one concrete scene and moment where it shows its main benefit, who uses it, and how the video ends.
- Use only what the photos show or the owner already wrote. Never invent prices, discounts, awards, guarantees, statistics or features you cannot see.
- If a brand name or logo is printed on the product, mention it exactly as printed.
- If the owner already wrote something, keep their intent, facts and wording style; only make it concrete and complete.
- No camera jargon, no hashtags, no emoji, no bullet points.
Return JSON only: {"description":"..."}`;

function measure(text: string, language: SpokenLanguage): number {
  return language === "zh-CN" ? Array.from(text.replace(/\s+/gu, "")).length : text.split(/\s+/u).filter(Boolean).length;
}

/** 用哪种语言写：商家已经写了几句就跟着他的语言（法语商家用英文界面时，不把他写的法语改成英文）。 */
function draftLanguage(hint: string, requested: string): SpokenLanguage {
  const tells = /\p{Script=Han}/u.test(hint) || hint.split(" ").length >= MIN_WORDS_TO_TELL_LANGUAGE;
  return tells ? guessSpokenLanguage(hint, requested) : normalizeSpokenLanguage(requested) ?? "en-CA";
}

export async function writePromptDraft(
  input: PromptDraftInput,
  deps: PromptDraftDeps = {},
): Promise<string | null> {
  const imageUrls = [...new Set(input.imageUrls.filter((url) => url.startsWith("https://")))].slice(0, 4);
  const hint = input.hint?.replace(/\s+/gu, " ").trim().slice(0, 1200) ?? "";
  if (imageUrls.length === 0 && !hint) return null;
  const available = deps.llmAvailable ?? (() => isLLMAvailable() && !isLLMForcedMock());
  if (!available()) return null;
  const language = draftLanguage(hint, input.language);
  const { name, max, unit } = DRAFT_LANGUAGES[language];
  const vision = deps.vision ?? analyzeImages;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      vision(
        imageUrls,
        PROMPT_DRAFT_SYSTEM_PROMPT,
        [
          `Language: ${name}`,
          `Video length: ${input.durationSec} seconds, vertical.`,
          hint ? `What the owner already wrote: ${hint}` : "The owner has not written anything yet.",
          `Keep it under ${max} ${unit}.`,
        ].join("\n"),
        { detail: "low", maxTokens: 600 },
      ),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), deps.timeoutMs ?? DRAFT_TIMEOUT_MS);
      }),
    ]);
    if (!result) return null;
    const raw = result.data && typeof result.data === "object" ? (result.data as { description?: unknown }).description : null;
    const description = typeof raw === "string" ? raw.replace(/\s+/gu, " ").trim() : "";
    if (!description) return null;
    if (measure(description, language) > max * 1.2) return null;
    return description;
  } catch (error) {
    console.warn("[prompt-draft] draft failed; keeping the owner's text:", (error as Error).message);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
