"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { Locale } from "@/i18n/config";
import type { CreateOptions } from "@/lib/create/create-draft";
import { HOOK_ANGLES, hookAngleOnPage } from "@/lib/create/hook-angles";
import { cn } from "@/lib/utils";
import { DIRECTOR_STYLE_GROUPS, DIRECTOR_STYLES, directorStyle, directorStyleText } from "@/lib/video-generation/director-line-policy";

const COPY: Record<Locale, { style: string; auto: string; autoHint: string; opening: string; openingHint: string }> = {
  "en-US": {
    style: "Video style",
    auto: "The AI director decides",
    autoHint: "It picks what suits your product and description.",
    opening: "How it opens",
    openingHint: "The first two seconds, when people decide whether to keep watching.",
  },
  "fr-CA": {
    style: "Style de vidéo",
    auto: "Le réalisateur IA décide",
    autoHint: "Il choisit ce qui convient à votre produit et à votre description.",
    opening: "Le début",
    openingHint: "Les deux premières secondes, quand on décide de regarder ou de passer.",
  },
  "zh-CN": {
    style: "风格",
    auto: "由 AI 导演定",
    autoHint: "它按你的商品和描述挑一种拍法。",
    opening: "怎么开头",
    openingHint: "头两秒决定别人划不划走。",
  },
};

/** 收起来时那一行写的：挑了什么风格、什么开头。 */
function chosen(options: Pick<CreateOptions, "styleTemplateId" | "openingAngle">, locale: Locale): string {
  const style = directorStyle(options.styleTemplateId);
  const opening = HOOK_ANGLES.find((angle) => angle.id === options.openingAngle);
  return [style ? directorStyleText(style, locale).name : COPY[locale].auto, opening?.[locale].label].filter(Boolean).join(" · ");
}

/**
 * 风格：平时是收着的一行，写着现在用的是哪种。打开是五组风格，每种一句话说拍出来什么样；下面是怎么开头。
 */
export function StyleRow({
  options,
  locale,
  disabled,
  onChange,
}: {
  options: Pick<CreateOptions, "styleTemplateId" | "openingAngle">;
  locale: Locale;
  disabled: boolean;
  onChange: (patch: Partial<Pick<CreateOptions, "styleTemplateId" | "openingAngle">>) => void;
}) {
  const copy = COPY[locale];
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <section className="border-y border-border" data-testid="create-style">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full items-center gap-3 rounded-(--radius-sm) text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="text-body font-medium text-foreground">{copy.style}</span>
          <span className="min-w-0 flex-1 truncate text-right text-body text-muted-foreground" data-testid="create-style-chosen">{chosen(options, locale)}</span>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-fast motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      <div id={`${id}-panel`} hidden={!open} className="space-y-6 pb-5 pt-1">
        <div className="space-y-4">
          <Choice
            name={`${id}-style`}
            value="auto"
            checked={options.styleTemplateId === null}
            disabled={disabled}
            title={copy.auto}
            hint={copy.autoHint}
            onPick={() => onChange({ styleTemplateId: null })}
          />
          {DIRECTOR_STYLE_GROUPS.map((group) => (
            <fieldset key={group.id} className="space-y-1">
              <legend className="text-meta font-medium text-muted-foreground">{group.name[locale]}</legend>
              <div className="grid gap-x-6 sm:grid-cols-2">
                {DIRECTOR_STYLES.filter((style) => style.group === group.id).map((style) => {
                  const text = directorStyleText(style, locale);
                  return (
                    <Choice
                      key={style.id}
                      name={`${id}-style`}
                      value={style.id}
                      checked={options.styleTemplateId === style.id}
                      disabled={disabled}
                      title={text.name}
                      hint={text.hint}
                      onPick={() => onChange({ styleTemplateId: style.id })}
                    />
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
        <fieldset className="space-y-1" data-testid="hook-angles">
          <legend className="text-body font-medium text-foreground">{copy.opening}</legend>
          <p className="text-pretty text-meta text-muted-foreground">{copy.openingHint}</p>
          <div className="grid gap-x-6 sm:grid-cols-2">
            <Choice
              name={`${id}-opening`}
              value="auto"
              checked={options.openingAngle === null}
              disabled={disabled}
              title={copy.auto}
              onPick={() => onChange({ openingAngle: null })}
            />
            {HOOK_ANGLES.map((angle) => (
              <Choice
                key={angle.id}
                name={`${id}-opening`}
                value={angle.id}
                checked={options.openingAngle === angle.id}
                disabled={disabled}
                title={angle[locale].label}
                hint={hookAngleOnPage(angle, locale)}
                onPick={() => onChange({ openingAngle: angle.id })}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </section>
  );
}

function Choice({
  name,
  value,
  checked,
  disabled,
  title,
  hint,
  onPick,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  title: string;
  hint?: ReactNode;
  onPick: () => void;
}) {
  const id = `${name}-${value}`;
  return (
    <label htmlFor={id} className={cn("flex min-h-11 items-start gap-3 py-2", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onPick}
        className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      <span className="min-w-0">
        <span className="block text-body text-foreground">{title}</span>
        {hint ? <span className="block text-pretty text-meta text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}
