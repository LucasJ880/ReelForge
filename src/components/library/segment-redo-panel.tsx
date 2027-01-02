"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoteField, overLimit } from "@/components/library/note-field";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { QuotaNextSteps } from "@/components/quota/quota-next-steps";
import { filmContactHref, getFilmPageCopy } from "@/i18n/film-page-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import type { UnifiedLibrarySegment } from "@/lib/contracts/unified-library";

/**
 * 成品库详情 · P05-C 重做成片里的某一段。
 *
 * 提交到 render-retry 的 { redoSegment } 分支：扣 1 段；旧成片在新段拼进去之前一直 READY；
 * 提交失败 / 生成失败 / 取消都退回这 1 段。失败时给三条路：再试这次重做（失败的候选行，
 * 已退回的会重新扣）、换个说明重做、联系客服——不只给「重试」。
 * 说明的长度上限由服务端页面以 prop 传入（本文件不得引服务端模块的值）。
 */
export function SegmentRedoPanel({
  videoId,
  briefId,
  segments,
  redoInFlight,
  left,
  exhausted,
  noteMax,
  contactEmail,
  copy,
}: {
  videoId: string;
  briefId: string;
  segments: UnifiedLibrarySegment[];
  redoInFlight: boolean;
  /** 这个月还能做几条那句话；还宽裕就是 null */
  left: string | null;
  /** 一条都做不了了：不摆「重拍」的按钮，只留那句话和怎么才能再多做 */
  exhausted: boolean;
  noteMax: number;
  contactEmail: string;
  copy: {
    hint: string;
    segmentLabel: string;
    seconds: string;
    pick: string;
    noteLabel: string;
    notePlaceholder: string;
    submit: string;
    submitting: string;
    started: string;
    back: string;
    running: string;
    adopting: string;
    failed: string;
    cancelled: string;
    retry: string;
    retrying: string;
    rewrite: string;
    contact: string;
    inFlightHint: string;
    submitFailed: string;
  };
}) {
  const { refreshPage, refreshing } = usePageRefresh();
  const { locale } = useTranslation();
  const happened = getFilmPageCopy(locale).problem.remakeHappened;
  const [selected, setSelected] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"submit" | "retry" | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "fault"; text: string } | null>(null);
  /// 交出去之后那张小表单就收起来了，焦点跟着掉：捡到写着结果的那一行
  const result = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (feedback && document.activeElement === document.body) result.current?.focus();
  }, [feedback]);

  if (segments.length === 0) return null;

  async function post(body: unknown, kind: "submit" | "retry") {
    if (busy) return;
    setBusy(kind);
    setFeedback(null);
    try {
      const response = await fetch(`/api/briefs/${briefId}/render-retry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as { redo?: { status?: string } } | null;
      if (!response.ok) {
        setFeedback({ tone: "fault", text: customerErrorText(payload, locale, copy.submitFailed) });
        /// 这一段的状态和页面上看到的不一样了（别处已经换过新版本）：把最新的拉回来，过时的按钮跟着走
        if (response.status === 409) refreshPage();
        return;
      }
      /// 视频模型当场没收：刷新之后这一段自己会写没成的原因，这里就不说「已经开始」
      if (payload?.redo?.status !== "FAILED") setFeedback({ tone: "ok", text: copy.started });
      setSelected(null);
      setNote("");
      requestPulseRefresh();
      refreshPage();
    } catch (error) {
      setFeedback({ tone: "fault", text: customerExceptionText(error, locale, copy.submitFailed) });
    } finally {
      setBusy(null);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected == null || overLimit(note, noteMax) > 0) return;
    const trimmed = note.trim();
    void post(
      { redoSegment: { segmentIndex: selected, ...(trimmed ? { promptOverride: trimmed } : {}) } },
      "submit",
    );
  }

  const disabled = busy !== null || refreshing;

  return (
    <div data-testid="segment-redo-panel" className="flex min-w-0 max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-pretty text-body text-muted-foreground">{copy.hint}</p>
        {left ? <p className="text-pretty text-body text-foreground" data-testid="redo-left">{left}</p> : null}
        {redoInFlight ? <p className="text-pretty text-body text-muted-foreground">{copy.inFlightHint}</p> : null}
        {exhausted ? <QuotaNextSteps locale={locale} contactEmail={contactEmail} /> : null}
      </div>

      <ul className="flex flex-col gap-2">
        {segments.map((segment) => (
          <li key={segment.segmentIndex} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-body text-foreground">
                {copy.segmentLabel.replace("{n}", String(segment.segmentIndex + 1))}
                {segment.durationSec ? (
                  <span className="ml-2 text-meta tabular-nums text-muted-foreground">
                    {copy.seconds.replace("{n}", String(segment.durationSec))}
                  </span>
                ) : null}
              </span>
              {segment.redo === "running" || segment.redo === "adopting" ? (
                <span className="flex items-center gap-1.5 text-meta text-muted-foreground" role="status">
                  <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                  {segment.redo === "running" ? copy.running : copy.adopting}
                </span>
              ) : segment.canRedo && !exhausted && selected !== segment.segmentIndex ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  busy={disabled}
                  onClick={() => {
                    setSelected(segment.segmentIndex);
                    setFeedback(null);
                  }}
                >
                  {segment.redo === "failed" ? copy.rewrite : copy.pick}
                </Button>
              ) : null}
            </div>

            {segment.redo === "failed" ? (
              <div className="flex flex-col gap-2">
                {segment.redoCause ? <p className="text-pretty text-meta text-danger">{happened[segment.redoCause]}</p> : null}
                <p className="text-pretty text-meta text-muted-foreground">{copy.failed}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {segment.redoJobId && !redoInFlight && !exhausted ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      busy={disabled}
                      onClick={() => void post({ jobId: segment.redoJobId }, "retry")}
                    >
                      {busy === "retry" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                      {busy === "retry" ? copy.retrying : copy.retry}
                    </Button>
                  ) : null}
                  <Button render={<a href={filmContactHref(locale, contactEmail, videoId)} />} variant="ghost" size="sm">
                    {copy.contact}
                  </Button>
                </div>
              </div>
            ) : segment.redo === "cancelled" ? (
              <p className="text-meta text-muted-foreground">{copy.cancelled}</p>
            ) : null}

            {selected === segment.segmentIndex ? (
              <form onSubmit={submit} className="flex flex-col gap-2">
                <NoteField autoFocus label={copy.noteLabel} value={note} onChange={setNote} max={noteMax} disabled={disabled} placeholder={copy.notePlaceholder} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" size="sm" busy={disabled}>
                    {busy === "submit" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                    {busy === "submit" ? copy.submitting : copy.submit}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => {
                      setSelected(null);
                      setNote("");
                    }}
                  >
                    {copy.back}
                  </Button>
                </div>
              </form>
            ) : null}
          </li>
        ))}
      </ul>

      {/* 「已经开始」只在重拍真在做的时候说：没做成之后它还留着，就和上面那句「没做成」对不上了 */}
      {feedback && (feedback.tone === "fault" || redoInFlight || disabled) ? (
        <p
          ref={result}
          tabIndex={-1}
          role={feedback.tone === "fault" ? "alert" : "status"}
          className={feedback.tone === "fault" ? "text-pretty text-meta text-danger" : "text-pretty text-meta text-muted-foreground"}
        >
          {feedback.text}
        </p>
      ) : null}
    </div>
  );
}
