"use client";

import { SelectField } from "@/components/video-generation/create-fields";
import { pickLocale, type Locale, type Localized } from "@/i18n/config";
import type { CreateOptions } from "@/lib/create/create-draft";
import { DIRECTOR_LINE_DURATIONS } from "@/lib/video-generation/director-line-policy";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio } from "@/types/video-generation";

const ASPECT_RATIOS: readonly AspectRatio[] = ["9:16", "16:9", "1:1"];

/** 台词语言各写各的名字：说这种语言的人一眼认得，和界面语言无关。 */
const SPOKEN_LANGUAGE_LABELS: Record<SpokenLanguage, string> = {
  "en-CA": "English (Canada)",
  "fr-CA": "Français (Québec)",
  "zh-CN": "中文",
};

interface ChoicesCopy {
  group: string;
  language: string;
  duration: string;
  seconds: string;
  aspect: string;
  ratios: Record<AspectRatio, string>;
  target: string;
  anyApp: string;
  douyin: string;
}

const COPY: Localized<ChoicesCopy> = {
  "zh-CN": {
    group: "视频规格",
    language: "台词语言",
    duration: "时长",
    seconds: "{n} 秒",
    aspect: "画幅",
    ratios: { "9:16": "9:16 竖屏", "16:9": "16:9 横屏", "1:1": "1:1 方形" },
    target: "发到哪里",
    anyApp: "TikTok、Reels 或 Shorts",
    douyin: "抖音 Douyin",
  },
  "en-US": {
    group: "Video settings",
    language: "Spoken language",
    duration: "Length",
    seconds: "{n} seconds",
    aspect: "Shape",
    ratios: { "9:16": "9:16 vertical", "16:9": "16:9 wide", "1:1": "1:1 square" },
    target: "Where you'll post it",
    anyApp: "TikTok, Reels or Shorts",
    douyin: "Douyin 抖音",
  },
};

/** 一行话说清这条片的规格：「15 秒 · 9:16 竖屏 · 中文」。 */
export function choicesSummary(options: CreateOptions, spokenLanguage: SpokenLanguage, locale: Locale): string {
  const copy = pickLocale(COPY, locale);
  return [
    copy.seconds.replace("{n}", String(options.durationSec)),
    copy.ratios[options.aspectRatio],
    SPOKEN_LANGUAGE_LABELS[spokenLanguage],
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
  const copy = pickLocale(COPY, locale);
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
  const copy = pickLocale(COPY, locale);
  return (
    <div role="group" aria-label={copy.group} data-testid="streamlined-video-specs" className="grid gap-3 min-[22.5rem]:grid-cols-2 md:grid-cols-4">
      <SelectField
        className={WIDE_ON_PHONES}
        label={copy.language}
        value={spokenLanguage}
        disabled={disabled}
        options={SPOKEN_LANGUAGES.map((language) => ({ value: language, label: SPOKEN_LANGUAGE_LABELS[language] }))}
        onChange={(value) => onChange({ spokenLanguage: value as SpokenLanguage })}
        data-testid="spoken-language"
      />
      <SelectField
        label={copy.duration}
        value={String(options.durationSec)}
        disabled={disabled}
        options={DIRECTOR_LINE_DURATIONS.map((seconds) => ({
          value: String(seconds),
          label: copy.seconds.replace("{n}", String(seconds)),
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
