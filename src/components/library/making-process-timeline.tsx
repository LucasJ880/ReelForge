import {
  CheckCircle2,
  CircleDashed,
  Clock3,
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
  title: string;
  steps: Record<MakingProcessStepKey, string>;
  summaries: Record<StepSummary, string>;
}> = {
  "zh-CN": {
    title: "制作过程",
    steps: { brief: "描述和照片", storyboard: "脚本和开场画面", generation: "拍摄画面", "post-production": "配字幕、合成成片" },
    summaries: {
      brief_locked: "已确认",
      brief_failed: "停在了这一步",
      storyboard_approved: "开场画面已选好",
      storyboard_failed: "开场画面没画完",
      storyboard_generating: "正在画开场画面",
      storyboard_waiting: "等你挑开场画面",
      storyboard_not_recorded: "这条老片没有留下记录",
      generation_completed: "画面都拍好了",
      generation_running: "正在拍",
      generation_failed: "画面没拍完",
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
    title: "How it was made",
    steps: {
      brief: "Description and photos",
      storyboard: "Script and opening frame",
      generation: "Filming",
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
      generation_completed: "All the footage is done",
      generation_running: "Filming now",
      generation_failed: "The footage wasn't finished",
      generation_cancelled: "Cancelled",
      generation_pending: "It didn't get this far",
      post_ready: "Captions added, video put together",
      post_failed: "The final cut wasn't finished",
      post_cancelled: "Cancelled",
      post_processing: "Adding captions and putting it together",
      post_pending: "It didn't get this far",
    },
  },
  "fr-CA": {
    title: "Les étapes de création",
    steps: {
      brief: "Description et photos",
      storyboard: "Scénario et image d'ouverture",
      generation: "Création des images",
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
      generation_completed: "Toutes les images sont prêtes",
      generation_running: "En cours",
      generation_failed: "Les images n'ont pas pu être terminées",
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

/** 做完、没做成、取消之后才摆出来（在做的时候舞台上已经写着哪一步）：没轮到的步骤就是没进行到。 */
export function MakingProcessTimeline({
  steps,
  locale,
}: {
  steps: MakingProcessStep[];
  locale: Locale;
}) {
  const copy = COPY[locale];
  return (
    <section
      aria-labelledby="making-process-title"
      className="rounded-(--radius-lg) border border-border bg-card p-5 shadow-panel md:p-6"
    >
      <div className="mb-5 flex items-center gap-2">
        <Clock3 className="size-5 text-accent" aria-hidden />
        <h2 id="making-process-title" className="font-heading text-subhead">
          {copy.title}
        </h2>
      </div>
      <ol className="grid gap-3 md:grid-cols-4">
        {steps.map((step, index) => (
          <li
            key={step.key}
            className={cn(
              "relative rounded-(--radius-md) border p-4",
              step.status === "current"
                ? "border-primary/40 bg-primary/5"
                : "border-border bg-background/60",
            )}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0">{statusIcon(step.status)}</span>
              <div className="min-w-0 space-y-1">
                <p className="font-medium">
                  <span className="mr-1.5 font-mono text-meta text-muted-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {copy.steps[step.key]}
                </p>
                <p className="text-meta leading-relaxed text-muted-foreground">
                  {copy.summaries[step.summary as StepSummary]}
                  {/* 整条一次拍完的片只有一段，「1/1」不告诉商家任何事 */}
                  {step.total && step.total > 1
                    ? ` · ${step.completed ?? 0}/${step.total}`
                    : ""}
                </p>
                {step.timestamp ? (
                  /// 服务端（Vercel 是 UTC）只传 ISO，按访问者时区显示，非今天带月日。
                  <LocalTime
                    iso={step.timestamp.toISOString()}
                    locale={locale}
                    variant="datetime"
                    className="block font-mono text-meta tabular-nums text-muted-foreground"
                  />
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
