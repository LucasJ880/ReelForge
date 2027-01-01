import { Check, Circle } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { ProcessingRefresher } from "@/components/library/processing-refresher";
import type { Locale } from "@/i18n/config";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { formatNumber } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import type { FilmFollowState } from "@/lib/video-generation/film-follow-state";
import { cn } from "@/lib/utils";

const STEPS = ["script", "filming", "finishing"] as const;

/**
 * 成片页 · 还在做：现在在哪一步、已等多久、一般多久、接下来是什么、能不能离开。
 * 15 秒自动刷新一次，做好了成片自己出现在这个位置。
 */
export function FilmWaiting({
  stage,
  title,
  progress,
  elapsedMinutes,
  waitingMinutes,
  concurrent,
  followState,
  emailed,
  locale,
}: {
  stage: "planning" | "generating" | "assembling";
  title: string;
  progress: number;
  elapsedMinutes: number | null;
  /** 等得比平时久了：已经等了几分钟；没有久到要说就是 null */
  waitingMinutes: number | null;
  /** 同时在做几条；只有一条时是 null */
  concurrent: number | null;
  /** 进度条说不出来的情况（查不到进度、在确认、自动重来过） */
  followState: FilmFollowState | null;
  /** 做好了真的会有邮件到这个账号 */
  emailed: boolean;
  locale: Locale;
}) {
  const copy = getPlatformCopy(locale).library;
  const text = getFilmPageCopy(locale).waiting;
  const queued = stage === "planning";
  const currentStep = stage === "assembling" ? 2 : 1;
  const longWait = waitingMinutes !== null;
  return (
    <div className="flex w-full max-w-md flex-col gap-5 py-4 sm:py-10" data-testid="library-waiting">
      <ProcessingRefresher />
      <div className="flex flex-col gap-1.5">
        <p className="text-subhead font-semibold">
          {queued ? text.queued : stage === "assembling" ? text.finishing : text.making}
        </p>
        {followState ? (
          <p className="text-pretty text-body text-muted-foreground" data-testid="library-waiting-follow">{text.follow[followState]}</p>
        ) : longWait ? (
          <p className="text-pretty text-body text-gold" data-testid="library-waiting-long">
            {copy.waitingLong.replace("{n}", String(waitingMinutes))}
          </p>
        ) : (
          <p className="text-pretty text-body text-muted-foreground">
            {queued ? copy.waitingQueued : stage === "assembling" ? copy.waitingAssembling : copy.waitingGenerating}
          </p>
        )}
      </div>

      {queued ? null : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <Progress value={progress} locale={locale} aria-label={copy.progress.replace("{title}", title)} />
            </div>
            <span className="w-11 shrink-0 text-right font-mono text-data tabular-nums text-accent">{formatNumber(locale, progress / 100, { style: "percent" })}</span>
          </div>
          {elapsedMinutes !== null && !longWait ? (
            <p data-testid="library-waiting-elapsed" className="font-mono text-data tabular-nums text-tertiary">
              {elapsedMinutes > 0 ? copy.waitingElapsed.replace("{n}", String(elapsedMinutes)) : copy.waitingJustStarted}
            </p>
          ) : null}
        </div>
      )}

      <ol aria-label={text.stepsLabel} className="flex flex-col gap-2 text-body">
        {STEPS.map((step, index) => {
          const done = index < currentStep;
          const current = index === currentStep;
          return (
            <li
              key={step}
              aria-current={current ? "step" : undefined}
              className={cn("flex items-center gap-2.5", current ? "font-medium text-foreground" : done ? "text-muted-foreground" : "text-tertiary")}
            >
              <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
                {done ? <Check className="size-4 text-success" /> : current && !queued ? <span className="x-live" /> : <Circle className="size-3" />}
              </span>
              <span>
                {text.steps[step]}
                {done ? <span className="sr-only"> · {text.stepDone}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>

      {concurrent !== null ? (
        <p data-testid="library-waiting-concurrent" className="text-pretty text-meta text-muted-foreground">
          {copy.waitingConcurrent.replace("{n}", String(concurrent))}
        </p>
      ) : null}
      <p className="text-pretty border-t border-border pt-4 text-body text-foreground" data-testid="library-waiting-leave">
        {emailed ? text.leaveWithEmail : text.leave}
      </p>
    </div>
  );
}
