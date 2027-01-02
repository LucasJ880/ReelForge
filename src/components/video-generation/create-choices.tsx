"use client";

import { useId } from "react";
import { NativeSelect } from "@/components/ui/native-select";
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
  /** 口播语言按界面语言叫名字：这是片子的设置，不是界面语言菜单 */
  languages: Record<SpokenLanguage, string>;
  languageHint: string;
  duration: string;
  seconds: string;
  aspect: string;
  ratios: Record<AspectRatio, string>;
}

const COPY: Record<Locale, ChoicesCopy> = {
  "en-US": {
    group: "Video settings",
    language: "Voice",
    languages: { "en-CA": "English", "fr-CA": "French", "zh-CN": "Mandarin" },
    languageHint: "Choose the language your customers speak. You can write the description in any language.",
    duration: "Length",
    seconds: "{n} s",
    aspect: "Shape",
    ratios: { "9:16": "Vertical", "16:9": "Wide", "1:1": "Square" },
  },
  "fr-CA": {
    group: "Réglages de la vidéo",
    language: "Voix",
    languages: { "en-CA": "Anglais", "fr-CA": "Français", "zh-CN": "Mandarin" },
    languageHint: "Choisissez la langue de votre clientèle. Vous pouvez écrire la description dans la langue que vous voulez.",
    duration: "Durée",
    seconds: "{n}\u00a0s",
    aspect: "Format",
    ratios: { "9:16": "Vertical", "16:9": "Horizontal", "1:1": "Carré" },
  },
  "zh-CN": {
    group: "视频规格",
    language: "口播",
    languages: { "en-CA": "英语", "fr-CA": "法语", "zh-CN": "普通话" },
    languageHint: "选你客人说的语言。描述用中文写就行，片子照样能说英语或法语。",
    duration: "时长",
    seconds: "{n} 秒",
    aspect: "画幅",
    ratios: { "9:16": "竖屏", "16:9": "横屏", "1:1": "方形" },
  },
};

/** 一行话说清这条片的规格：「英语 · 15 秒 · 竖屏」。 */
export function choicesSummary(options: Pick<CreateOptions, "durationSec" | "aspectRatio">, spokenLanguage: SpokenLanguage, locale: Locale): string {
  const copy = COPY[locale];
  return [copy.languages[spokenLanguage], interpolate(copy.seconds, { n: options.durationSec }), copy.ratios[options.aspectRatio]].join(" · ");
}

/** 开拍前要定的三件事，排成一行，都有现成的值：不动也能出片。 */
export function CreateChoices({
  options,
  spokenLanguage,
  locale,
  disabled,
  onChange,
}: {
  options: CreateOptions;
  /** 现在会用的那个：商家选的，没选过就是上一条用的、或者按描述猜的 */
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
}) {
  const copy = COPY[locale];
  const id = useId();
  const label = "mb-1.5 block text-meta font-medium text-muted-foreground";
  return (
    <div role="group" aria-label={copy.group} data-testid="create-choices" className="space-y-1.5">
      <div className="grid grid-cols-3 gap-2 sm:max-w-md sm:gap-3">
        <div className="min-w-0">
          <label htmlFor={`${id}-language`} className={label}>{copy.language}</label>
          <NativeSelect
            id={`${id}-language`}
            value={spokenLanguage}
            disabled={disabled}
            aria-describedby={`${id}-hint`}
            data-testid="spoken-language"
            onChange={(event) => onChange({ spokenLanguage: event.target.value as SpokenLanguage })}
          >
            {SPOKEN_LANGUAGES.map((language) => <option key={language} value={language}>{copy.languages[language]}</option>)}
          </NativeSelect>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-duration`} className={label}>{copy.duration}</label>
          <NativeSelect
            id={`${id}-duration`}
            value={String(options.durationSec)}
            disabled={disabled}
            data-testid="duration"
            onChange={(event) => onChange({ durationSec: event.target.value === "30" ? 30 : 15 })}
          >
            {DIRECTOR_LINE_DURATIONS.map((seconds) => <option key={seconds} value={seconds}>{interpolate(copy.seconds, { n: seconds })}</option>)}
          </NativeSelect>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-aspect`} className={label}>{copy.aspect}</label>
          <NativeSelect
            id={`${id}-aspect`}
            value={options.aspectRatio}
            disabled={disabled}
            data-testid="aspect-ratio"
            onChange={(event) => onChange({ aspectRatio: event.target.value as AspectRatio })}
          >
            {ASPECT_RATIOS.map((ratio) => <option key={ratio} value={ratio}>{copy.ratios[ratio]}</option>)}
          </NativeSelect>
        </div>
      </div>
      <p id={`${id}-hint`} className="text-pretty text-meta text-muted-foreground">{copy.languageHint}</p>
    </div>
  );
}
