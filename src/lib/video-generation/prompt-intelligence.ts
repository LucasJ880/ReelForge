/**
 * Phase 5 — 方案里的分段记录（确定性模板，不调模型）。
 *
 * 输入：CreativeBrief + ConsistencyBible + UnifiedSegmentSlot[] + classifiedAssets
 * 输出：VideoSegment[]
 *
 * 每个 AI 段的提示词 = 片头定性句 + 一致性设定逐字注入（CHARACTER / LOCATION / PRODUCT / LIGHTING）
 * + 带时间戳的模板镜头表 + Audio 行 + Style 行；开着口播时末尾带已确认口播稿的那一段（Spoken dialogue）。
 * 唯一的调用方 buildPlan（generation-supervisor）拿到之后把 AI 段的提示词整段换成导演脚本拼出来的那一份：
 * 这里的文字不会发给出片供应商，留下的是分段记录的形状（派发、合成、成品库都在读）。
 *
 * 模板镜头表不带台词：商家关了口播时 Audio 行固定写「只有环境声、不要旁白」；开着口播时只念已确认的口播稿。
 *
 * 硬约束：
 *  - prompt 不写 logo URL / 品牌名 / slogan / URL / QR / 精确 CTA 文本
 *  - negativePrompt 固定为 DEFAULT_NEGATIVE_PROMPT
 */

import { effectiveAssetRole } from "@/types/video-generation";
import { presenterReferenceAssets } from "@/lib/video-generation/storyboard-person-refs";
import type {
  AspectRatio,
  ConsistencyBible,
  CreativeBrief,
  UploadedAsset,
  VideoSegment,
  VoiceoverSettings,
} from "@/types/video-generation";
import { heuristicBible } from "@/lib/video-generation/consistency-bible";
import { resolutionForAspectRatio, type UnifiedSegmentSlot } from "@/lib/video-generation/segment-planner-adapter";

/**
 * 1028 商品主体轮 P0：品牌跟着商品走。商品自己印着的 logo / 标签字样是商品的一部分，必须照参考图保留。
 * 旧写法把「no logo, no brand text, no readable text」一刀切写进负面（Shuyu 把负面拼成
 * 「Negative constraints: …」直接给模型读），模型会把保温杯上自己印的 logo 也抹掉或糊掉。
 * 现在只禁「额外添加」的字和 logo，拼错 / 乱码的字照禁。
 */
const PRODUCT_PRINT_GUARD =
  "no logo added and no brand text added (keep any logo or label printed on the product exactly as in the reference photos), no invented or misspelled lettering, no URLs, no QR codes";
const DEFAULT_NEGATIVE_PROMPT =
  `low quality, blurry, distorted hands, extra fingers, morphing face, inconsistent character, text artifacts, watermark, ${PRODUCT_PRINT_GUARD}, no subtitles, no captions, no on-screen text`;

export interface ShotLine {
  fromSec: number;
  toSec: number;
  visual: string;
  camera: string;
}

export interface BuildSegmentPromptsArgs {
  creativeBrief: CreativeBrief;
  segmentSlots: UnifiedSegmentSlot[];
  classifiedAssets: UploadedAsset[];
  aspectRatio: AspectRatio;
  /// 跨镜头一致性设定；缺省时现算一份（测试直接调时用）
  consistencyBible?: ConsistencyBible | null;
  /// 口播/台词语言（如 "zh-CN" / "en-US"），默认英文
  language?: string;
  /** User-approved final wording: the only spoken words the prompt ever asks for. */
  voiceover?: VoiceoverSettings | null;
}

export interface SegmentPromptResult {
  seedancePrompt: string;
  negativePrompt: string;
  cameraDirection: string;
  visualDirection: string;
}

/**
 * 主入口：生成所有 segment 的 prompt + 把每段映射成完整 VideoSegment[]。
 */
export async function buildVideoSegments(
  args: BuildSegmentPromptsArgs,
): Promise<VideoSegment[]> {
  const aiSlots = args.segmentSlots.filter((s) => s.source === "ai");

  const bible =
    args.consistencyBible ??
    heuristicBible({
      creativeBrief: args.creativeBrief,
      classifiedAssets: args.classifiedAssets,
      aiSegmentCount: Math.max(1, aiSlots.length),
      language: args.language ?? "en-US",
    });

  const aiPrompts = aiSlots.length === 0 ? [] : heuristicSegmentPrompts(args, aiSlots, bible);

  const segments: VideoSegment[] = [];

  for (let idx = 0; idx < args.segmentSlots.length; idx++) {
    const slot = args.segmentSlots[idx];
    const sharedSpec = {
      aspectRatio: args.aspectRatio,
      resolution: resolutionForAspectRatio(args.aspectRatio),
    };

    if (slot.source === "uploaded") {
      segments.push({
        id: `seg_${idx}`,
        order: idx,
        type: "uploaded_clip",
        role: roleFromSlot(slot.role),
        durationSeconds:
          slot.durationSec ||
          estimateUploadedDuration(args, slot.uploadedAssetId ?? null),
        purpose: `Uploaded clip used at position ${idx} in the final video`,
        prompt: null,
        negativePrompt: null,
        sourceAssetIds: slot.uploadedAssetId ? [slot.uploadedAssetId] : [],
        uploadedAssetId: slot.uploadedAssetId ?? null,
        cameraDirection: null,
        visualDirection: null,
        outputSpec: sharedSpec,
      });
      continue;
    }

    if (slot.source === "brand_end_card") {
      segments.push({
        id: `seg_${idx}`,
        order: idx,
        type: "brand_end_card",
        role: "cta",
        durationSeconds: slot.durationSec,
        purpose:
          "Branded end card composited by Aivora (logo + CTA + brand text overlay)",
        prompt: null,
        negativePrompt: null,
        sourceAssetIds: [],
        uploadedAssetId: null,
        cameraDirection: null,
        visualDirection: null,
        outputSpec: sharedSpec,
      });
      continue;
    }

    /// AI segment — pick matching prompt row by aiSlots index
    const aiOrderInSlots = aiSlots.findIndex(
      (s) => s.segmentIndex === slot.segmentIndex,
    );
    const promptRow = aiOrderInSlots >= 0 ? aiPrompts[aiOrderInSlots] : undefined;
    segments.push({
      id: `seg_${idx}`,
      order: idx,
      type: "ai_generated_clip",
      role: roleFromSlot(slot.role),
      durationSeconds: slot.durationSec,
      purpose: `Open with: ${args.creativeBrief.hook}`,
      prompt:
        promptRow?.seedancePrompt ??
        composeSeedancePrompt({
          bible,
          shots: heuristicShotList(slot, args),
          slot,
          args,
          segIdxInAi: Math.max(0, aiOrderInSlots),
        }),
      negativePrompt: promptRow?.negativePrompt ?? DEFAULT_NEGATIVE_PROMPT,
      sourceAssetIds: relevantReferenceAssetIds(args),
      uploadedAssetId: null,
      cameraDirection: promptRow?.cameraDirection ?? "handheld",
      visualDirection: promptRow?.visualDirection ?? "warm natural light, real setting",
      outputSpec: sharedSpec,
    });
  }

  return segments;
}

// ---------------------------------------------------------------------------
// 最终 prompt 组装（确定性代码，保证 bible 逐字一致）
// ---------------------------------------------------------------------------

/// Leave room for Shuyu's appended negative constraints under its 5,000-char cap；
/// plan-to-director 另有兜底夹紧。
const PROMPT_CHAR_BUDGET = 4200;

function nearestSpeechBoundary(
  graphemes: string[],
  ideal: number,
  min: number,
  max: number,
): number {
  const isBoundary = (index: number) =>
    /[。！？!?；;，,\s]/u.test(graphemes[index - 1] ?? "");
  for (let offset = 0; offset <= Math.max(ideal - min, max - ideal); offset++) {
    const after = ideal + offset;
    if (after >= min && after <= max && isBoundary(after)) return after;
    const before = ideal - offset;
    if (before >= min && before <= max && isBoundary(before)) return before;
  }
  return Math.min(max, Math.max(min, ideal));
}

/**
 * Split the approved wording into contiguous, non-repeating segment chunks,
 * weighted by each AI segment's duration (P04-C, 2026-10-26): a 5s CTA segment
 * gets about a third of the wording a 15s segment gets instead of an equal share,
 * so the model is not asked to cram 15s of speech into 5s of footage.
 * Cuts snap to speech boundaries; joining the chunks reproduces the trimmed
 * script exactly.
 *
 * 同一规则在 audio-post-production.splitScriptByDurations 里还有一份（字幕按段窗口
 * 回退时要和派发时各段拿到的台词一致；拼接器 / runner 不能 import 本模块）。
 * 两边由 tests/unified-audio-contract.test.ts 的一致性用例锁住。
 */
export function splitVoiceoverScript(
  script: string,
  slots: ReadonlyArray<{ durationSec: number }>,
): string[] {
  const segmentCount = slots.length;
  if (segmentCount <= 0) return [];
  const graphemes = Array.from(script.trim());
  if (graphemes.length === 0) return Array.from({ length: segmentCount }, () => "");
  const weights = slots.map((slot) =>
    Number.isFinite(slot.durationSec) && slot.durationSec > 0 ? slot.durationSec : 1,
  );
  const chunks: string[] = [];
  let cursor = 0;
  for (let index = 0; index < segmentCount; index++) {
    if (index === segmentCount - 1) {
      chunks.push(graphemes.slice(cursor).join(""));
      break;
    }
    const remainingSegments = segmentCount - index;
    const remainingWeight = weights
      .slice(index)
      .reduce((sum, weight) => sum + weight, 0);
    const ideal =
      cursor +
      Math.round((graphemes.length - cursor) * (weights[index] / remainingWeight));
    const minimum = Math.min(graphemes.length, cursor + 1);
    const maximum = Math.max(
      minimum,
      graphemes.length - (remainingSegments - 1),
    );
    const boundary = nearestSpeechBoundary(
      graphemes,
      ideal,
      minimum,
      maximum,
    );
    chunks.push(graphemes.slice(cursor, boundary).join(""));
    cursor = boundary;
  }
  while (chunks.length < segmentCount) chunks.push("");
  return chunks;
}

function voiceoverChunkForSegment(
  args: BuildSegmentPromptsArgs,
  segmentIndex: number,
): string {
  if (!args.voiceover?.enabled) return "";
  const aiSlots = args.segmentSlots.filter((slot) => slot.source === "ai");
  return splitVoiceoverScript(args.voiceover.script, aiSlots)[segmentIndex] ?? "";
}

function escapeDialogueForPrompt(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/\s+/gu, " ");
}

function fitPromptWithPriorityBlock(base: string, priorityBlock: string): string {
  if (!priorityBlock) {
    return base.length > PROMPT_CHAR_BUDGET
      ? base.slice(0, PROMPT_CHAR_BUDGET).replace(/\s+\S*$/u, "")
      : base;
  }
  const availableForBase = Math.max(
    0,
    PROMPT_CHAR_BUDGET - priorityBlock.length - 2,
  );
  const fittedBase =
    base.length > availableForBase
      ? base.slice(0, availableForBase).replace(/\s+\S*$/u, "")
      : base;
  return `${fittedBase.trimEnd()}\n\n${priorityBlock}`.trim();
}

function orientationLabel(aspect: AspectRatio): string {
  return aspect === "9:16"
    ? "9:16 vertical"
    : aspect === "16:9"
      ? "16:9 horizontal"
      : "1:1 square";
}

function composeSeedancePrompt(params: {
  bible: ConsistencyBible;
  shots: ShotLine[];
  slot: UnifiedSegmentSlot;
  args: BuildSegmentPromptsArgs;
  /// 该段在 AI 段序列中的序号（取 lightingArc 用）
  segIdxInAi: number;
}): string {
  const { bible, shots, slot, args, segIdxInAi } = params;
  const orientation = orientationLabel(args.aspectRatio);
  const hasProductRefs = args.classifiedAssets.some((a) => {
    const r = effectiveAssetRole(a);
    return r === "product_image" || r === "reference_image";
  });
  const lighting =
    bible.lightingArc[segIdxInAi] ?? bible.lightingArc[bible.lightingArc.length - 1] ?? "";

  const shotLines = shots
    .map((s) => {
      const camera = s.camera.trim() ? ` Camera: ${s.camera.trim()}.` : "";
      return `${s.fromSec}-${s.toSec}s: ${s.visual.trim().replace(/\.*$/, "")}.${camera}`;
    })
    .join("\n");

  const voiceoverChunk = voiceoverChunkForSegment(args, segIdxInAi);
  /// 镜头表不带台词：关着口播时固定写「不要旁白」，开着时只念已确认的口播稿。
  const audioLine = args.voiceover?.enabled
    ? voiceoverChunk
      ? "Audio: generate native speech for the approved voice-only dialogue below, with subtle real room ambience."
      : "Audio: subtle real room ambience only; do not improvise narration in this segment."
    : "Audio: real environment ambience only, no background music, no narration.";
  const voiceStyle = args.voiceover?.voiceId.replaceAll("-", " ") ?? "";
  const nativeDialogueBlock =
    args.voiceover?.enabled && voiceoverChunk
      ? [
          `Spoken dialogue (voice only, exact wording, ${args.voiceover.language}, ${voiceStyle}): "${escapeDialogueForPrompt(voiceoverChunk)}"`,
          /// 1028 P0：不再写「readable text」——那会让模型连商品自己印的字一起抹掉；这行只管台词别烧成字幕
          "Do not render subtitles, captions, on-screen text, or a music bed.",
        ].join("\n")
      : "";

  const productLine = hasProductRefs
    ? `PRODUCT (must exactly match the reference images): ${bible.productDescription}`
    : `PRODUCT: ${bible.productDescription}`;

  const openingLine = `${orientation} UGC-style short video shot on a phone, ${slot.durationSec}s continuous story told in ${shots.length} quick cuts.`;

  /// 有主播参考图（开关放行且素材标了 person）时，人物身份以照片为准（P02-C）。
  const hasPresenterRef = presenterReferenceAssets(args.classifiedAssets).length > 0;
  const characterLine = `CHARACTER (${hasPresenterRef ? "must match the presenter reference photo — same face, hair, skin tone and build; " : ""}keep 100% identical in every cut): ${bible.characterProfile}`;

  const prompt = [
    openingLine,
    "",
    characterLine,
    `LOCATION: ${bible.environmentProfile}`,
    productLine,
    `LIGHTING: ${lighting}`,
    "",
    shotLines,
    "",
    audioLine,
    `Style: ${bible.styleKeywords}`,
  ].join("\n");

  return fitPromptWithPriorityBlock(prompt, nativeDialogueBlock);
}

// ---------------------------------------------------------------------------
// 模板镜头表（唯一路径）
// ---------------------------------------------------------------------------

/** 每个 AI 段一份：模板镜头表拼成的提示词 + 固定负面提示词。不调模型。 */
export function heuristicSegmentPrompts(
  args: BuildSegmentPromptsArgs,
  aiSlots: UnifiedSegmentSlot[],
  bible: ConsistencyBible,
): SegmentPromptResult[] {
  return aiSlots.map((slot, i) => ({
    seedancePrompt: composeSeedancePrompt({
      bible,
      shots: heuristicShotList(slot, args),
      slot,
      args,
      segIdxInAi: i,
    }),
    negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    cameraDirection: i === 0 ? "handheld selfie" : "handheld over-the-shoulder",
    visualDirection: bible.lightingArc[i] ?? "warm natural light, real setting",
  }));
}

/** 按时长生成一个合理的多分镜列表（结构对齐同行：钩子→引入→展示→反差→收尾） */
function heuristicShotList(
  slot: UnifiedSegmentSlot,
  args: BuildSegmentPromptsArgs,
): ShotLine[] {
  const subject = subjectFromBrief(args.creativeBrief);
  const base: Array<Omit<ShotLine, "fromSec" | "toSec">> = [
    {
      visual: `tight close-up on the character's face showing frustration with ${args.creativeBrief.corePainPoint}, mid-reaction`,
      camera: "handheld selfie, slightly shaky",
    },
    {
      visual: "the character grabs the product and shows it to camera, quick natural move",
      camera: "whip cut to phone propped on furniture",
    },
    {
      visual: `the character uses the product exactly as intended, hands clearly visible interacting with it`,
      camera: "close-up pan following the hands",
    },
    {
      visual: `the visible before/after payoff of using ${subject}, character reacts with surprise and relief`,
      camera: "slow push-in on the result",
    },
    {
      visual: "the character settles back relaxed and satisfied, natural smile at camera, calm closing energy",
      camera: "static phone framing, centered",
    },
  ];
  return retile(base, slot.durationSec);
}

/** 把无时间戳的镜头列表按均匀权重铺满 duration */
function retile(
  shots: Array<Omit<ShotLine, "fromSec" | "toSec">>,
  durationSec: number,
): ShotLine[] {
  const out: ShotLine[] = [];
  let cursor = 0;
  for (let i = 0; i < shots.length; i++) {
    const remaining = shots.length - i;
    const span =
      i === shots.length - 1
        ? durationSec - cursor
        : Math.max(1, Math.round((durationSec - cursor) / remaining));
    out.push({ ...shots[i], fromSec: cursor, toSec: cursor + span });
    cursor += span;
  }
  return out.filter((s) => s.toSec > s.fromSec);
}

function subjectFromBrief(brief: CreativeBrief): string {
  if (brief.keySellingPoints.length > 0) {
    return brief.keySellingPoints[0];
  }
  return "the product";
}

function roleFromSlot(slotRole: UnifiedSegmentSlot["role"]): VideoSegment["role"] {
  return slotRole;
}

function relevantReferenceAssetIds(args: BuildSegmentPromptsArgs): string[] {
  return args.classifiedAssets
    .filter((a) => {
      const r = effectiveAssetRole(a);
      return r === "product_image" || r === "reference_image";
    })
    .map((a) => a.id);
}

function estimateUploadedDuration(
  args: BuildSegmentPromptsArgs,
  uploadedAssetId: string | null,
): number {
  if (!uploadedAssetId) return 5;
  const asset = args.classifiedAssets.find((a) => a.id === uploadedAssetId);
  return asset?.durationSeconds ?? 5;
}

export const __test__ = {
  DEFAULT_NEGATIVE_PROMPT,
};
