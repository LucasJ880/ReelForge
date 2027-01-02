"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { cn } from "@/lib/utils";

/** 这一步的大按钮；取消之后焦点回到它身上 */
export const WRITE_BUTTON_ID = "create-write-script";

/** 正在写脚本 / 断线了，正在找 / 页面重新打开，正在找 */
export type WritingProgress = "writing" | "lost" | "finding";

/// 按钮一按下去，「取消」就出现在鼠标停着的地方：连点两下的第二下会把刚开始的那一份取消掉（白用掉这个月的一份）。
/// 开始之后这么久以内的「取消」不算数
const CANCEL_ARMS_AFTER_MS = 600;
const sureToCancel = (since: number) => Date.now() - since >= CANCEL_ARMS_AFTER_MS;

/// 写脚本一般一到三分钟；过了这个点就说「比平时久」
const LONGER_THAN_USUAL_MS = 3 * 60_000;

interface WriteCopy {
  write: string;
  cost: string;
  usedUp: string;
  waitingForPhotos: string;
  cancel: string;
  writing: Record<WritingProgress, string>;
  leave: string;
  longer: string;
  autoStart: string;
  /** 这个月的脚本快用完了 */
  scriptsLeft: PluralForms;
}

const COPY: Record<Locale, WriteCopy> = {
  "en-US": {
    write: "Write the script",
    cost: "This step doesn’t use up a video. It takes one to three minutes.",
    usedUp: "This step doesn’t use up a video.",
    waitingForPhotos: "Starts when your photos are in ({done} of {total})",
    cancel: "Cancel",
    writing: {
      writing: "The AI director is writing your script",
      lost: "The connection dropped. Looking for your script",
      finding: "Looking for the script you started",
    },
    leave: "You can leave. Once it is written, the script will be here and in your library.",
    longer: "This is taking longer than usual. Still working.",
    autoStart: "Your new script is being written from that video’s photos and description.",
    scriptsLeft: { one: "Scripts have their own limit: {limit} a month. You have {n} left.", other: "Scripts have their own limit: {limit} a month. You have {n} left." },
  },
  "fr-CA": {
    write: "Écrire le scénario",
    cost: "Cette étape ne compte pas dans vos vidéos du mois. Elle prend de une à trois minutes.",
    usedUp: "Cette étape ne compte pas dans vos vidéos du mois.",
    waitingForPhotos: "Commence dès que vos photos sont reçues ({done} sur {total})",
    cancel: "Annuler",
    writing: {
      writing: "Le réalisateur IA écrit votre scénario",
      lost: "La connexion a été coupée. Nous cherchons votre scénario",
      finding: "Nous cherchons le scénario que vous avez commencé",
    },
    leave: "Vous pouvez quitter la page. Une fois écrit, le scénario sera ici et dans votre bibliothèque.",
    longer: "C’est plus long que d’habitude. Le travail continue.",
    autoStart: "Votre nouveau scénario s’écrit à partir des photos et de la description de cette vidéo.",
    scriptsLeft: { one: "Les scénarios ont leur propre limite\u00a0: {limit} par mois. Il vous en reste {n}.", other: "Les scénarios ont leur propre limite\u00a0: {limit} par mois. Il vous en reste {n}." },
  },
  "zh-CN": {
    write: "写脚本",
    cost: "这一步不算条数，一般一到三分钟。",
    usedUp: "这一步不算条数。",
    waitingForPhotos: "照片传完就开始（{done} / {total}）",
    cancel: "取消",
    writing: {
      writing: "AI 导演正在写脚本",
      lost: "网络断了一下，正在找刚才那份脚本",
      finding: "正在找你刚才那份脚本",
    },
    leave: "可以先离开。脚本写好之后会在这里，也在成品库里。",
    longer: "这次比平时久，还在写。",
    autoStart: "新脚本正在照着那条视频的照片和描述写。",
    scriptsLeft: { other: "脚本另有上限：每月 {limit} 份，还剩 {n} 份。" },
  },
};

/** 正在写脚本时念给读屏的那句。 */
export function writingAnnouncement(progress: WritingProgress, locale: Locale): string {
  const copy = COPY[locale];
  return `${copy.writing[progress]}. ${copy.leave}`;
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 从 `since` 起过了多久；每秒走一下。 */
function useElapsed(since: number | null): number {
  const [now, setNow] = useState(since ?? 0);
  useEffect(() => {
    if (since === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, now - since);
}

/**
 * 第一步最下面那一条：按钮和「这一步算不算条数」。
 * 照片还在传时按下去会记着，传完自己开始；写脚本时换成一行安静的进度，带走着的钟和「取消」。
 */
/** 按钮旁边那句：这一步算不算条数、要多久。这个月的条数用完了也只说按钮做什么（别的在页面最上面说过了）。 */
export function WriteNote({ usedUp, locale, className }: { usedUp: boolean; locale: Locale; className?: string }) {
  const copy = COPY[locale];
  return <p data-testid="cost-line" className={cn("min-w-0 flex-1 text-pretty text-body text-muted-foreground", className)}>{usedUp ? copy.usedUp : copy.cost}</p>;
}

export function WriteBar({
  state,
  usedUp,
  scripts = null,
  locale,
  onWrite,
  onCancel,
}: {
  state:
    | { kind: "ready" }
    | { kind: "photos"; done: number; total: number; since: number }
    | { kind: "writing"; progress: WritingProgress; since: number; auto: boolean; takeFocus?: boolean };
  /** 这个月一条也开不了拍了：脚本照样能备着 */
  usedUp: boolean;
  /** 这个月的脚本只剩几份了才传；`none` = 一份都没有了，这句话站在按钮的位置上 */
  scripts?: { left: number; limit: number; none?: string } | null;
  locale: Locale;
  onWrite: () => void;
  onCancel: () => void;
}) {
  const copy = COPY[locale];
  if (state.kind === "writing") return <WritingRow state={state} locale={locale} onCancel={onCancel} />;

  if (scripts?.none) {
    return <p data-testid="write-bar-no-scripts" className="text-pretty text-body text-gold">{scripts.none}</p>;
  }

  const waiting = state.kind === "photos";
  return (
    <div data-testid="create-write-bar" className="flex flex-col gap-2 sm:flex-row-reverse sm:flex-wrap sm:items-center sm:justify-end sm:gap-x-4">
      <div className="flex gap-2">
        <Button type="button" id={WRITE_BUTTON_ID} size="lg" busy={waiting} aria-describedby="create-write-cost" aria-keyshortcuts="Control+Enter Meta+Enter" onClick={onWrite} className="h-auto min-h-12 flex-1 whitespace-normal px-6 py-2 sm:flex-none">
          {waiting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {waiting ? interpolate(copy.waitingForPhotos, { done: state.done, total: state.total }) : copy.write}
        </Button>
        {waiting ? <Button type="button" variant="outline" onClick={() => sureToCancel(state.since) && onCancel()} className="min-h-12" data-testid="cancel-pending-start">{copy.cancel}</Button> : null}
      </div>
      {/* 手机上这句话不跟着按钮贴底（会盖住放照片的地方）：那里由表单另摆一份 */}
      <span id="create-write-cost" className="contents hand:hidden">
        <WriteNote usedUp={usedUp} locale={locale} />
      </span>
      {scripts ? (
        <p data-testid="scripts-left" className="basis-full text-pretty text-meta tabular-nums text-gold">
          {interpolate(plural(locale, scripts.left, copy.scriptsLeft), { limit: scripts.limit })}
        </p>
      ) : null}
    </div>
  );
}

/** 写脚本时换上来的那一行：在写、走着的钟、可以离开、取消。 */
function WritingRow({
  state,
  locale,
  onCancel,
}: {
  state: { progress: WritingProgress; since: number; auto: boolean; takeFocus?: boolean };
  locale: Locale;
  onCancel: () => void;
}) {
  const copy = COPY[locale];
  const elapsed = useElapsed(state.since);
  const row = useRef<HTMLDivElement>(null);
  /// 按的那颗按钮换成了这一行、描述框跟着锁住：焦点原来在它们身上，就接到这里，不掉回页面最上面。只接这一次
  const { takeFocus } = state;
  useEffect(() => {
    const at = document.activeElement;
    if (takeFocus && (at === document.body || (at instanceof HTMLTextAreaElement && at.disabled))) row.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  return (
    <div
      ref={row}
      tabIndex={-1}
      data-testid="create-writing"
      data-beam="row"
      className="x-beam flex flex-wrap items-center gap-x-4 gap-y-2 rounded-(--radius-lg) bg-surface px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Loader2 className="size-4 shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden />
      <div className="min-w-0 flex-1 basis-56">
        <p className={cn("text-body font-medium", state.progress === "lost" ? "text-gold" : "text-foreground")}>
          {copy.writing[state.progress]} <span className="font-normal tabular-nums text-muted-foreground">· {clock(elapsed)}</span>
        </p>
        <p className="text-pretty text-meta text-muted-foreground">
          {state.auto ? `${copy.autoStart} ` : null}
          {elapsed > LONGER_THAN_USUAL_MS ? copy.longer : copy.leave}
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => sureToCancel(state.since) && onCancel()} data-testid="cancel-writing">{copy.cancel}</Button>
    </div>
  );
}
