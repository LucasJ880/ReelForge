import {
  CheckCircle2,
  CircleDashed,
  Loader2,
  TriangleAlert,
  X,
} from "lucide-react";
import { LocalTime } from "@/components/exchange/local-time";
import type { Locale } from "@/i18n/config";
import type {
  MakingProcessStep,
  MakingProcessStepKey,
  MakingProcessStepStatus,
} from "@/lib/services/unified-library-service";
import { cn } from "@/lib/utils";

/// deriveMakingProcess 会给的全部说法
type StepSummary =
  | "brief_locked"
  | "brief_failed"
  | "storyboard_approved"
  | "storyboard_failed"
  | "storyboard_generating"
  | "storyboard_waiting"
  | "storyboard_not_recorded"
  | "generation_completed"
  | "generation_running"
  | "generation_failed"
  | "generation_cancelled"
  | "generation_pending"
  | "post_ready"
  | "post_failed"
  | "post_cancelled"
  | "post_processing"
  | "post_pending";

const COPY: Record<Locale, {
  steps: Record<MakingProcessStepKey, string>;
  summaries: Record<StepSummary, string>;
}> = {
  "zh-CN": {
    steps: { brief: "描述和照片", storyboard: "脚本和开场画面", generation: "生成画面", "post-production": "配字幕、合成成片" },
    summaries: {
      brief_locked: "已确认",
      brief_failed: "停在了这一步",
      storyboard_approved: "开场画面已选好",
      storyboard_failed: "开场画面没画完",
      storyboard_generating: "正在画开场画面",
      storyboard_waiting: "等你挑开场画面",
      storyboard_not_recorded: "这条老视频没有留下记录",
      generation_completed: "画面都做好了",
      generation_running: "正在做",
      generation_failed: "画面没做完",
      generation_cancelled: "已取消",
      generation_pending: "没进行到这一步",
      post_ready: "字幕和成片都做好了",
      post_failed: "成片没合成出来",
      post_cancelled: "已取消，不再合成",
      post_processing: "正在配字幕、合成成片",
      post_pending: "没进行到这一步",
    },
  },
  "en-US": {
    steps: {
      brief: "Description and photos",
      storyboard: "Script and opening frame",
      generation: "Footage",
      "post-production": "Captions and final cut",
    },
    summaries: {
      brief_locked: "Confirmed",
      brief_failed: "Stopped here",
      storyboard_approved: "Opening frame chosen",
      storyboard_failed: "The opening frame wasn't finished",
      storyboard_generating: "Drawing the opening frame",
      storyboard_waiting: "Waiting for you to pick an opening frame",
      storyboard_not_recorded: "No record for this older video",
      generation_completed: "Done",
      generation_running: "Being made now",
      generation_failed: "Not finished",
      generation_cancelled: "Cancelled",
      generation_pending: "Not started",
      post_ready: "Captions added, video put together",
      post_failed: "The final cut wasn't finished",
      post_cancelled: "Cancelled",
      post_processing: "Adding captions and putting it together",
      post_pending: "Not started",
    },
  },
  "fr-CA": {
    steps: {
      brief: "Description et photos",
      storyboard: "Scénario et image d'ouverture",
      generation: "Création de la vidéo",
      "post-production": "Sous-titres et montage final",
    },
    summaries: {
      brief_locked: "Confirmées",
      brief_failed: "Arrêt à cette étape",
      storyboard_approved: "Image d'ouverture choisie",
      storyboard_failed: "L'image d'ouverture n'a pas pu être terminée",
      storyboard_generating: "Création de l'image d'ouverture",
      storyboard_waiting: "L'image d'ouverture reste à choisir",
      storyboard_not_recorded: "Aucune trace pour cette vidéo plus ancienne",
      generation_completed: "La vidéo est générée",
      generation_running: "En cours",
      generation_failed: "La vidéo n'a pas pu être générée",
      generation_cancelled: "Étape annulée",
      generation_pending: "La vidéo ne s'est pas rendue à cette étape",
      post_ready: "Sous-titres ajoutés, montage terminé",
      post_failed: "Le montage n'a pas pu être terminé",
      post_cancelled: "Étape annulée",
      post_processing: "Ajout des sous-titres et montage en cours",
      post_pending: "La vidéo ne s'est pas rendue à cette étape",
    },
  },
};

function statusIcon(status: MakingProcessStepStatus) {
  if (status === "completed") {
    return <CheckCircle2 className="size-5 text-success" aria-hidden />;
  }
  if (status === "current") {
    return (
      <Loader2
        className="size-5 animate-spin text-accent motion-reduce:animate-none"
        aria-hidden
      />
    );
  }
  if (status === "failed") {
    return <TriangleAlert className="size-5 text-destructive" aria-hidden />;
  }
  if (status === "cancelled") {
    return <X className="size-5 text-muted-foreground" aria-hidden />;
  }
  return <CircleDashed className="size-5 text-muted-foreground" aria-hidden />;
}

/** 没做成、取消了的片：做到了哪一步。做好的片不摆（四步都写「完成」，什么也没告诉人）；标题由外面那一栏给。 */
export function MakingProcessTimeline({ steps, locale }: { steps: MakingProcessStep[]; locale: Locale }) {
  const copy = COPY[locale];
  return (
    <ol className="flex flex-col gap-3" data-testid="making-process">
      {steps.map((step) => (
        <li key={step.key} className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0">{statusIcon(step.status)}</span>
          <div className="min-w-0">
            <p className={cn("text-body", step.status === "pending" ? "text-muted-foreground" : "font-medium text-foreground")}>{copy.steps[step.key]}</p>
            <p className="text-meta text-muted-foreground">
              {copy.summaries[step.summary as StepSummary]}
              {/* 整条一次拍完的片只有一段，「1/1」不告诉商家任何事 */}
              {step.total && step.total > 1 ? ` · ${step.completed ?? 0}/${step.total}` : ""}
              {step.timestamp ? (
                <>
                  {" · "}
                  <LocalTime iso={step.timestamp.toISOString()} locale={locale} variant="datetime" className="tabular-nums" />
                </>
              ) : null}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
