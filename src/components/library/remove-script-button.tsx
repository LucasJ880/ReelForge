"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { LibraryCopy } from "@/i18n/library-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { customerExceptionText } from "@/lib/api/customer-error-text";
import { cancelRound } from "@/lib/create/round-request";
import { SCRIPTS_HEADING_ID } from "@/lib/library/library-view";

/**
 * 成品库里不要一份还没开拍的脚本：问一句，再让服务端真停下那一轮（和创作页的取消是同一个接口），这一行跟着没了。
 * 没停成就在这一行底下说，不当作已经移除。
 * 这一行和打开确认框的 × 一起消失：焦点交给这一栏的标题；`last` = 这是最后一份，整栏都会没，交给页面标题。
 */
export function RemoveScriptButton({ id, name, last, copy }: { id: string; name: string; last: boolean; copy: LibraryCopy["scripts"]["remove"] }) {
  const { refreshPage, refreshing } = usePageRefresh();
  const { locale } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const removed = useRef(false);

  function landing(): HTMLElement | null {
    if (!removed.current) return null;
    return last ? document.querySelector<HTMLElement>("[data-page-header] h1") : document.getElementById(SCRIPTS_HEADING_ID);
  }

  async function remove() {
    setBusy(true);
    setProblem(null);
    try {
      await cancelRound(id);
      removed.current = true;
      refreshPage();
    } catch (error) {
      setProblem(customerExceptionText(error, locale, copy.failed));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={`${copy.action} · ${name}`}
        aria-busy={busy || refreshing}
        onClick={() => setAsking(true)}
        className="flex size-11 shrink-0 items-center justify-center rounded-(--radius-pill) text-muted-foreground transition-colors hover:bg-raised hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
        data-testid="remove-script"
      >
        <X className="size-4" aria-hidden />
      </button>
      {problem ? <p role="alert" className="basis-full pb-3 pl-[3.25rem] text-pretty text-meta text-danger">{problem}</p> : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={copy.title}
        description={copy.body}
        confirmLabel={copy.confirm}
        cancelLabel={copy.keep}
        onConfirm={() => void remove()}
        busy={busy}
        returnFocus={landing}
        testId="remove-script-dialog"
      />
    </>
  );
}
