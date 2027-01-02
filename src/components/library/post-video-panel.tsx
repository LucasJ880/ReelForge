"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FilmPageCopy } from "@/i18n/film-page-copy";
import type { FilmPost } from "@/lib/library/post-text";

/**
 * 成片页 · 发布这条片：现成的文案和话题（片子的语言），一个按钮整段复制；下面写清各平台的 AI 标识在哪儿开。
 * 文案怎么拼见 post-text.ts：只用片里说的话和商家自己填的名字。
 */
export function PostVideoPanel({
  post,
  language,
  copy,
}: {
  post: FilmPost | null;
  language: string;
  copy: FilmPageCopy["post"];
}) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const text = post ? [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n") : "";

  async function copyText() {
    setResult(await navigator.clipboard.writeText(text).then(() => "copied" as const, () => "failed" as const));
  }

  return (
    <section aria-label={copy.title} data-testid="post-video" className="x-panel flex min-w-0 flex-col gap-4 p-4">
      <div>
        <h2 className="text-body font-semibold">{copy.title}</h2>
        {post ? <p className="mt-1 text-pretty text-meta text-muted-foreground">{copy.hint}</p> : null}
      </div>
      {post ? (
        <div className="flex flex-col items-start gap-3">
          <p lang={language} className="bg-sunken w-full select-text whitespace-pre-wrap break-words rounded-(--radius-md) px-3 py-2.5 text-body" data-testid="post-text">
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
        </div>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <p className="text-body font-medium">{copy.labelTitle}</p>
        <p className="text-pretty text-meta text-muted-foreground">{copy.labelHint}</p>
        <ul className="flex flex-col gap-2.5 text-meta">
          {copy.labels.map((label) => (
            <li key={label.platform}>
              <span className="font-medium text-foreground">{label.platform}</span>
              <span className="text-muted-foreground"> · {label.how} </span>
              <a href={label.source} target="_blank" rel="noopener noreferrer" aria-label={`${copy.source} · ${label.platform}`} className="whitespace-nowrap text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {copy.source}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
