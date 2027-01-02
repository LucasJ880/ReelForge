import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Foldout } from "@/components/ui/foldout";
import { Progress } from "@/components/ui/progress";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { formatNumber, plural, sentenceGap } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import type { FilmFollowState } from "@/lib/video-generation/film-follow-state";
import { splitSentences } from "@/lib/library/display-title";
import { cn } from "@/lib/utils";

const STEPS = ["script", "filming", "finishing"] as const;

/**
 * 成片页 · 还在做：选好的那张开场画面摆在片子将来的位置上，旁边（手机上是下面）写现在在哪一步、
 * 已等多久、一般多久、能不能离开、做好了怎么知道。取消放得很轻，「趁这会儿再做一条」是这里唯一的描边按钮。
 */
export function FilmWaiting({
  stage,
  title,
  frameUrl,
  aspectRatio,
  progress,
  elapsedMinutes,
  waitingMinutes,
  concurrent,
  followState,
  emailed,
  lines,
  linesLanguage,
  cancel,
  check,
  locale,
}: {
  stage: "planning" | "generating" | "assembling";
  title: string;
  /** 选定的开场画面（没有就是第一张商品照片）；老片都没有，就不摆这一块 */
  frameUrl: string | null;
  aspectRatio: string | null;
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
  /** 片里会说的每一句 */
  lines: readonly string[];
  linesLanguage: string;
  /** 取消这一条、现在问一次进度：由页面给（它们要账号和这条片的编号）；没有就是 null */
  cancel: React.ReactNode;
  check: React.ReactNode;
  locale: Locale;
}) {
  const copy = getPlatformCopy(locale).library;
  const text = getFilmPageCopy(locale).waiting;
  const more = getLibraryCopy(locale).video.waiting;
  const queued = stage === "planning";
  const currentStep = stage === "assembling" ? 2 : 1;
  const longWait = waitingMinutes !== null;
  const long = copy.waitingLong.replace("{n}", String(waitingMinutes));
  const longFirst = splitSentences(long)[0] ?? long;
  const longRest = long.slice(longFirst.length).trim();
  return (
    <div className={cn("grid min-w-0 gap-6 beside:gap-10", frameUrl && "beside:grid-cols-[auto_minmax(0,1fr)]")} data-testid="library-waiting">
      {frameUrl ? (
        <div
          className={cn(
            "relative mx-auto overflow-hidden rounded-(--radius-lg) bg-raised beside:mx-0",
            aspectRatio === "16:9"
              ? "aspect-video w-full max-w-[28rem] beside:w-[min(28rem,46vw)]"
              : aspectRatio === "1:1"
                ? "aspect-square h-[34svh] beside:h-[clamp(16rem,calc(100svh-15rem),24rem)]"
                : "aspect-[9/16] h-[34svh] beside:h-[clamp(16rem,calc(100svh-15rem),40rem)]",
            !queued && "x-beam",
          )}
          data-testid="waiting-frame"
        >
          <StoredPicture src={frameUrl} alt="" fill preload sizes="(min-width: 640px) 360px, 60vw" className="rounded-(--radius-lg) object-cover" />
        </div>
      ) : null}

      <div className="flex min-w-0 max-w-xl flex-col gap-5 beside:max-w-md beside:py-2">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-title font-semibold">{queued ? text.queued : stage === "assembling" ? text.finishing : text.making}</h2>
          {followState ? (
            <p className="text-pretty text-body text-muted-foreground" data-testid="library-waiting-follow">{text.follow[followState]}</p>
          ) : longWait ? (
            /* 第一句是事实（比平时久），用提醒的颜色；后面是可以怎么办，照常写。取消就接在这段话下面 */
            <>
              <p className="text-pretty text-body text-muted-foreground" data-testid="library-waiting-long">
                <span className="font-medium text-gold">{longFirst}</span>
                {longRest ? <>{sentenceGap(locale)}{longRest}</> : null}
              </p>
              {cancel}
            </>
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
              {/* 等久了就不写百分之几：那只是估的，和「比平时久」那句话对不上；进度条留着 */}
              {longWait ? null : (
                <span className="w-11 shrink-0 text-right text-meta tabular-nums text-accent">{formatNumber(locale, progress / 100, { style: "percent" })}</span>
              )}
            </div>
            {elapsedMinutes !== null && !longWait ? (
              <p data-testid="library-waiting-elapsed" className="text-meta tabular-nums text-tertiary">
                {elapsedMinutes > 0 ? plural(locale, elapsedMinutes, copy.waitingElapsed) : copy.waitingJustStarted}
              </p>
            ) : null}
          </div>
        )}

        <p className="text-pretty text-body text-foreground" data-testid="library-waiting-leave">{emailed ? text.leaveWithEmail : text.leave}</p>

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
          <p data-testid="library-waiting-concurrent" className="max-w-[64ch] text-pretty text-meta text-muted-foreground">{copy.waitingConcurrent.replace("{n}", String(concurrent))}</p>
        ) : null}

        {lines.length > 0 ? (
          <Foldout title={more.lines} className="border-y border-border" data-testid="waiting-lines">
            <ol lang={linesLanguage} className="flex list-decimal flex-col gap-1.5 pl-5 text-body text-muted-foreground">
              {lines.map((line, index) => <li key={index} className="text-pretty">{line}</li>)}
            </ol>
          </Foldout>
        ) : null}

        <div className="flex flex-col items-start gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Button render={<Link href="/app/create" prefetch={false} />} variant="outline">{more.meanwhile}</Button>
            {check}
          </div>
          {longWait ? null : cancel}
        </div>
      </div>
    </div>
  );
}
