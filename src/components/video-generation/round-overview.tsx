"use client";

import { Check, ChevronDown } from "lucide-react";
import { choicesSummary } from "@/components/video-generation/create-choices";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { plural, type PluralForms } from "@/i18n/format";
import type { CreateOptions } from "@/lib/create/create-draft";
import { cn } from "@/lib/utils";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { UploadedAsset } from "@/types/video-generation";

interface OverviewCopy {
  rail: string;
  done: string;
  photos: PluralForms;
  photo: string;
  locked: string;
}

const COPY: Record<Locale, OverviewCopy> = {
  "zh-CN": {
    rail: "当前创作流程",
    done: "已完成",
    photos: { other: "{n} 张商品图" },
    photo: "商品图",
    locked: "脚本是照着这些写的。要改，先点下面的「放弃这份脚本」，照片和描述都留着。",
  },
  "en-US": {
    rail: "Current step",
    done: "done",
    photos: { one: "{n} photo", other: "{n} photos" },
    photo: "Product photo",
    locked: "Your script was written from this. To change it, choose “Discard this script” below. Your photos and description stay.",
  },
  "fr-CA": {
    rail: "Étape en cours",
    done: "terminé",
    photos: { one: "{n}\u00a0photo", other: "{n}\u00a0photos" },
    photo: "Photo du produit",
    locked: "Votre scénario a été écrit à partir de ces éléments. Pour changer quelque chose, choisissez «\u00a0Abandonner ce scénario\u00a0» plus bas. Vos photos et votre description seront conservées.",
  },
};

/** 五步流程走到哪了（和新手提示同一个来源）。手机上只写当前这一步，不占一屏。 */
export function WorkflowRail({ current, working, locale }: { current: number; working: boolean; locale: Locale }) {
  const copy = COPY[locale];
  const steps = getPlatformCopy(locale).create.flowSteps.map((step) => step.title);
  return (
    <ol aria-label={copy.rail} className="flex flex-wrap items-center gap-1 md:justify-center" data-testid="creation-workflow-rail">
      {steps.map((step, index) => {
        const state = index < current ? "done" : index === current ? "current" : "pending";
        return (
          <li
            key={step}
            aria-current={state === "current" ? "step" : undefined}
            /// 光只给正在发生的事：在写、在画、在提交时，当前一步才带扫描光
            data-beam={state === "current" && working ? "row" : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-(--radius-pill) px-2.5 py-1 text-meta",
              state === "current" ? "bg-active text-foreground" : "max-md:hidden",
              state === "done" && "text-muted-foreground",
              state === "pending" && "text-tertiary",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "font-mono text-data tabular-nums",
                state === "done" ? "text-success" : state === "current" ? "text-accent" : "text-tertiary",
              )}
            >
              {state === "done" ? <Check className="size-3" /> : index + 1}
              <span className="md:hidden"> / {steps.length}</span>
            </span>
            <span>{step}</span>
            {state === "done" ? <span className="sr-only">{copy.done}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function Thumb({ photo, label, className }: { photo: UploadedAsset; label: string; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo.url} alt={label} loading="lazy" className={cn("shrink-0 rounded-(--radius-sm) border border-border bg-sunken object-cover", className)} />
  );
}

/** 脚本写好之后，表单收成一行：照片、描述、规格。点开看全文；要改只能放弃这份脚本重写，所以这里不摆输入框。 */
export function RoundSummary({
  photos,
  prompt,
  options,
  spokenLanguage,
  locale,
}: {
  photos: readonly UploadedAsset[];
  prompt: string;
  options: CreateOptions;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
}) {
  const copy = COPY[locale];
  return (
    <details className="group rounded-(--radius-card) border border-border bg-surface" data-testid="round-summary">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-(--radius-card) p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {photos[0] ? <Thumb photo={photos[0]} label="" className="size-11" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-foreground">{prompt}</span>
          <span className="block text-pretty text-meta tabular-nums text-muted-foreground">
            {plural(locale, photos.length, copy.photos)} · {choicesSummary(options, spokenLanguage, locale)}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <ul className="flex flex-wrap gap-2">
          {photos.map((photo, index) => (
            <li key={photo.id}><Thumb photo={photo} label={`${copy.photo} ${index + 1}`} className="size-16" /></li>
          ))}
        </ul>
        <p className="whitespace-pre-wrap break-words text-body text-foreground">{prompt}</p>
        <p className="text-pretty text-meta text-tertiary">{copy.locked}</p>
      </div>
    </details>
  );
}
