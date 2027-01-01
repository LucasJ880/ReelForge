"use client";

import { useId } from "react";
import { Captions } from "lucide-react";
import { FIELD_CLASS, FieldNote, SelectField, SPEECH_FIT_TONE, ToggleField } from "@/components/video-generation/create-fields";
import type { Locale } from "@/i18n/config";
import { plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import type { CreateOptions } from "@/lib/create/create-draft";
import { cn } from "@/lib/utils";
import {
  SPOKEN_LANGUAGE_PROFILES,
  spokenLength,
  spokenLineFit,
  spokenUnitLimit,
  type SpokenLanguage,
} from "@/lib/video-generation/spoken-language";
import type { CaptionPosition, CaptionStyle } from "@/types/video-generation";

/**
 * 字幕样式只列渲染层真实做得到的观感。
 *
 * 没有逐词时间戳（Phase 1 的常态）：renderAssCaptions 只分两档——plain = 常规字重细描边，
 * 其余 = 粗体加厚描边；word_by_word / karaoke 的逐词高亮渲染不出来，所以只列两档
 * （1025 A6 7.5），别给客户许诺做不到的效果。已保存 / 默认的 word_by_word、karaoke
 * 照常提交，界面上归到它们真实的那一档「醒目描边」，用户不改就不动原值。
 *
 * 有逐词时间戳（P04-B，由 wordTimestampsAvailable 打开）：渲染层真的会逐词染金
 * （karaoke 用 \kf 填充、word_by_word 每词一条 Dialogue），三档全列、不再折叠。
 */
export interface CaptionStyleOption {
  value: CaptionStyle;
  name: Record<Locale, string>;
}

const CLEAN: CaptionStyleOption = { value: "plain", name: { "en-US": "Clean", "fr-CA": "Sobre", "zh-CN": "简洁字幕" } };

export const CAPTION_STYLE_OPTIONS: readonly CaptionStyleOption[] = [
  { value: "word_by_word", name: { "en-US": "Bold outline", "fr-CA": "Contour épais", "zh-CN": "醒目描边" } },
  CLEAN,
];

export const TIMED_CAPTION_STYLE_OPTIONS: readonly CaptionStyleOption[] = [
  { value: "karaoke", name: { "en-US": "Karaoke highlight", "fr-CA": "Surlignage karaoké", "zh-CN": "跟读高亮" } },
  { value: "word_by_word", name: { "en-US": "Word by word", "fr-CA": "Mot par mot", "zh-CN": "逐词强调" } },
  CLEAN,
];

export function captionStyleOptions(wordTimestampsAvailable: boolean): readonly CaptionStyleOption[] {
  return wordTimestampsAvailable ? TIMED_CAPTION_STYLE_OPTIONS : CAPTION_STYLE_OPTIONS;
}

export function captionStyleSelectValue(
  style: CaptionStyle,
  wordTimestampsAvailable = false,
): CaptionStyle {
  if (wordTimestampsAvailable) return style;
  return style === "plain" ? "plain" : "word_by_word";
}

interface ControlsCopy {
  script: string;
  scriptPlaceholder: string;
  /** 「42 个词」：字数和上限都用它 */
  length: Record<"word" | "character", PluralForms>;
  fits: Record<"ok" | "tight" | "too_long", string>;
  captions: string;
  show: string;
  hide: string;
  burn: string;
  burnHint: string;
  style: string;
  position: string;
  positions: Record<CaptionPosition, string>;
  srt: string;
}

const COPY: Record<Locale, ControlsCopy> = {
  "en-US": {
    script: "Your own voiceover script (optional)",
    scriptPlaceholder: "Leave it empty and the AI writes one line per shot from your description.",
    length: { word: { one: "{n} word", other: "{n} words" }, character: { one: "{n} character", other: "{n} characters" } },
    fits: {
      ok: "{length}. That fits in {sec} seconds.",
      tight: "{length}. A little long for {sec} seconds, so it will sound rushed.",
      too_long: "{length}. Too long for {sec} seconds. Keep it under {limit}.",
    },
    captions: "Caption settings",
    show: "Show",
    hide: "Hide",
    burn: "Show captions in the video",
    burnHint: "Each line appears while its shot is on screen.",
    style: "Style",
    position: "Position",
    positions: { bottom: "Bottom", center: "Centre", top: "Top" },
    srt: "Include a caption file to download (SRT)",
  },
  "fr-CA": {
    script: "Votre propre texte de narration (facultatif)",
    scriptPlaceholder: "Laissez vide et l'IA écrira une réplique par plan à partir de votre description.",
    length: { word: { one: "{n}\u00a0mot", other: "{n}\u00a0mots" }, character: { one: "{n}\u00a0caractère", other: "{n}\u00a0caractères" } },
    fits: {
      ok: "{length}. Bonne longueur pour {sec}\u00a0secondes.",
      tight: "{length}. Un peu long pour {sec}\u00a0secondes; la narration semblera précipitée.",
      too_long: "{length}. Trop long pour {sec}\u00a0secondes. Visez moins de {limit}.",
    },
    captions: "Réglages des sous-titres",
    show: "Afficher",
    hide: "Masquer",
    burn: "Afficher les sous-titres dans la vidéo",
    burnHint: "Chaque réplique apparaît pendant son plan.",
    style: "Style",
    position: "Position",
    positions: { bottom: "En bas", center: "Au centre", top: "En haut" },
    srt: "Ajouter un fichier de sous-titres à télécharger (SRT)",
  },
  "zh-CN": {
    script: "想让 AI 照着念的口播稿（可不填）",
    scriptPlaceholder: "不填的话，AI 会按你的描述给每个镜头写一句台词。",
    length: { word: { other: "{n} 词" }, character: { other: "{n} 字" } },
    fits: {
      ok: "{length}，{sec} 秒说得完。",
      tight: "{length}，{sec} 秒有点赶，语速会偏快。",
      too_long: "{length}，{sec} 秒说不完，请删到 {limit}以内。",
    },
    captions: "字幕设置",
    show: "展开",
    hide: "收起",
    burn: "把字幕烧进成片",
    burnHint: "每句台词跟着它所在的镜头出现。",
    style: "字幕样式",
    position: "字幕位置",
    positions: { bottom: "底部", center: "居中", top: "顶部" },
    srt: "同时提供可下载的 SRT 文件",
  },
};

/**
 * 创作页的声音与字幕设置（2026-11-17 起只有导演线路）：台词、配音、配乐都由 AI 导演写进镜头脚本、出片模型直接配，
 * 所以这里只留两样——一个可不填的输入框（商家想让 AI 照着念的稿子）和字幕设置。
 */
export function AudioCaptionControls({
  value,
  spokenLanguage,
  locale,
  disabled = false,
  scriptWritten = false,
  onChange,
  wordTimestampsAvailable = false,
}: {
  value: CreateOptions;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled?: boolean;
  /** 镜头脚本已经写定：口播稿那一栏不再摆出来（改了也不生效），改台词在镜头脚本里改 */
  scriptWritten?: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
  /**
   * P04-B · 这条成片能拿到逐词时间戳时为 true：字幕样式放出「跟读高亮 / 逐词强调」真分档。
   * 默认 false：只列两档。
   */
  wordTimestampsAvailable?: boolean;
}) {
  const copy = COPY[locale];
  return (
    <div data-testid="audio-caption-controls" className="space-y-4">
      {scriptWritten ? null : (
        <ScriptField value={value} spokenLanguage={spokenLanguage} locale={locale} disabled={disabled} onChange={onChange} />
      )}
      <details className="group border-t border-border pt-3 first:border-t-0 first:pt-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-(--radius-sm) text-body font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <Captions className="size-5 text-muted-foreground" aria-hidden />
            {copy.captions}
          </span>
          <span className="text-meta font-normal text-muted-foreground group-open:hidden">{copy.show}</span>
          <span className="hidden text-meta font-normal text-muted-foreground group-open:inline">{copy.hide}</span>
        </summary>
        <div className="max-w-xl space-y-3 pt-2">
          <ToggleField
            label={copy.burn}
            hint={copy.burnHint}
            checked={value.captionsEnabled}
            disabled={disabled}
            onChange={(captionsEnabled) => onChange({ captionsEnabled })}
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label={copy.style}
              value={captionStyleSelectValue(value.captionStyle, wordTimestampsAvailable)}
              disabled={disabled || !value.captionsEnabled}
              options={captionStyleOptions(wordTimestampsAvailable).map((option) => ({
                value: option.value,
                label: option.name[locale],
              }))}
              onChange={(captionStyle) => onChange({ captionStyle: captionStyle as CaptionStyle })}
            />
            <SelectField
              label={copy.position}
              value={value.captionPosition}
              disabled={disabled || !value.captionsEnabled}
              options={(["bottom", "center", "top"] as const).map((position) => ({
                value: position,
                label: copy.positions[position],
              }))}
              onChange={(captionPosition) => onChange({ captionPosition: captionPosition as CaptionPosition })}
            />
          </div>
          <ToggleField
            label={copy.srt}
            checked={value.exportSrt}
            disabled={disabled || !value.captionsEnabled}
            onChange={(exportSrt) => onChange({ exportSrt })}
          />
        </div>
      </details>
    </div>
  );
}

/** 商家自己的口播稿：边写边说这条片的时长里说不说得完，按选定的台词语言数（和镜头脚本同一把尺）。 */
function ScriptField({
  value,
  spokenLanguage,
  locale,
  disabled,
  onChange,
}: {
  value: CreateOptions;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
}) {
  const copy = COPY[locale];
  const id = useId();
  const hintId = `${id}-length`;
  const script = value.voiceoverScript;
  const fit = spokenLineFit(script, spokenLanguage, value.durationSec);
  const length = (units: number) => plural(locale, units, copy.length[SPOKEN_LANGUAGE_PROFILES[spokenLanguage].unit]);
  const hint = interpolate(copy.fits[fit], {
    length: length(spokenLength(script, spokenLanguage).units),
    sec: value.durationSec,
    limit: length(spokenUnitLimit(spokenLanguage, value.durationSec)),
  });
  return (
    <section className="space-y-1.5" data-testid="director-script-input">
      <label htmlFor={id} className="block text-meta font-medium text-muted-foreground">{copy.script}</label>
      <textarea
        id={id}
        value={script}
        maxLength={2000}
        rows={3}
        disabled={disabled}
        placeholder={copy.scriptPlaceholder}
        aria-describedby={script.trim() ? hintId : undefined}
        className={cn(FIELD_CLASS, "h-auto min-h-20 resize-y py-2 leading-relaxed")}
        onChange={(event) => onChange({ voiceoverScript: event.target.value })}
      />
      {script.trim() ? (
        <FieldNote id={hintId} live tone={SPEECH_FIT_TONE[fit]} className="tabular-nums" data-testid="voiceover-length-hint" data-fit={fit}>
          {hint}
        </FieldNote>
      ) : null}
    </section>
  );
}
