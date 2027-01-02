"use client";

import { useState } from "react";
import { Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { QuotaNextSteps } from "@/components/quota/quota-next-steps";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";

/**
 * 照原脚本再试一次：没成的段重新提交；只差最后合成的，从那一步接着做。
 * 已退回的额度会先补扣，扣不到就给「额度用完」的真实下一步；别的原因按服务端给的 code / reason 说清楚，不笼统写「重试失败」。
 */
export function RetryVideoButton({
  briefId,
  contactEmail = null,
  variant = "default",
  title,
  onStarted,
}: {
  briefId: string;
  /** 列表里一排同样的按钮：读屏和语音控制靠它分清是哪一条 */
  title?: string;
  /** 开始了之后这一行会挪走：列表用它把光标放到还在的地方 */
  onStarted?: () => void;
  /** 对外联系邮箱（服务端取值传入）：额度用完时给「联系我们」入口（审计 A7）。 */
  contactEmail?: string | null;
  variant?: "default" | "outline";
}) {
  const { refreshPage, refreshing } = usePageRefresh();
  const { locale } = useTranslation();
  const copy = getFilmPageCopy(locale);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);

  async function retry() {
    setBusy(true);
    setProblem(null);
    setQuotaExhausted(false);
    try {
      const response = await fetch(`/api/briefs/${briefId}/render-retry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const body = (await response.json().catch(() => null)) as { code?: string; briefStatus?: string } | null;
      if (response.ok) {
        /// 请求收下了，视频模型却当场没收这一条：页面刷新后会写原因，这里不能说「已经重新开始」
        if (body?.briefStatus === "RENDER_FAILED") setProblem(copy.retry.failed);
        else {
          toast.success(copy.retry.started);
          onStarted?.();
        }
        requestPulseRefresh();
        refreshPage();
        return;
      }
      setProblem(customerErrorText(body, locale, copy.retry.failed));
      setQuotaExhausted(body?.code === "QUOTA_EXCEEDED");
      /// 这条的状态和页面上看到的不一样了：把最新的拉回来
      if (response.status === 409) refreshPage();
    } catch (error) {
      setProblem(customerExceptionText(error, locale, copy.retry.failed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant={variant} busy={busy || refreshing} onClick={() => void retry()} aria-label={title ? `${copy.problem.retry} · ${title}` : undefined} data-testid="film-retry">
        {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <RotateCcw aria-hidden />}
        {copy.problem.retry}
      </Button>
      {problem ? <p role="alert" className="text-pretty text-meta text-danger">{problem}</p> : null}
      {quotaExhausted ? <QuotaNextSteps locale={locale} contactEmail={contactEmail} /> : null}
    </div>
  );
}

/** 在做的片：不等下一分钟的自动核对，现在就去问一次视频模型。 */
export function CheckProgressButton({ briefId }: { briefId: string }) {
  const { refreshPage, refreshing } = usePageRefresh();
  const { locale } = useTranslation();
  const copy = getFilmPageCopy(locale).waiting;
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setChecked(false);
    setProblem(null);
    try {
      const response = await fetch(`/api/briefs/${briefId}/render-status`, { method: "POST" });
      if (!response.ok) return setProblem(copy.checkFailed);
      setChecked(true);
      refreshPage();
    } catch (error) {
      setProblem(customerExceptionText(error, locale, copy.checkFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="ghost" size="sm" busy={busy || refreshing} onClick={() => void check()}>
        {busy || refreshing ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <RefreshCw aria-hidden />}
        {copy.checkProgress}
      </Button>
      {/* 做好了这颗按钮就换成成片了；还看得见它，就是还在做。不说一句，看着像没点上 */}
      <p role="status" className="text-meta text-muted-foreground empty:hidden">
        {checked && !busy && !refreshing ? copy.stillMaking : null}
      </p>
      {problem ? <p role="alert" className="text-meta text-danger">{problem}</p> : null}
    </div>
  );
}
