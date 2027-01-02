"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StoredPicture } from "@/components/ui/stored-picture";
import { LibraryLink } from "@/components/video-generation/create-notices";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import type { NextStep } from "@/lib/create/next-step";
import { cn } from "@/lib/utils";

/// 挑中的那张小图，照成片的比例摆：图还没到的时候位置也已经留好
const CHOSEN_SHAPE: Record<string, string> = { "9:16": "h-12 aspect-[9/16]", "16:9": "h-9 aspect-video", "1:1": "size-12" };

/** 最后那颗会算条数的按钮 */
export const MAKE_BUTTON_ID = "create-make-video";

interface MakeCopy {
  label: string;
  drawing: string;
  choose: string;
  redraw: string;
  redrawGo: string;
  restart: string;
  restartGo: string;
  make: string;
  starting: string;
  cost: string;
  costUnknown: string;
  orderLost: string;
  chosen: string;
}

const COPY: Record<Locale, MakeCopy> = {
  "en-US": {
    label: "Make the video",
    drawing: "Opening frames: {ready} of {total} ready",
    choose: "Pick an opening frame",
    redraw: "An opening frame didn’t come out.",
    redrawGo: "Redraw it",
    restart: "The opening frames didn’t come out and can’t be redrawn.",
    restartGo: "Change the description",
    make: "Make the video",
    starting: "Starting your video…",
    cost: "Uses 1 of your {limit} videos this month; {left} left after this. A failed or cancelled one doesn’t count.",
    costUnknown: "Uses 1 of your videos this month. A failed or cancelled one doesn’t count.",
    orderLost: "The connection dropped. We’ll finish this as soon as it’s back, and only one video will be made.",
    chosen: "The opening frame you picked",
  },
  "fr-CA": {
    label: "Créer la vidéo",
    drawing: "Images d’ouverture prêtes\u00a0: {ready} sur {total}",
    choose: "Choisir une image d’ouverture",
    redraw: "Une image d’ouverture n’a pas pu être créée.",
    redrawGo: "La refaire",
    restart: "Les images d’ouverture n’ont pas pu être créées et ne peuvent pas être refaites.",
    restartGo: "Modifier la description",
    make: "Créer la vidéo",
    starting: "Lancement de la vidéo…",
    cost: "Compte pour 1 de vos {limit}\u00a0vidéos du mois; il vous en restera {left}. Une vidéo qui échoue ou que vous annulez ne compte pas.",
    costUnknown: "Compte pour 1 de vos vidéos du mois. Une vidéo qui échoue ou que vous annulez ne compte pas.",
    orderLost: "La connexion a été coupée. Nous terminerons dès qu’elle sera rétablie, et une seule vidéo sera créée.",
    chosen: "L’image d’ouverture choisie",
  },
  "zh-CN": {
    label: "生成视频",
    drawing: "开场画面：画好了 {ready} / {total} 张",
    choose: "挑一张开场画面",
    redraw: "有一张开场画面没画成。",
    redrawGo: "重画这一张",
    restart: "开场画面没画成，也重画不了。",
    restartGo: "改描述，重写脚本",
    make: "用这一张，生成视频",
    starting: "正在提交…",
    cost: "用掉 1 条。做完这一条，这个月还剩 {left} 条，共 {limit} 条。没做成或者你取消了，不算条数。",
    costUnknown: "用掉 1 条。没做成或者你取消了，不算条数。",
    orderLost: "网络断了。连上之后会自动接着提交，只会做一条。",
    chosen: "你挑的开场画面",
  },
};

/**
 * 脚本打开时钉在最底下的那一条，全页只有这一条。
 * 同一个位置上一直是下一步：画面还在画时只有一句话（还没有可按的）；画好了是「挑一张开场画面」，带她到那两张画面上；
 * 挑好了是：那张画面的小图、这条片会带上什么、用掉几条、「生成视频」。
 */
export function MakeBar({
  step,
  frames,
  chosenUrl,
  shape,
  carries,
  usage,
  usedUp,
  orderLost,
  notice,
  locale,
  onAct,
}: {
  step: NextStep;
  frames: { ready: number; total: number };
  /** 挑中的那张开场画面 */
  chosenUrl: string | null;
  /** 成片的比例：那一小张照着它摆 */
  shape: string;
  /** 「字幕 · 片尾落款：Kiln & Clay」 */
  carries: string;
  usage: { used: number; limit: number } | null;
  /** 这个月一条也开不了拍：这句话站在按钮的位置上 */
  usedUp: string | null;
  orderLost: boolean;
  /** 刚才没成的那句话 */
  notice: ReactNode;
  locale: Locale;
  onAct: () => void;
}) {
  const copy = COPY[locale];
  const repair = step.kind === "redraw" || step.kind === "restart";
  const busy = step.kind === "wait";
  const stop = usedUp ? (
    <p className="min-w-0 flex-1 text-pretty text-meta text-gold" data-testid="make-bar-used-up">
      {usedUp} <LibraryLink locale={locale} />
    </p>
  ) : null;
  return (
    <div
      role="group"
      aria-label={copy.label}
      data-testid="make-bar"
      /// 壳层看到这个记号，手机底部那排导航就让位：全页只有这一条
      data-page-bar
      /// 窗口太矮（横着拿的手机、放大到 400%）不固定：固定的条会把正文挡掉一大半
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] desk:left-60 squat:static squat:bg-transparent"
    >
      {/* 和页面正文同一个盒子：最宽一样、两边的留白也一样，条里的东西和上面的内容左右对齐 */}
      <div className="x-page flex flex-col gap-2 py-0! squat:px-0!">
        {notice}
        {step.kind === "look" && step.what === "drawing" ? (
          <p className="flex min-h-12 items-center gap-2 text-body text-foreground" data-testid="make-bar-missing">
            <Loader2 className="size-4 shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden />
            <span className="tabular-nums">{interpolate(copy.drawing, frames)}</span>
          </p>
        ) : step.kind === "look" ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <p className="min-w-0 shrink-0 text-pretty text-meta tabular-nums text-muted-foreground">{interpolate(copy.drawing, frames)}</p>
            {stop ?? (
              <Button type="button" id={MAKE_BUTTON_ID} size="lg" onClick={onAct} className="h-auto min-h-12 w-full whitespace-normal px-6 py-2 sm:w-auto">
                {copy.choose}
              </Button>
            )}
          </div>
        ) : repair ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="min-w-0 flex-1 basis-56 text-pretty text-body text-foreground">{step.kind === "redraw" ? copy.redraw : copy.restart}</p>
            <Button type="button" variant="outline" onClick={onAct}>{step.kind === "redraw" ? copy.redrawGo : copy.restartGo}</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {chosenUrl ? (
                <span className={cn("relative shrink-0 overflow-hidden rounded-(--radius-sm) bg-stage", CHOSEN_SHAPE[shape] ?? "size-12")}>
                  <StoredPicture src={chosenUrl} alt={copy.chosen} fill sizes="64px" className="object-cover" />
                </span>
              ) : null}
              <p className="min-w-0 text-pretty text-meta text-muted-foreground">
                <span className="block truncate text-body text-foreground" data-testid="make-bar-carries">{carries}</span>
                {usedUp ? null : (
                  <span id="create-make-cost" className="tabular-nums" data-testid="cost-line">
                    {orderLost
                      ? copy.orderLost
                      : usage
                        ? interpolate(copy.cost, { limit: usage.limit, left: Math.max(0, usage.limit - usage.used - 1) })
                        : copy.costUnknown}
                  </span>
                )}
              </p>
            </div>
            {stop ?? (
              <Button
                type="button"
                id={MAKE_BUTTON_ID}
                size="lg"
                busy={busy}
                aria-describedby="create-make-cost"
                onClick={onAct}
                className="h-auto min-h-12 w-full whitespace-normal px-6 py-2 sm:w-auto"
              >
                {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                {busy ? copy.starting : copy.make}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
