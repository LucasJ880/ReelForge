"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { useTranslation } from "@/i18n/useTranslation";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";

/**
 * 成片页 · 取消（铁律 #7：每一轮任务都必须可取消）。同一个接口管三件事，只动正在进行的那一件：
 * 还在做的整条片、正在重拍的一段、正在重新合成的新一版。确认框里说清后果。
 */
export function CancelVideoButton({
  orderId,
  copy,
  tone = "danger",
}: {
  orderId: string;
  /** 留着现在这一版不是坏事：那一种用 default */
  tone?: "default" | "danger";
  copy: { action: string; title: string; hint: string; confirm: string; keep: string; done: string; failed: string };
}) {
  const { refreshPage } = usePageRefresh();
  const { locale } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/library/${encodeURIComponent(orderId)}/cancel`, { method: "POST" });
      /// 409 = 已经结束（期间成片或失败了）：刷新让页面显示真实状态，不当成错误。
      if (!response.ok && response.status !== 409) {
        setError(customerErrorText(await response.json().catch(() => null), locale, copy.failed));
        return;
      }
      setOpen(false);
      /// 页面换成新样子要一会儿：先说一声已经取消了
      if (response.ok) toast.success(copy.done);
      requestPulseRefresh();
      refreshPage();
    } catch (reason) {
      setError(customerExceptionText(reason, locale, copy.failed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" className="-ml-3 text-muted-foreground" onClick={() => setOpen(true)}>
        {copy.action}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={copy.title}
        description={
          <>
            {copy.hint}
            {error ? <span role="alert" className="mt-2 block text-danger">{error}</span> : null}
          </>
        }
        confirmLabel={copy.confirm}
        cancelLabel={copy.keep}
        onConfirm={() => void cancel()}
        tone={tone}
        busy={busy}
        testId="cancel-video-dialog"
      />
    </>
  );
}
