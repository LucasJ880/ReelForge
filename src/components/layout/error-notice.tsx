"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { useContactEmail } from "@/components/providers/contact-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { ERROR_PAGE_COPY } from "@/i18n/error-page-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { contactAffiliateNote } from "@/lib/config/contact";

/**
 * 页面出错时的说明，和 404 面板同一个样子。
 * 按钮整页重新加载，不用 reset()：那只在原地重画一遍，服务端那次失败的结果还在，点了没有变化。
 * 不说「已经记录」：错误只写进访客自己的控制台，我们看不到，所以留下邮箱请他来信。
 */
export function ErrorNotice({ error, inWorkspace = false }: { error: Error & { digest?: string }; inWorkspace?: boolean }) {
  const contact = useContactEmail();
  const { locale } = useTranslation();
  const copy = ERROR_PAGE_COPY[locale];
  const affiliate = contactAffiliateNote(contact, locale);
  const [before, after] = copy.body.split("{contact}");

  useEffect(() => {
    console.error("[page error]", error);
  }, [error]);

  return (
    <section role="alert" data-route-state="error" className="x-panel w-full max-w-lg space-y-4 p-6 sm:p-8">
      <h1 className="x-display">{copy.title}</h1>
      <p className="max-w-[46ch] text-body text-pretty text-muted-foreground">
        {before}
        <a href={`mailto:${contact}`} className="break-words text-accent underline underline-offset-4">
          {contact}
        </a>
        {after}
      </p>
      {affiliate ? <p className="max-w-[46ch] text-pretty text-meta text-muted-foreground">{affiliate}</p> : null}
      {error.digest ? (
        <p className="text-meta tabular-nums text-muted-foreground">{copy.code.replace("{code}", error.digest)}</p>
      ) : null}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="button" onClick={() => window.location.reload()}>
          <RotateCcw aria-hidden />
          {copy.reload}
        </Button>
        {/* 整页打开，不用 Link：站内跳转离不开 global-error，网址变了，出错页还在 */}
        <a href={inWorkspace ? "/app/library" : "/"} className={buttonVariants({ variant: "outline" })}>
          {inWorkspace ? copy.library : copy.home}
        </a>
      </div>
    </section>
  );
}
