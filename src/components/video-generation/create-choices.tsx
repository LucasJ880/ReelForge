"use client";

import { SelectField } from "@/components/video-generation/create-fields";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import type { CreateOptions } from "@/lib/create/create-draft";
import { DIRECTOR_LINE_DURATIONS } from "@/lib/video-generation/director-line-policy";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio } from "@/types/video-generation";

const ASPECT_RATIOS: readonly AspectRatio[] = ["9:16", "16:9", "1:1"];

interface ChoicesCopy {
  group: string;
  language: string;
  /** 台词语言按界面语言叫名字：这是片子的设置，不是界面语言菜单（那里才各写各的名字） */
  languages: Record<SpokenLanguage, string>;
  duration: string;
  seconds: string;
  aspect: string;
  ratios: Record<AspectRatio, string>;
  target: string;
  anyApp: string;
  douyin: string;
}

const COPY: Record<Locale, ChoicesCopy> = {
  "en-US": {
    group: "Video settings",
    language: "Spoken language",
    languages: { "en-CA": "English (Canada)", "fr-CA": "French (Québec)", "zh-CN": "Chinese (Mandarin)" },
    duration: "Length",
    seconds: "{n} seconds",
    aspect: "Shape",
    ratios: { "9:16": "9:16 vertical", "16:9": "16:9 wide", "1:1": "1:1 square" },
    target: "Where you'll post it",
    anyApp: "TikTok, Reels or Shorts",
    douyin: "Douyin (China)",
  },
  "fr-CA": {
    group: "Réglages de la vidéo",
    language: "Langue de la narration",
    languages: { "en-CA": "Anglais (Canada)", "fr-CA": "Français (Québec)", "zh-CN": "Chinois (mandarin)" },
    duration: "Durée",
    seconds: "{n}\u00a0secondes",
    aspect: "Format",
    ratios: { "9:16": "9:16 vertical", "16:9": "16:9 horizontal", "1:1": "1:1 carré" },
    target: "Pour publier sur",
    anyApp: "TikTok, Reels ou Shorts",
    douyin: "Douyin (Chine)",
  },
  "zh-CN": {
    group: "视频规格",
    language: "台词语言",
    languages: { "en-CA": "英语（加拿大）", "fr-CA": "法语（魁北克）", "zh-CN": "普通话" },
    duration: "时长",
    seconds: "{n} 秒",
    aspect: "画幅",
    ratios: { "9:16": "9:16 竖屏", "16:9": "16:9 横屏", "1:1": "1:1 方形" },
    target: "发到哪里",
    anyApp: "TikTok、Reels 或 Shorts",
    douyin: "抖音 Douyin",
  },
};

/** 一行话说清这条片的规格：「15 秒 · 9:16 竖屏 · 普通话」。 */
export function choicesSummary(options: CreateOptions, spokenLanguage: SpokenLanguage, locale: Locale): string {
  const copy = COPY[locale];
  return [
    interpolate(copy.seconds, { n: options.durationSec }),
    copy.ratios[options.aspectRatio],
    copy.languages[spokenLanguage],
  ].join(" · ");
}

/// 手机上两栏，台词语言和发到哪里字多，各占一整行；360px 以下一行一个，免得「15 seconds」被切掉半截
const WIDE_ON_PHONES = "min-[22.5rem]:col-span-2 md:col-span-1";

/** 发到哪里：只有竖屏才分平台。抖音的按钮压在画面下方更高的位置，字幕要让开，片子还要带「AI生成」。 */
export function PostTargetField({
  options,
  locale,
  disabled,
  onChange,
}: {
  options: CreateOptions;
  locale: Locale;
  disabled: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
}) {
  if (options.aspectRatio !== "9:16") return null;
  const copy = COPY[locale];
  return (
    <SelectField
      className={WIDE_ON_PHONES}
      label={copy.target}
      value={options.platform ?? "any"}
      disabled={disabled}
      options={[
        { value: "any", label: copy.anyApp },
        { value: "douyin", label: copy.douyin },
      ]}
      onChange={(value) => onChange({ platform: value === "douyin" ? "douyin" : null })}
      data-testid="post-target"
    />
  );
}

/** 开拍前要定的四件事，都有现成的值：不动也能出片。 */
export function CreateChoices({
  options,
  spokenLanguage,
  locale,
  disabled,
  onChange,
}: {
  options: CreateOptions;
  /** 现在会用的那个：商家选的，没选过就是按描述猜的 */
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
}) {
  const copy = COPY[locale];
  return (
    <div role="group" aria-label={copy.group} data-testid="streamlined-video-specs" className="grid gap-3 min-[22.5rem]:grid-cols-2 md:grid-cols-4">
      <SelectField
        className={WIDE_ON_PHONES}
        label={copy.language}
        value={spokenLanguage}
        disabled={disabled}
        options={SPOKEN_LANGUAGES.map((language) => ({ value: language, label: copy.languages[language] }))}
        onChange={(value) => onChange({ spokenLanguage: value as SpokenLanguage })}
        data-testid="spoken-language"
      />
      <SelectField
        label={copy.duration}
        value={String(options.durationSec)}
        disabled={disabled}
        options={DIRECTOR_LINE_DURATIONS.map((seconds) => ({
          value: String(seconds),
          label: interpolate(copy.seconds, { n: seconds }),
        }))}
        onChange={(value) => onChange({ durationSec: value === "30" ? 30 : 15 })}
      />
      <SelectField
        label={copy.aspect}
        value={options.aspectRatio}
        disabled={disabled}
        options={ASPECT_RATIOS.map((ratio) => ({ value: ratio, label: copy.ratios[ratio] }))}
        onChange={(value) => onChange({ aspectRatio: value as AspectRatio })}
      />
      <PostTargetField options={options} locale={locale} disabled={disabled} onChange={onChange} />
    </div>
  );
}
