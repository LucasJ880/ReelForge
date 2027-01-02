"use client";

import { useId } from "react";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { useTranslation } from "@/i18n/useTranslation";

/** 超了几个字；没超是 0。和接口的数法一样（表情算两个），这里说没超，交上去就不会被拒。 */
export function overLimit(text: string, max: number): number {
  return Math.max(0, text.length - max);
}

/**
 * 写一句话的格子，有字数上限。不用 maxLength：它会把粘进来的长话不声不响地截掉。
 * 超了就在格子下面写明多了几个字，由外面的按钮拦住不发；打的字一个不丢。
 */
export function NoteField({
  label,
  value,
  onChange,
  max,
  rows = 3,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
} & Omit<React.ComponentProps<typeof Textarea>, "value" | "onChange" | "maxLength">) {
  const { locale } = useTranslation();
  const id = useId();
  const over = overLimit(value, max);
  return (
    <label className="flex flex-col gap-1.5 text-meta text-muted-foreground">
      <span>{label}</span>
      <Textarea
        {...props}
        value={value}
        rows={rows}
        aria-invalid={over > 0}
        aria-describedby={`${id}-count`}
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={`${id}-count`} role={over > 0 ? "alert" : undefined} className={over > 0 ? "text-pretty text-danger" : "self-end tabular-nums text-tertiary"}>
        {over > 0
          ? getLibraryCopy(locale).video.tooLong.replace("{n}", formatNumber(locale, over)).replace("{max}", formatNumber(locale, max))
          : `${formatNumber(locale, value.length)} / ${formatNumber(locale, max)}`}
      </span>
    </label>
  );
}
