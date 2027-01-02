import { Check } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";

const COPY: Record<Locale, { label: string; done: string; steps: readonly [string, string, string] }> = {
  "en-US": { label: "Steps", done: " (done)", steps: ["Photos and description", "Script and opening frame", "Make the video"] },
  "fr-CA": { label: "Étapes", done: " (terminé)", steps: ["Photos et description", "Scénario et image d’ouverture", "Créer la vidéo"] },
  "zh-CN": { label: "步骤", done: "（已完成）", steps: ["照片和描述", "脚本和开场画面", "生成视频"] },
};

/** 三步，从第一次打开就在标题下面：现在这一步写着名字，走完的打钩。窄的时候（手机、竖着的平板）只写当前这一步的名字。 */
export function StepsLine({ current, locale }: { current: 1 | 2 | 3; locale: Locale }) {
  const copy = COPY[locale];
  return (
    <ol aria-label={copy.label} data-testid="create-steps" className="flex items-center gap-2 text-meta">
      {copy.steps.map((name, index) => {
        const step = index + 1;
        const state = step < current ? "done" : step === current ? "current" : "ahead";
        return (
          <li
            key={name}
            aria-current={state === "current" ? "step" : undefined}
            className={cn("flex items-center gap-2", state === "current" ? "font-medium text-foreground" : "text-muted-foreground")}
          >
            {index > 0 ? <span aria-hidden className="h-px w-4 bg-border-strong sm:w-6" /> : null}
            <span
              aria-hidden
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-(--radius-pill) text-meta tabular-nums",
                state === "current" ? "bg-primary text-primary-foreground" : state === "done" ? "text-success" : "border border-border-strong",
              )}
            >
              {state === "done" ? <Check className="size-4" /> : step}
            </span>
            <span className={cn(state !== "current" && "max-lg:sr-only")}>
              {name}
              {state === "done" ? <span className="sr-only">{copy.done}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
