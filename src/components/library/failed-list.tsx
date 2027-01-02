"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { LocalTime } from "@/components/exchange/local-time";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { RetryVideoButton } from "@/components/library/video-actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Locale } from "@/i18n/config";
import { plural } from "@/i18n/format";
import type { LibraryCopy } from "@/i18n/library-copy";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import { readSeenFailures, saveSeenFailures, subscribeSeenFailures } from "@/lib/library/seen-failures";

export const FAILED_SECTION_ID = "didnt-work";

/// 打开之后先摆几条；没看过的一般就一两条，多了再点开
const SHOWN = 3;

export interface FailedRow {
  id: string;
  briefId: string | null;
  name: string;
  href: string;
  happened: string;
  /// 这一条还没退回来时才有话要说；都退了就由栏头统一说一次
  credit: string | null;
  at: string;
  /// 在「全部看过了」之后才没做成的
  isNew: boolean;
  /// 这一条要找我们才有下文（不能再试，或者该退的过了时候还没退）：那句话旁边就摆联系的入口
  contactHref: string | null;
  /// 照原脚本再试管用就给再试；要先改东西、或者服务端不会再试的，去改
  changeHref: string | null;
}

const summaryClass =
  "flex min-h-(--control-height) cursor-pointer list-none items-center gap-2.5 rounded-(--radius-sm) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden";

function useSeen(account: string): ReadonlySet<string> {
  const saved = useSyncExternalStore(subscribeSeenFailures, () => readSeenFailures(() => window.localStorage, account), () => "");
  return new Set(saved ? saved.split(",") : []);
}

function openSection() {
  const section = document.getElementById(FAILED_SECTION_ID);
  if (!(section instanceof HTMLDetailsElement)) return;
  section.open = true;
  section.querySelector("summary")?.focus();
  section.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** 页面最上面的那一行：有新的没做成才出现，点了打开最下面那一栏。 */
export function FailedNotice({ rows, account, locale, copy }: { rows: readonly FailedRow[]; account: string; locale: Locale; copy: LibraryCopy["failed"] }) {
  const seen = useSeen(account);
  const fresh = rows.filter((row) => row.isNew && !seen.has(row.id));
  if (fresh.length === 0) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-body text-muted-foreground" data-testid="library-failed-notice">
      <span className="text-danger">{plural(locale, fresh.length, copy.notice)}</span>
      {/* 手机上只留一行；这句话在下面那一栏里还有 */}
      {fresh.every((row) => row.credit === null) ? <span className="max-sm:hidden">{copy.noneCounted}</span> : null}
      <a
        href={`#${FAILED_SECTION_ID}`}
        onClick={(event) => {
          event.preventDefault();
          openSection();
        }}
        className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {copy.see}
      </a>
    </p>
  );
}

/**
 * 没做成的：墙的最后一栏，合着。一条一行：哪一条、怎么回事、一颗按钮。
 * 「看过了」只是挪到「看过的」里，一条都不会消失：单条记在这台设备上，「全部看过了」记在账号上（壳层的提醒跟着清）。
 */
export function FailedList({
  rows,
  account,
  canMarkAll,
  contactEmail,
  retryCost,
  contactLabel,
  locale,
  copy,
}: {
  rows: readonly FailedRow[];
  account: string;
  /// 搜索、筛选着的时候不给「全部看过了」：它动的是所有的，不只是眼前这几条
  canMarkAll: boolean;
  contactEmail: string;
  /// 「再试一次算 1 条；还是没做成就不算」：和那条片自己的页面上是同一句
  retryCost: string;
  contactLabel: string;
  locale: Locale;
  copy: LibraryCopy["failed"];
}) {
  const { refreshPage, refreshing } = usePageRefresh();
  const seen = useSeen(account);
  const summary = useRef<HTMLElement>(null);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const fresh = rows.filter((row) => row.isNew && !seen.has(row.id));
  const older = rows.filter((row) => !fresh.includes(row));

  function markSeen(id: string) {
    saveSeenFailures(() => window.localStorage, account, [...seen, id]);
    summary.current?.focus();
  }

  async function markAll() {
    setBusy(true);
    try {
      const response = await fetch("/api/exchange/failures-ack", { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      setAsking(false);
      requestPulseRefresh();
      refreshPage();
    } catch {
      toast.error(copy.markFailed);
    } finally {
      setBusy(false);
    }
  }

  const row = (item: FailedRow, isFresh: boolean) => (
    <li key={item.id} data-library-row={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 flex-1">
        <Link
          href={item.href}
          className="inline-flex items-center rounded-(--radius-sm) text-body font-medium underline-offset-4 hover:underline max-md:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {item.name}
        </Link>
        <p className="text-pretty text-body text-muted-foreground">{item.happened}</p>
        <p className="text-meta text-tertiary">
          {item.credit ? <>{item.credit} · </> : null}
          <LocalTime iso={item.at} locale={locale} variant="relative" />
          {item.contactHref ? (
            <>
              {" · "}
              <a href={item.contactHref} className="text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {contactLabel}
              </a>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        {item.changeHref ? (
          <Button render={<Link href={item.changeHref} />} variant="outline" aria-label={`${copy.change} · ${item.name}`}>
            {copy.change}
          </Button>
        ) : item.briefId ? (
          <RetryVideoButton briefId={item.briefId} contactEmail={contactEmail} variant="outline" title={item.name} onStarted={() => summary.current?.focus()} />
        ) : null}
        {isFresh ? (
          <Button type="button" variant="ghost" onClick={() => markSeen(item.id)} aria-label={`${copy.markSeen} · ${item.name}`}>
            {copy.markSeen}
          </Button>
        ) : null}
      </div>
    </li>
  );

  const shown = all ? fresh : fresh.slice(0, SHOWN);
  return (
    <details id={FAILED_SECTION_ID} className="group/failed scroll-mt-24 border-t border-border pt-2" data-testid="library-failed">
      <summary ref={summary} className={summaryClass}>
        <h2 className="text-subhead font-semibold">{copy.title}</h2>
        <span className="text-meta tabular-nums text-muted-foreground">{rows.length}</span>
        <ChevronDown className="ml-auto size-4 shrink-0 text-tertiary transition-transform group-open/failed:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="pb-2">
        <p className="max-w-[64ch] text-pretty text-body text-muted-foreground">
          {rows.every((item) => item.credit === null) ? `${copy.noneCounted} ` : null}
          {/* 再试一次算不算条数：这一栏只说一遍，不在每一行底下重复 */}
          {rows.some((item) => item.changeHref === null && item.briefId) ? retryCost : null}
        </p>
        {fresh.length > 0 ? (
          <>
            <ul className="divide-y divide-border">{shown.map((item) => row(item, true))}</ul>
            <div className="flex flex-wrap gap-2 pb-2">
              {fresh.length > shown.length ? (
                <Button type="button" variant="outline" onClick={() => setAll(true)}>
                  {plural(locale, fresh.length - shown.length, copy.showRest)}
                </Button>
              ) : null}
              {canMarkAll ? (
                <Button type="button" variant="ghost" busy={busy || refreshing} onClick={() => setAsking(true)} data-testid="failures-ack">
                  {copy.markAll}
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
        {older.length > 0 ? (
          <details className="group/seen" open={fresh.length === 0}>
            <summary className={`${summaryClass} text-body text-muted-foreground`}>
              <h3 className="font-medium">{copy.seen}</h3>
              <span className="text-meta tabular-nums">{older.length}</span>
              <ChevronDown className="size-4 shrink-0 text-tertiary transition-transform group-open/seen:rotate-180 motion-reduce:transition-none" aria-hidden />
            </summary>
            <ul className="divide-y divide-border">{older.map((item) => row(item, false))}</ul>
          </details>
        ) : null}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={plural(locale, fresh.length, copy.markAllTitle)}
        description={copy.markAllBody}
        confirmLabel={copy.markAll}
        cancelLabel={copy.markAllKeep}
        onConfirm={() => void markAll()}
        busy={busy}
        testId="failures-ack-dialog"
      />
    </details>
  );
}
