"use client";

import { Clapperboard, GalleryHorizontalEnd, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import type { CreateBusy, NextStep } from "@/lib/create/next-step";
import { cn } from "@/lib/utils";

/** 这一页的大按钮 */
export const CREATE_BUTTON_ID = "platform-primary-generate";
/** 写脚本的进度和「取消」。开始等的时候滚到看得见的地方：不然它正好落在底部导航后面 */
export const WRITING_ID = "create-writing-progress";

/** 正在写脚本 / 断线了，正在找 / 页面重新打开，正在找 */
export type WritingProgress = "writing" | "lost" | "finding";

/** 有没有一轮故事板、选定了画面没有。 */
export type RoundPhase = "none" | "open" | "approved";

interface ActionCopy {
  write: string;
  drawing: string;
  choose: string;
  redraw: string;
  restart: string;
  film: string;
  generate: string;
  busy: Record<CreateBusy, string>;
  writeCost: string;
  usage: string;
  quotaHint: string;
  quotaUnknown: string;
  redrawCost: string;
  restartCost: string;
  stagesLabel: string;
  directorStages: readonly string[];
  writing: Record<WritingProgress, string>;
  cancelWriting: string;
  /** 提交出片时网断了 */
  orderLost: string;
}

const COPY: Record<Locale, ActionCopy> = {
  "zh-CN": {
    write: "生成脚本",
    drawing: "正在画开场画面…",
    choose: "挑一张开场画面",
    redraw: "重做这一帧",
    restart: "重新写一份脚本",
    film: "用这一张，生成视频",
    generate: "生成视频",
    busy: { description: "正在写描述…", storyboard: "正在写脚本…", dispatch: "正在提交…" },
    writeCost: "这一步不占额度：先给你看脚本和开场画面，满意了再生成视频。",
    usage: "本月已用 {used} / {limit} 条。",
    quotaHint: "提交时预占 1 条额度，失败与取消自动返还：本月已用 {used} / {limit} 条。",
    quotaUnknown: "提交时预占 1 条额度，失败与取消自动返还。",
    redrawCost: "重做不占视频额度。",
    restartCost: "重新开始不占视频额度，照片和描述都留着。",
    stagesLabel: "写脚本的进度",
    /// 「生成脚本」一个按钮背后是两段等待：写明现在在哪一段、哪一段最久
    directorStages: ["写镜头脚本（约 1–3 分钟）", "出开场画面"],
    writing: {
      writing: "AI 导演正在看你的商品图、写镜头脚本和台词，一般一到三分钟。请先别关这一页，写好会直接给你看。",
      lost: "网络断了一下。正在找刚才那份脚本，找到就接着往下走，不用再点。",
      finding: "正在找你刚才那份脚本，找到就接着往下走，不用再点。",
    },
    cancelWriting: "取消",
    orderLost: "网络断了。连上之后会自动接着提交，只会做一条，不用再点。",
  },
  "en-US": {
    write: "Write the script",
    drawing: "Drawing your opening frames…",
    choose: "Choose an opening frame",
    redraw: "Redraw this frame",
    restart: "Start a new script",
    film: "Use this frame and make the video",
    generate: "Generate video",
    busy: { description: "Writing your description…", storyboard: "Writing your script…", dispatch: "Starting your video…" },
    writeCost: "This step doesn't count toward your monthly videos. You see the script and opening frames first.",
    usage: "You've used {used} of {limit} videos this month.",
    quotaHint: "This uses 1 of your {limit} videos this month ({used} used so far). You get it back if it fails or you cancel.",
    quotaUnknown: "This uses 1 of your videos this month. You get it back if it fails or you cancel.",
    redrawCost: "Redrawing doesn't count toward your monthly videos.",
    restartCost: "Starting again doesn't count toward your monthly videos. Your photos and description stay.",
    stagesLabel: "Script progress",
    directorStages: ["Write the shot script (about 1–3 min)", "Draw the opening frames"],
    writing: {
      writing: "The AI director is studying your photos and writing the script. This usually takes 1 to 3 minutes. Please keep this page open.",
      lost: "The connection dropped. We're looking for your script and will carry on from there. No need to tap again.",
      finding: "We're looking for the script you started and will carry on from there. No need to tap again.",
    },
    cancelWriting: "Cancel",
    orderLost: "The connection dropped. We'll finish this as soon as it's back, and only one video will be made. No need to tap again.",
  },
  "fr-CA": {
    write: "Écrire le scénario",
    drawing: "Création des images d'ouverture…",
    choose: "Choisir une image d'ouverture",
    redraw: "Refaire cette image",
    restart: "Commencer un nouveau scénario",
    film: "Créer la vidéo avec cette image",
    generate: "Créer la vidéo",
    busy: { description: "Rédaction de la description…", storyboard: "Écriture du scénario…", dispatch: "Lancement de la vidéo…" },
    writeCost: "Cette étape ne compte pas dans vos vidéos du mois. Vous voyez d'abord le scénario et les images d'ouverture.",
    usage: "Vidéos utilisées ce mois-ci\u00a0: {used} sur {limit}.",
    quotaHint: "Cette vidéo compte dans vos {limit}\u00a0vidéos du mois (utilisées jusqu'ici\u00a0: {used}). Si elle échoue ou si vous l'annulez, elle ne compte pas.",
    quotaUnknown: "Cette vidéo compte dans vos vidéos du mois. Si elle échoue ou si vous l'annulez, elle ne compte pas.",
    redrawCost: "Refaire une image ne compte pas dans vos vidéos du mois.",
    restartCost: "Recommencer ne compte pas dans vos vidéos du mois. Vos photos et votre description sont conservées.",
    stagesLabel: "Progression du scénario",
    directorStages: ["Écrire le scénario (environ 1 à 3\u00a0min)", "Créer les images d'ouverture"],
    writing: {
      writing: "Le réalisateur IA étudie vos photos et écrit le scénario. Ça prend habituellement de 1 à 3\u00a0minutes. Gardez cette page ouverte.",
      lost: "La connexion a été coupée. Nous cherchons votre scénario et nous reprendrons à partir de là. Pas besoin d'appuyer de nouveau.",
      finding: "Nous cherchons le scénario que vous avez commencé et nous reprendrons à partir de là. Pas besoin d'appuyer de nouveau.",
    },
    cancelWriting: "Annuler",
    orderLost: "La connexion a été coupée. Nous terminerons dès qu'elle sera rétablie, et une seule vidéo sera créée. Pas besoin d'appuyer de nouveau.",
  },
};

/** 正在写脚本时的那句话：页面上看得见的和读屏念的是同一句。 */
export function writingAnnouncement(progress: WritingProgress, locale: Locale): string {
  return COPY[locale].writing[progress];
}

/** 提交出片时断了网：页面自己会接着交，得说一声，不然只看到按钮一直在转。 */
export function orderLostAnnouncement(locale: Locale): string {
  return COPY[locale].orderLost;
}

/** 差东西时，按钮上写的还是补齐之后要做的那一步。 */
function primaryLabel(step: NextStep, round: RoundPhase, copy: ActionCopy): string {
  switch (step.kind) {
    case "wait":
      return copy.busy[step.what];
    case "look":
      return step.what === "drawing" ? copy.drawing : copy.choose;
    case "redraw":
      return copy.redraw;
    case "restart":
      return copy.restart;
    case "write":
      return copy.write;
    case "film":
      return copy.film;
    case "submit":
      return copy.generate;
    case "missing":
      return round === "none" ? copy.write : round === "open" ? copy.film : copy.generate;
  }
}

function costLine(
  step: NextStep,
  round: RoundPhase,
  usage: { used: number; limit: number } | null,
  copy: ActionCopy,
): string | null {
  if (step.kind === "look" || (step.kind === "wait" && step.what === "storyboard")) return null;
  if (step.kind === "redraw") return copy.redrawCost;
  if (step.kind === "restart") return copy.restartCost;
  if (round === "none") return usage ? `${copy.writeCost} ${interpolate(copy.usage, usage)}` : copy.writeCost;
  return usage ? interpolate(copy.quotaHint, usage) : copy.quotaUnknown;
}

function StepIcon({ step, round }: { step: NextStep; round: RoundPhase }) {
  if (step.kind === "wait" || (step.kind === "look" && step.what === "drawing")) {
    return <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />;
  }
  if (step.kind === "redraw" || step.kind === "restart") return <RefreshCw aria-hidden />;
  return round === "none" || step.kind === "look" ? <GalleryHorizontalEnd aria-hidden /> : <Clapperboard aria-hidden />;
}

/**
 * 这一页唯一的主按钮，和它旁边那句「要不要扣额度」。按钮永远做下一步（见 next-step.ts），从不灰着不说原因；
 * 只有正在提交的那几秒点了没反应，而且写明正在做什么。
 */
export function CreateActionBar({
  step,
  round,
  usage,
  writing,
  orderLost = false,
  locale,
  onAct,
  onCancelWriting,
}: {
  step: NextStep;
  round: RoundPhase;
  usage: { used: number; limit: number } | null;
  writing: WritingProgress;
  /** 正在提交出片，网断了 */
  orderLost?: boolean;
  locale: Locale;
  onAct: () => void;
  onCancelWriting: () => void;
}) {
  const copy = COPY[locale];
  const label = primaryLabel(step, round, copy);
  const cost = costLine(step, round, usage, copy);
  const costId = "create-cost-line";
  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label={label}
        data-testid="streamlined-generate-bar"
        className="flex flex-col gap-2 md:flex-row md:items-center md:justify-end md:gap-4"
      >
        {orderLost && step.kind === "wait" && step.what === "dispatch" ? (
          <p data-testid="order-lost" className="min-w-0 flex-1 text-pretty text-meta text-gold">{copy.orderLost}</p>
        ) : cost ? (
          <p id={costId} data-testid="cost-line" className="min-w-0 flex-1 text-pretty text-meta tabular-nums text-muted-foreground">{cost}</p>
        ) : null}
        <Button
          type="button"
          id={CREATE_BUTTON_ID}
          disabled={step.kind === "wait"}
          focusableWhenDisabled
          aria-describedby={cost ? costId : undefined}
          onClick={onAct}
          className="h-auto min-h-(--control-height) w-full whitespace-normal px-4 py-2 text-center data-disabled:pointer-events-auto data-disabled:cursor-progress data-disabled:opacity-70 md:w-auto md:min-w-52"
        >
          <StepIcon step={step} round={round} />
          {label}
        </Button>
      </div>

      {step.kind === "wait" && step.what === "storyboard" ? (
        <div id={WRITING_ID} className="scroll-mb-24 space-y-2 md:scroll-mb-6">
          <ol aria-label={copy.stagesLabel} data-testid="storyboard-stages" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta">
            {copy.directorStages.map((stage, index) => (
              <li
                key={stage}
                aria-current={index === 0 ? "step" : undefined}
                className={cn("flex items-center gap-1.5", index === 0 ? "font-medium text-foreground" : "text-tertiary")}
              >
                {index > 0 ? <span aria-hidden className="mr-0.5 text-tertiary">→</span> : null}
                {stage}
              </li>
            ))}
          </ol>
          <p className={cn("text-pretty text-meta", writing === "lost" ? "text-gold" : "text-muted-foreground")} data-testid="director-stage-hint">
            {writingAnnouncement(writing, locale)}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={onCancelWriting} className="-ml-3 text-muted-foreground" data-testid="cancel-storyboard-create">
            <X aria-hidden />
            {copy.cancelWriting}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
