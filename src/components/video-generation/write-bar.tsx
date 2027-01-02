"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { cn } from "@/lib/utils";

/** 这一步的大按钮；取消之后焦点回到它身上 */
export const WRITE_BUTTON_ID = "create-write-script";

/** 正在写脚本 / 断线了，正在找 / 页面重新打开，正在找 */
export type WritingProgress = "writing" | "lost" | "finding";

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
}

const COPY: Record<Locale, WriteCopy> = {
  "en-US": {
    write: "Write the script",
    cost: "This step doesn't use up a video. It takes one to three minutes.",
    usedUp: "You can get a script ready now. It is kept for 14 days.",
    waitingForPhotos: "Starts when your photos are in ({done} of {total})",
    cancel: "Cancel",
    writing: {
      writing: "The AI director is writing your script",
      lost: "The connection dropped. Looking for your script",
      finding: "Looking for the script you started",
    },
    leave: "You can leave. The script will be here and in your library.",
    longer: "This is taking longer than usual. Still working.",
    autoStart: "Your new script is being written from that video's photos and description.",
  },
  "fr-CA": {
    write: "Écrire le scénario",
    cost: "Cette étape ne compte pas dans vos vidéos du mois. Elle prend de une à trois minutes.",
    usedUp: "Vous pouvez préparer un scénario dès maintenant. Il est gardé 14\u00a0jours.",
    waitingForPhotos: "Commence dès que vos photos sont reçues ({done} sur {total})",
    cancel: "Annuler",
    writing: {
      writing: "Le réalisateur IA écrit votre scénario",
      lost: "La connexion a été coupée. Nous cherchons votre scénario",
      finding: "Nous cherchons le scénario que vous avez commencé",
    },
    leave: "Vous pouvez quitter la page. Le scénario sera ici et dans votre bibliothèque.",
    longer: "C'est plus long que d'habitude. Le travail continue.",
    autoStart: "Votre nouveau scénario s'écrit à partir des photos et de la description de cette vidéo.",
  },
  "zh-CN": {
    write: "写脚本",
    cost: "这一步不算条数，一般一到三分钟。",
    usedUp: "现在可以先把脚本备好，它会留 14 天。",
    waitingForPhotos: "照片传完就开始（{done} / {total}）",
    cancel: "取消",
    writing: {
      writing: "AI 导演正在写脚本",
      lost: "网络断了一下，正在找刚才那份脚本",
      finding: "正在找你刚才那份脚本",
    },
    leave: "可以先离开。脚本写好会在这里，也在成品库里。",
    longer: "这次比平时久，还在写。",
    autoStart: "新脚本正在照着那条视频的照片和描述写。",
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
export function WriteBar({
  state,
  usedUp,
  locale,
  onWrite,
  onCancel,
}: {
  state:
    | { kind: "ready" }
    | { kind: "photos"; done: number; total: number }
    | { kind: "writing"; progress: WritingProgress; since: number; auto: boolean };
  /** 这个月一条也开不了拍了：脚本照样能备着 */
  usedUp: boolean;
  locale: Locale;
  onWrite: () => void;
  onCancel: () => void;
}) {
  const copy = COPY[locale];
  const elapsed = useElapsed(state.kind === "writing" ? state.since : null);

  if (state.kind === "writing") {
    return (
      <div data-testid="create-writing" data-beam="row" className="x-beam flex flex-wrap items-center gap-x-4 gap-y-2 rounded-(--radius-lg) bg-surface px-4 py-3">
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
        <Button type="button" variant="outline" size="sm" onClick={onCancel} data-testid="cancel-writing">{copy.cancel}</Button>
      </div>
    );
  }

  const waiting = state.kind === "photos";
  return (
    <div data-testid="create-write-bar" className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-end sm:gap-4">
      <div className="flex gap-2">
        <Button type="button" id={WRITE_BUTTON_ID} size="lg" busy={waiting} aria-describedby="create-write-cost" onClick={onWrite} className="h-auto min-h-12 flex-1 whitespace-normal px-6 py-2 sm:flex-none">
          {waiting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {waiting ? interpolate(copy.waitingForPhotos, { done: state.done, total: state.total }) : copy.write}
        </Button>
        {waiting ? <Button type="button" variant="outline" onClick={onCancel} className="min-h-12" data-testid="cancel-pending-start">{copy.cancel}</Button> : null}
      </div>
      <p id="create-write-cost" data-testid="cost-line" className="min-w-0 flex-1 text-pretty text-meta text-muted-foreground">
        {usedUp ? copy.usedUp : copy.cost}
      </p>
    </div>
  );
}
