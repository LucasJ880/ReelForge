"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FilmPageCopy } from "@/i18n/film-page-copy";
import { sentenceGap } from "@/i18n/format";
import { useTranslation } from "@/i18n/useTranslation";

/**
 * 成片页 · 发布文案：现成的文案和话题（片子的语言），一个按钮整段复制。
 * 文案怎么拼见 post-text.ts：只用片里说的话和商家自己填的名字。
 */
export function PostVideoPanel({ text, language, title, copy }: { text: string; language: string; title: string; copy: FilmPageCopy["post"] }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);

  async function copyText() {
    setResult(await navigator.clipboard.writeText(text).then(() => "copied" as const, () => "failed" as const));
  }

  return (
    <section aria-labelledby="post-text-title" data-testid="post-video" className="flex min-w-0 flex-col gap-3">
      <h2 id="post-text-title" className="text-subhead font-semibold">{title}</h2>
      <p lang={language} className="x-panel select-text whitespace-pre-wrap break-words px-4 py-3 text-body" data-testid="post-text">
        {text}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" variant="outline" onClick={() => void copyText()}>
          {result === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copy.copy}
        </Button>
        <p role="status" className={result === "failed" ? "text-meta text-danger" : "text-meta text-muted-foreground"}>
          {result === "copied" ? copy.copied : result === "failed" ? copy.copyFailed : ""}
        </p>
      </div>
    </section>
  );
}

/** 发的时候打开平台自己的 AI 标签：一行提醒，各平台怎么开折在里面。 */
export function AiLabelNote({ copy, how }: { copy: FilmPageCopy["post"]; how: string }) {
  const gap = sentenceGap(useTranslation().locale);
  return (
    <details className="group/label min-w-0 text-body" data-testid="ai-label-note">
      <summary className="flex min-h-(--control-height) cursor-pointer list-none flex-wrap items-center gap-x-2 rounded-(--radius-sm) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span>{copy.labelTitle}</span>
        <span className="text-accent underline underline-offset-4">{how}</span>
      </summary>
      <div className="flex max-w-[64ch] flex-col gap-2.5 pb-2 text-meta text-muted-foreground">
        <p className="text-pretty">{copy.labelHint}</p>
        <ul className="flex flex-col gap-2.5">
          {copy.labels.map((label) => (
            <li key={label.platform} className="text-pretty">
              <span className="font-medium text-foreground">{label.platform}</span>
              {" · "}
              {label.how}{gap}
              <a
                href={label.source}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${copy.source} · ${label.platform}`}
                className="whitespace-nowrap text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copy.source}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
