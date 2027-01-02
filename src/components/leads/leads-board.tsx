"use client";

import { useState } from "react";
import { Archive, BadgeCheck, Mail, Phone } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/exchange/local-time";
import { StatusTick } from "@/components/exchange/status-tick";
import type { Locale } from "@/i18n/config";
import { LEAD_STATUSES, fillGrowth, getGrowthCopy, labelFor, type LeadStatusKey } from "@/i18n/growth-copy";
import { phoneHref } from "@/lib/leads/phone";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/ui/native-select";
import { leadMilestone } from "./lead-milestone";
import { sendJson } from "./leads-api";
import { PhoneText } from "./phone-text";

export type LeadRow = {
  id: string;
  source: string;
  name: string;
  phone: string | null;
  email: string | null;
  serviceInterest: string | null;
  preferredTime: string | null;
  selfReportedSource: string | null;
  message: string | null;
  status: LeadStatusKey;
  contactedAt: string | null;
  bookedAt: string | null;
  wonAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  trackedLink: { label: string; channel: string | null } | null;
  /** 同一位客人后来又填了一次表、说的不一样：这一次说的 */
  followUp: { at: string; message: string | null; serviceInterest: string | null; preferredTime: string | null } | null;
};

/// 表头和每一行各是一个网格：首尾的列宽写死，随内容变就对不齐。按最长的法语写法留够宽，放不下六列的屏幕照手机那样堆叠
const ROW_GRID = "xl:grid-cols-[9.5rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.9fr)_9.5rem_14.5rem]";

/**
 * 询盘列表：状态流转（服务端补时间戳）、核实、归档。每次改完刷新服务端读数。
 * 窄屏按卡片堆叠，宽屏对齐成台账列。
 */
export function LeadsBoard({ locale, leads }: { locale: Locale; leads: LeadRow[] }) {
  const growth = getGrowthCopy(locale);
  const copy = growth.leads;
  const { refreshPage } = usePageRefresh();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /// 待确认归档的那一条；确认框关着时保留上一条的称呼，关闭动画里标题不闪成空
  const [archiving, setArchiving] = useState<LeadRow | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);

  async function patch(leadId: string, body: Record<string, unknown>) {
    setBusyId(leadId);
    setError(null);
    const result = await sendJson(`/api/leads/${encodeURIComponent(leadId)}`, "PATCH", body);
    setBusyId(null);
    if (!result.ok) setError(result.reason === "conflict" ? copy.conflict : copy.actionFailed);
    refreshPage();
  }

  if (leads.length === 0) {
    return (
      <p data-route-state="empty" className="x-panel px-5 py-8 text-body text-muted-foreground">
        {copy.listEmpty}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      ) : null}
      <div className="x-panel min-w-0 overflow-hidden">
        <div className={cn("hidden gap-4 border-b border-border px-4 py-2.5 xl:grid", ROW_GRID)} aria-hidden>
          {[copy.columns.when, copy.columns.who, copy.columns.service, copy.columns.source, copy.columns.status, copy.columns.actions].map(
            (label) => (
              <span key={label} className="x-label">
                {label}
              </span>
            ),
          )}
        </div>
        <ul className="divide-y divide-border">
          {leads.map((lead) => {
            const sourceLabel = labelFor(growth.sources, lead.source) ?? lead.source;
            const channel = lead.trackedLink?.channel ? labelFor(growth.channels, lead.trackedLink.channel) : null;
            const selfReported = labelFor(growth.selfReported, lead.selfReportedSource);
            /// 里程碑只写当前状态仍然成立的那一步（改回未成交后不再挂「已成交」）
            const milestone = leadMilestone(lead);
            const busy = busyId === lead.id;
            return (
              <li key={lead.id} className={cn("grid gap-x-4 gap-y-2 px-4 py-3.5", ROW_GRID)} aria-busy={busy || undefined}>
                <div className="flex flex-col gap-0.5 text-meta tabular-nums text-muted-foreground">
                  {lead.followUp ? (
                    <span className="font-medium text-foreground" data-testid="lead-wrote-again">
                      {copy.wroteAgain} · <LocalTime iso={lead.followUp.at} locale={locale} />
                    </span>
                  ) : null}
                  <LocalTime iso={lead.createdAt} locale={locale} />
                  {/* 中间隔一个点：法语的钟点写「1 h 23」，直接接在状态词后面会读成「联系了 1 小时 23 分」 */}
                  {milestone ? (
                    <span className={milestone.status === "WON" ? "text-success" : undefined}>
                      {growth.statuses[milestone.status]} · <LocalTime iso={milestone.at} locale={locale} />
                    </span>
                  ) : null}
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-body font-medium">{lead.name}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-meta text-muted-foreground">
                    {lead.phone ? (
                      <a href={phoneHref(lead.phone)} className="inline-flex items-center gap-1 hover:text-foreground">
                        <Phone className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
                        <PhoneText phone={lead.phone} />
                      </a>
                    ) : null}
                    {lead.email ? (
                      <a href={`mailto:${lead.email}`} className="inline-flex min-w-0 items-center gap-1 hover:text-foreground">
                        <Mail className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
                        <span className="truncate">{lead.email}</span>
                      </a>
                    ) : null}
                  </div>
                </div>
                <div className="min-w-0 space-y-1 text-meta">
                  {/* 又来留言的：这一次说的在上面、读得全一些，上一次说的压在小标下面 */}
                  {[lead.followUp, lead].map((said, index) =>
                    said ? (
                      <div key={index} className={cn("space-y-1", lead.followUp && index === 1 && "border-t border-border pt-1")}>
                        {lead.followUp && index === 1 ? <p className="x-label">{copy.wroteBefore}</p> : null}
                        {said.serviceInterest ? <p className="truncate text-foreground">{said.serviceInterest}</p> : null}
                        {said.preferredTime ? (
                          <p className="text-muted-foreground">{labelFor(growth.preferredTimes, said.preferredTime)}</p>
                        ) : null}
                        {said.message ? (
                          <p
                            className={cn(index === 0 && lead.followUp ? "line-clamp-4 text-foreground" : "line-clamp-2 text-muted-foreground")}
                            title={said.message}
                          >
                            {said.message}
                          </p>
                        ) : null}
                      </div>
                    ) : null,
                  )}
                </div>
                <div className="min-w-0 space-y-1 text-meta">
                  <p className="text-foreground">
                    {sourceLabel}
                    {channel ? <span className="text-muted-foreground"> · {channel}</span> : null}
                  </p>
                  {lead.trackedLink ? <p className="truncate text-muted-foreground">{lead.trackedLink.label}</p> : null}
                  {selfReported ? (
                    <p className="text-muted-foreground">{fillGrowth(copy.selfReported, { source: selfReported })}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <StatusTick entity="lead" state={lead.status} locale={locale} />
                  {lead.verifiedAt ? (
                    <span className="inline-flex items-center gap-1 text-meta text-success">
                      <BadgeCheck className="size-3.5" strokeWidth={1.5} aria-hidden />
                      {copy.verified}
                    </span>
                  ) : null}
                </div>
                {/* 又来留言的那一行高：两排按钮都靠上，不被拉开 */}
                <div className="flex flex-wrap content-start items-center gap-2">
                  <NativeSelect
                    aria-label={`${copy.moveTo} · ${lead.name}`}
                    value=""
                    disabled={busy}
                    onChange={(event) => {
                      if (event.target.value) void patch(lead.id, { status: event.target.value });
                    }}
                    className="h-8 w-auto min-w-28 text-meta"
                  >
                    <option value="">{copy.moveTo}…</option>
                    {LEAD_STATUSES.filter((status) => status !== lead.status).map((status) => (
                      <option key={status} value={status}>
                        {growth.statuses[status]}
                      </option>
                    ))}
                  </NativeSelect>
                  {/* 这两个一起换行：法语的「Marquer comme vérifiée」长，别把归档单独挤到第三行 */}
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      busy={busy}
                      className="h-8"
                      onClick={() => void patch(lead.id, { verified: !lead.verifiedAt })}
                    >
                      {lead.verifiedAt ? copy.unmarkVerified : copy.markVerified}
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={busy}
                      className="size-8"
                      aria-label={`${copy.archive} · ${lead.name}`}
                      title={copy.archive}
                      onClick={() => {
                        setArchiving(lead);
                        setArchiveOpen(true);
                      }}
                    >
                      <Archive aria-hidden />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        testId="lead-archive-confirm"
        title={fillGrowth(copy.archiveTitle, { name: archiving?.name ?? "" })}
        description={copy.archiveBody}
        confirmLabel={copy.archive}
        cancelLabel={copy.confirmCancel}
        onConfirm={() => {
          setArchiveOpen(false);
          if (archiving) void patch(archiving.id, { archived: true });
        }}
      />
    </div>
  );
}
