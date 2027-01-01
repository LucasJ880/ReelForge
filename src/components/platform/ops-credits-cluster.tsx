"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pickLocale, type Locale, type Localized } from "@/i18n/config";
import { formatNumber } from "@/i18n/format";
import type { OpsCreditsResponse } from "@/lib/contracts/ops-credits";

/** 只有内部同事看得到（layout 按角色给），所以没有法文，法文界面显示英文。 */
const COPY: Localized<{
  name: string;
  unit: string;
  spentToday: string;
  perVideo: string;
  source: string;
  loading: string;
  unavailable: string;
}> = {
  "en-US": {
    name: "Aivora credits",
    unit: "pts",
    spentToday: "Spent today",
    perVideo: "pts/video",
    source: "Unified access · live GET /prices · internal operators only",
    loading: "Loading credits…",
    unavailable: "Credits unavailable. Click the pill to retry.",
  },
  "zh-CN": {
    name: "Aivora 积分",
    unit: "积分",
    spentToday: "今日消耗",
    perVideo: "积分/条",
    source: "统一接入 · GET /prices 实时 · 仅内部运营可见",
    loading: "正在读取积分…",
    unavailable: "积分暂不可用，点击胶囊重试。",
  },
};

type FetchState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "ready"; data: OpsCreditsResponse }
  | { phase: "error" };

export function OpsCreditsCluster({ locale }: { locale: Locale }) {
  const copy = pickLocale(COPY, locale);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FetchState>({ phase: "idle" });
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const response = await fetch("/api/internal/ops-credits", { cache: "no-store" });
      const payload = (await response.json()) as OpsCreditsResponse | { ok: false };
      if (!response.ok || payload.ok !== true) throw new Error("ops credits unavailable");
      setState({ phase: "ready", data: payload });
    } catch {
      setState({ phase: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const points =
    state.phase === "ready" ? formatNumber(locale, state.data.availablePoints) : "—";

  return (
    <div ref={rootRef} data-testid="ops-credits-cluster" className="relative hidden shrink-0 md:block">
      <button
        type="button"
        onClick={() => {
          setOpen((current) => !current);
          if (state.phase === "error") void load();
        }}
        aria-expanded={open}
        aria-label={copy.name}
        className="flex h-9 items-center gap-1.5 rounded-(--radius-sm) border border-border bg-accent-soft px-3 font-mono text-meta tabular-nums text-foreground"
      >
        {points}
        <span className="text-muted-foreground">{copy.unit}</span>
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-40 mt-2 w-72 space-y-2 rounded-(--radius-md) border border-border bg-card p-4 shadow-panel">
          {state.phase === "ready" ? (
            <>
              <div className="flex items-center justify-between text-meta">
                <span className="text-muted-foreground">{copy.spentToday}</span>
                <span className="font-mono tabular-nums">{formatNumber(locale, state.data.todaySpentPoints)} {copy.unit}</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2 text-meta">
                <span className="text-muted-foreground">
                  {state.data.videoPlan.model} · {state.data.videoPlan.resolution}
                </span>
                <span className="font-mono tabular-nums">
                  {formatNumber(locale, state.data.videoPlan.salePoints)} {copy.perVideo}
                </span>
              </div>
              <p className="border-t border-border pt-2 text-meta text-muted-foreground">
                {copy.source}
              </p>
            </>
          ) : (
            <p className="text-meta text-muted-foreground">
              {state.phase === "loading" ? copy.loading : copy.unavailable}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
