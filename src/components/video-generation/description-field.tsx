"use client";

import { Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FIELD_CLASS, FieldNote } from "@/components/video-generation/create-fields";
import type { Locale } from "@/i18n/config";
import { formatNumber } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { DIRECTOR_DESCRIPTION_MAX } from "@/lib/video-generation/director-line-policy";

/** 大按钮差描述时把焦点带到这里 */
export const DESCRIPTION_ID = "create-description";
/// 快写满了才报字数：几句话就够的地方，一直摆着「0 / 4000」像是要人写一篇作文
const COUNT_FROM = DIRECTOR_DESCRIPTION_MAX * 0.8;

interface DescriptionCopy {
  label: string;
  placeholder: string;
  hint: string;
  missing: string;
  write: string;
  polish: string;
  writing: string;
}

const COPY: Record<Locale, DescriptionCopy> = {
  "zh-CN": {
    label: "描述你想拍的视频",
    placeholder: "例：婴儿纱布口水巾，三条一包。宝宝吃辅食总漏一身，戴上它，米糊落在口水巾上，衣服干干净净。",
    hint: "写几句就行：这是什么、谁在用、好在哪。也可以让 AI 看着商品图替你写。",
    missing: "再多写几个字：这是什么、谁在用。",
    write: "帮我写",
    polish: "帮我润色",
    writing: "正在写…",
  },
  "en-US": {
    label: "Describe your video",
    placeholder: "Example: Muslin baby bibs, three in a pack. Feeding time always ends up on the shirt; with the bib on, the puree lands on the bib and the shirt stays clean.",
    hint: "A few words are enough: what it is, who uses it, and why they like it. Or let the AI write it from your photos.",
    missing: "Tell us a bit more: a few words about your product and who uses it.",
    write: "Write it for me",
    polish: "Polish my words",
    writing: "Writing…",
  },
  "fr-CA": {
    label: "Décrivez votre vidéo",
    placeholder: "Exemple\u00a0: Bavoirs en mousseline pour bébé, paquet de trois. Au repas, tout finit sur le chandail; avec le bavoir, la purée tombe dessus et le chandail reste propre.",
    hint: "Quelques mots suffisent\u00a0: ce que c'est, qui s'en sert et pourquoi on l'aime. Ou laissez l'IA l'écrire à partir de vos photos.",
    missing: "Dites-en un peu plus\u00a0: quelques mots sur votre produit et sur les gens qui s'en servent.",
    write: "Rédiger pour moi",
    polish: "Améliorer mon texte",
    writing: "Rédaction…",
  },
};

/** 描述：写几句就能拍。不想写就让 AI 看着商品图起草（2026-10-28，CEO：「商家嫌写字麻烦」）。 */
export function DescriptionField({
  value,
  locale,
  locked,
  drafting,
  missing,
  onChange,
  onDraft,
}: {
  value: string;
  locale: Locale;
  locked: boolean;
  /** AI 正在写：输入框先锁住，免得它写好之后盖掉刚敲的字 */
  drafting: boolean;
  /** 按了大按钮，差的正是描述 */
  missing: boolean;
  onChange: (value: string) => void;
  onDraft: () => void;
}) {
  const copy = COPY[locale];
  const noteId = `${DESCRIPTION_ID}-note`;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label htmlFor={DESCRIPTION_ID} className="text-meta font-medium text-muted-foreground">{copy.label}</label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={locked || drafting}
          /// 写的那十几秒里焦点还留在它身上，写好了接着按 Tab，不会掉回页面最上面
          focusableWhenDisabled
          onClick={onDraft}
          data-testid="prompt-draft"
          className="-mr-3 data-disabled:pointer-events-auto data-disabled:cursor-not-allowed [&_svg]:text-iris"
        >
          {drafting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <PenLine aria-hidden />}
          {drafting ? copy.writing : value.trim() ? copy.polish : copy.write}
        </Button>
      </div>
      <textarea
        id={DESCRIPTION_ID}
        value={value}
        maxLength={DIRECTOR_DESCRIPTION_MAX}
        rows={4}
        disabled={locked || drafting}
        aria-invalid={missing}
        aria-describedby={missing || !value ? noteId : undefined}
        placeholder={copy.placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FIELD_CLASS, "field-sizing-content h-auto max-h-80 min-h-28 resize-none py-2 leading-relaxed")}
      />
      {value.length >= COUNT_FROM ? (
        <p className="font-mono text-data tabular-nums text-tertiary">
          {formatNumber(locale, value.length)} / {formatNumber(locale, DIRECTOR_DESCRIPTION_MAX)}
        </p>
      ) : null}
      {missing ? (
        <FieldNote id={noteId} tone="error">{copy.missing}</FieldNote>
      ) : value ? null : (
        <FieldNote id={noteId}>{copy.hint}</FieldNote>
      )}
    </div>
  );
}
