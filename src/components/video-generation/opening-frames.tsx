"use client";

import { useCallback, useState } from "react";
import { Check, ImageOff, Loader2, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { bringIntoView, reveal } from "@/components/ui/reveal";
import { StoredPicture } from "@/components/ui/stored-picture";
import {
  choosingOpeningFrame,
  expectedFrames,
  frameAt,
  frameDone,
  FRAMES_SLOW_AFTER_SEC,
  redrawsLeft,
  slowestPendingFrameMinutes,
  type StoryboardFrameView,
  type StoryboardRunView,
} from "@/components/video-generation/round-view";
import type { Locale } from "@/i18n/config";
import { plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { frameCanRedraw, frameChecking } from "@/lib/create/next-step";
import { STORYBOARD_FRAME_DIRECTION_MAX } from "@/lib/video-generation/storyboard-frame-inputs";
import { customerVisibleFramePrompt } from "@/lib/video-generation/storyboard-prompt-display";
import { cn } from "@/lib/utils";

/** 底下那条说「挑一张」时，滚到这里 */
export const OPENING_FRAMES_ID = "create-opening-frames";

interface FramesCopy {
  title: string;
  titleOne: string;
  drawing: string;
  oneReady: string;
  pick: string;
  check: string;
  set: string;
  failed: string;
  checking: string;
  stuck: string;
  slow: string;
  option: string;
  optionOf: string;
  use: string;
  using: string;
  queued: string;
  drawingOne: string;
  frameFailed: string;
  unloaded: string;
  loadAgain: string;
  look: string;
  compare: string;
  redraw: string;
  redrawWish: string;
  redrawPlaceholder: string;
  redrawLeft: PluralForms;
  redrawNone: string;
  redrawFailed: string;
  redrawGo: string;
  redrawCancel: string;
  prompt: string;
  promptHint: string;
  ready: { one: string; some: string; all: string };
}

const COPY: Record<Locale, FramesCopy> = {
  "en-US": {
    title: "Opening frames",
    titleOne: "Opening frame",
    drawing: "Two frames are being drawn, usually in a minute or two. Read the script while you wait.",
    oneReady: "One frame is ready, the other is still being drawn. Use this one now, or wait and compare.",
    pick: "Your video starts on the frame you pick. Choose the one where your product looks right.",
    check: "Your video starts on this frame. Check that your product looks right.",
    set: "Your video starts on this frame.",
    failed: "The frames didn’t come out. Your script is safe: redraw one to continue. That doesn’t use up a video.",
    checking: "We’re still checking on the frames. This page updates by itself.",
    stuck: "The frames didn’t come out and can’t be redrawn. Change the description to get a new script. That doesn’t use up a video.",
    slow: "This is slower than usual: {n} minutes so far. You can leave; the script waits in your library.",
    option: "Opening frame {n}",
    optionOf: "Opening frame {n} of {total}",
    use: "Use this one",
    using: "Using this one",
    queued: "In line, starting soon",
    drawingOne: "Being drawn",
    frameFailed: "This frame didn’t come out.",
    unloaded: "This picture didn’t load.",
    loadAgain: "Try again",
    look: "Look closer",
    compare: "Compare the opening frames",
    redraw: "Redraw",
    redrawWish: "What should be different? (optional)",
    redrawPlaceholder: "closer, so the handle shows",
    redrawLeft: { one: "Redrawing doesn’t use up a video. {n} more redraw for this frame.", other: "Redrawing doesn’t use up a video. {n} more redraws for this frame." },
    redrawNone: "This frame has used all its redraws.",
    redrawFailed: "The new picture didn’t come out, so this is the earlier one. That redraw doesn’t count.",
    redrawGo: "Redraw this frame",
    redrawCancel: "Keep it",
    prompt: "See the text sent to the AI",
    promptHint: "The exact text used to draw the picture, for reference only.",
    ready: { one: "Your opening frame is ready.", some: "Opening frame {ready} of {total} is ready.", all: "Your {total} opening frames are ready. Pick one." },
  },
  "fr-CA": {
    title: "Images d’ouverture",
    titleOne: "Image d’ouverture",
    drawing: "Deux images sont en cours de création, habituellement une minute ou deux. Rien n’est décidé\u00a0: lisez le scénario en attendant.",
    oneReady: "Une image est prête; l’autre est encore en création. Utilisez celle-ci dès maintenant, ou attendez pour comparer.",
    pick: "La vidéo commence sur l’image que vous choisissez. Prenez celle où votre produit est le mieux rendu.",
    check: "La vidéo commence sur cette image. Vérifiez que votre produit est bien rendu.",
    set: "La vidéo commence sur cette image.",
    failed: "Les images n’ont pas pu être créées. Votre scénario est conservé\u00a0: refaites-en une pour continuer. Ça ne compte pas dans vos vidéos du mois.",
    checking: "Nous vérifions encore où en sont les images. La page se met à jour toute seule.",
    stuck: "Les images n’ont pas pu être créées et ne peuvent pas être refaites. Modifiez la description pour obtenir un nouveau scénario. Ça ne compte pas dans vos vidéos du mois.",
    slow: "C’est plus long que d’habitude\u00a0: déjà {n}\u00a0minutes. Vous pouvez quitter la page; le scénario vous attend dans votre bibliothèque.",
    option: "Image d’ouverture {n}",
    optionOf: "Image d’ouverture {n} sur {total}",
    use: "Utiliser celle-ci",
    using: "Image choisie",
    queued: "En attente, ça commence bientôt",
    drawingOne: "En création",
    frameFailed: "Cette image n’a pas pu être créée.",
    unloaded: "L’image ne s’est pas chargée.",
    loadAgain: "Réessayer",
    look: "Voir de près",
    compare: "Comparer les images d’ouverture",
    redraw: "Refaire",
    redrawWish: "Que faut-il changer? (facultatif)",
    redrawPlaceholder: "plus près, pour qu’on voie la poignée",
    redrawLeft: {
      one: "Refaire une image ne compte pas dans vos vidéos du mois. Encore {n}\u00a0essai pour cette image.",
      other: "Refaire une image ne compte pas dans vos vidéos du mois. Encore {n}\u00a0essais pour cette image.",
    },
    redrawNone: "Cette image a été refaite autant de fois que possible.",
    redrawFailed: "La nouvelle image n’a pas pu être créée\u00a0: voici la précédente. Cet essai ne compte pas.",
    redrawGo: "Refaire cette image",
    redrawCancel: "La garder",
    prompt: "Voir le texte envoyé à l’IA",
    promptHint: "Le texte exact (en anglais) qui a servi à créer l’image, à titre indicatif.",
    ready: { one: "Votre image d’ouverture est prête.", some: "Images d’ouverture prêtes\u00a0: {ready} sur {total}.", all: "Vos {total}\u00a0images d’ouverture sont prêtes. Choisissez-en une." },
  },
  "zh-CN": {
    title: "开场画面",
    titleOne: "开场画面",
    drawing: "两张正在画，一般一两分钟。现在什么都还没定：先看看脚本。",
    oneReady: "一张画好了，另一张还在画。可以现在就用这一张，也可以等另一张出来再比。",
    pick: "成片从你挑的这张开始。挑商品画得更准的那张。",
    check: "成片从这一张开始。看看商品画得对不对。",
    set: "成片从这一张开始。",
    failed: "开场画面没画成。脚本还在，重画一张就能接着做，不算条数。",
    checking: "开场画面还在核对，不用操作，这一页会自己更新。",
    stuck: "开场画面没画成，也重画不了。改一下描述，重写一份脚本，不算条数。",
    slow: "这次比平时慢，已经等了 {n} 分钟。可以先离开，脚本在成品库里等你。",
    option: "第 {n} 张开场画面",
    optionOf: "第 {n} 张，共 {total} 张",
    use: "用这一张",
    using: "已选这一张",
    queued: "排队中，马上开始",
    drawingOne: "正在画",
    frameFailed: "这张没画成。",
    unloaded: "这张图没加载出来。",
    loadAgain: "再试一次",
    look: "放大看",
    compare: "比一比开场画面",
    redraw: "重画",
    redrawWish: "想怎么改（选填）",
    redrawPlaceholder: "镜头再近一点，露出把手",
    redrawLeft: { other: "重画不算条数。这一张还能重画 {n} 次。" },
    redrawNone: "这一张已经重画到上限了。",
    redrawFailed: "新的一张没画成，这是之前那一张。这次重画不算次数。",
    redrawGo: "重画这一张",
    redrawCancel: "不重画了",
    prompt: "看看发给 AI 的原文",
    promptHint: "这是画图时发出去的原文（英文），只供参考。",
    ready: { one: "开场画面画好了。", some: "开场画面画好了 {ready} / {total} 张。", all: "{total} 张开场画面都画好了，挑一张。" },
  },
};

/** 一张都没画成：还在核对、重画一张就行、还是只能重新来一份。 */
function notDrawn(run: StoryboardRunView, copy: FramesCopy): string {
  if (run.frames.some(frameChecking)) return copy.checking;
  return run.frames.some(frameCanRedraw) ? copy.failed : copy.stuck;
}

/** 给读屏的一句进展：画好一张说一次，没画成也说一声。还在画 → 空。 */
export function openingFramesAnnouncement(run: StoryboardRunView, locale: Locale): string {
  const copy = COPY[locale];
  const total = expectedFrames(run);
  const ready = run.frames.filter(frameDone).length;
  if (run.status === "APPROVED") return "";
  if (ready === 0) return run.status === "FAILED" ? notDrawn(run, copy) : "";
  if (ready < total) return interpolate(copy.ready.some, { ready, total });
  return total === 1 ? copy.ready.one : interpolate(copy.ready.all, { total });
}

const ASPECT: Record<string, string> = { "9:16": "aspect-[9/16]", "16:9": "aspect-video", "1:1": "aspect-square" };
/// 横着拿的手机：两张并排也要一眼看得全，每张最高占窗口的四分之三
const LOW: Record<string, string> = { "9:16": "squat:max-w-[84svh]", "1:1": "squat:max-w-[150svh]" };
/// 放大看的图照自己的比例摆，四周不垫深色
const SHAPE: Record<string, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};
/** 放大看打开时，把她点的那一张摆到中间。函数不换，所以只在打开时滚一次：之后她划到哪张就停在哪张。 */
const centre = (node: HTMLElement | null) => node?.scrollIntoView({ inline: "center", block: "nearest" });
const redrawButtonId = (ordinal: number) => `create-redraw-${ordinal}`;
/** 第几张画面上那颗「选它」（图没加载出来时是「再试一次」）：底下那条说「挑一张」时，焦点带到第一张画好的上面 */
export const framePickId = (ordinal: number) => `create-frame-pick-${ordinal}`;

/**
 * 开场画面：大到看得清商品。点图就是选它；图角上另有一颗「放大看」，全屏把两张摆在一起比、在那里选。
 * 重画时可以说一句想怎么改，也写明这一张还能重画几次。一张画好了就能选，不用等另一张。
 */
export function OpeningFrames({
  run,
  locale,
  locked,
  busyFrameId,
  pickedOrdinal,
  onPick,
  onRedraw,
}: {
  run: StoryboardRunView;
  locale: Locale;
  /** 正在提交：先别动 */
  locked: boolean;
  /** 正在重画的那一张 */
  busyFrameId: string | null;
  /** 挑了第几张（按序号记：重画后帧 id 会换）。没有默认值——下一步就要用掉一条，得商家自己点 */
  pickedOrdinal: number | null;
  onPick: (ordinal: number) => void;
  onRedraw: (frameId: string, wish?: string) => void;
}) {
  const copy = COPY[locale];
  const [redrawing, setRedrawing] = useState<number | null>(null);
  /// 放大看的是第几张：打开时先给她看点的那一张
  const [comparing, setComparing] = useState<number | null>(null);
  /// 画好了、但这台设备没取到的那几张（地址）
  const [unloaded, setUnloaded] = useState<readonly string[]>([]);
  const approved = run.status === "APPROVED";
  const choosing = choosingOpeningFrame(run);
  const total = expectedFrames(run);
  const ready = run.frames.filter(frameDone).length;
  const drawing = run.status === "GENERATING" && ready < total;
  /// 等了多久由服务端算好随每次轮询带回来，这里不看客户端的钟
  const waited = run.status === "GENERATING" ? slowestPendingFrameMinutes(run.frames) : null;
  const slow = waited !== null && waited * 60 >= FRAMES_SLOW_AFTER_SEC;
  const frames = Array.from({ length: total }, (_, ordinal) => ({ ordinal, frame: frameAt(run, ordinal) }));
  const label = (ordinal: number) => (total > 1 ? interpolate(copy.option, { n: ordinal + 1 }) : copy.titleOne);
  const canRedraw = (frame: StoryboardFrameView | undefined): frame is StoryboardFrameView =>
    !approved && !locked && busyFrameId === null && (frameDone(frame) || frameCanRedraw(frame ?? { id: "", status: "" })) && frame?.canRegenerate !== false;
  const redrawFrame = redrawing === null ? undefined : frameAt(run, redrawing);
  const status = approved
    ? copy.set
    : drawing
      ? choosing && ready > 0 ? copy.oneReady : copy.drawing
      : ready === 0
        ? notDrawn(run, copy)
        : choosing ? copy.pick : copy.check;
  const prompts = [...new Set(run.frames.map((frame) => customerVisibleFramePrompt(frame.prompt)).filter(Boolean))];

  return (
    <section id={OPENING_FRAMES_ID} tabIndex={-1} aria-labelledby="create-frames-title" data-testid="opening-frames" className="scroll-mt-24 space-y-4 outline-none">
      <div className="space-y-1">
        <h2 id="create-frames-title" className="text-title font-semibold text-foreground">{total > 1 ? copy.title : copy.titleOne}</h2>
        <p className="max-w-[52ch] text-pretty text-meta text-muted-foreground" data-testid="frames-status">{status}</p>
        {slow ? <p role="status" className="max-w-[52ch] text-pretty text-meta text-gold" data-testid="frames-slow">{interpolate(copy.slow, { n: waited })}</p> : null}
      </div>

      <div className={cn("grid gap-3", total > 1 ? (run.aspectRatio === "16:9" ? "grid-cols-1" : cn("grid-cols-2", LOW[run.aspectRatio])) : "max-w-xs grid-cols-1")} data-testid="frame-grid">
        {frames.map(({ ordinal, frame }) => {
          const regenerating = frame !== undefined && frame.id === busyFrameId;
          const done = frameDone(frame) && !regenerating;
          const failed = frame?.status === "FAILED" && !regenerating;
          const pressed = choosing && pickedOrdinal === ordinal && done;
          const picture = done ? frame?.imageUrl : null;
          const shown = Boolean(picture) && !unloaded.includes(picture!);
          return (
            <article key={frame?.id ?? ordinal} aria-label={label(ordinal)} data-testid={choosing ? "opening-candidate" : "opening-frame"} data-chosen={pressed ? "true" : undefined} className="min-w-0">
              <div
                data-beam={!done && !failed ? "row" : undefined}
                className={cn(
                  "relative overflow-hidden rounded-(--radius-lg) bg-active",
                  /// 键盘走到「选它」时圈画在外框上（画在按钮上会被图盖住），离得比选中的那一圈远，两样分得清
                  "has-[[data-pick]:focus-visible]:outline-2 has-[[data-pick]:focus-visible]:outline-offset-[6px] has-[[data-pick]:focus-visible]:outline-ring",
                  ASPECT[run.aspectRatio] ?? "aspect-square",
                  !done && !failed && "x-beam",
                  pressed && "ring-3 ring-accent ring-offset-2 ring-offset-background",
                )}
              >
                {picture && !shown ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-pretty text-meta text-secondary-foreground" data-testid="frame-unloaded">
                    <ImageOff className="size-5" aria-hidden />
                    <p>{copy.unloaded}</p>
                    <Button
                      type="button"
                      id={framePickId(ordinal)}
                      variant="outline"
                      size="sm"
                      aria-label={`${copy.loadAgain} · ${label(ordinal)}`}
                      onClick={() => {
                        setUnloaded((current) => current.filter((url) => url !== picture));
                        reveal(framePickId(ordinal), { focus: true, block: "nearest" });
                      }}
                    >
                      {copy.loadAgain}
                    </Button>
                  </div>
                ) : picture ? (
                  <>
                    <button
                      type="button"
                      aria-pressed={choosing ? pressed : undefined}
                      aria-label={choosing ? `${copy.use} · ${label(ordinal)}` : `${copy.look} · ${label(ordinal)}`}
                      disabled={locked}
                      onClick={() => (choosing ? onPick(ordinal) : setComparing(ordinal))}
                      data-pick
                      className="absolute inset-0 focus-visible:outline-none disabled:cursor-not-allowed"
                      id={framePickId(ordinal)}
                      data-testid={choosing ? "opening-candidate-pick" : "opening-frame-look"}
                    >
                      <FramePicture
                        key={picture}
                        src={picture}
                        alt={label(ordinal)}
                        waiting={copy.drawingOne}
                        onFailed={() => setUnloaded((current) => [...current, picture])}
                      />
                    </button>
                    {choosing ? (
                      <button
                        type="button"
                        aria-label={`${copy.look} · ${label(ordinal)}`}
                        onClick={() => setComparing(ordinal)}
                        className="absolute right-0 top-0 flex size-11 items-start justify-end p-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        data-testid="opening-candidate-look"
                      >
                        <span className="flex size-8 items-center justify-center rounded-(--radius-pill) bg-surface text-foreground shadow-(--shadow-card)">
                          <Maximize2 className="size-4" aria-hidden />
                        </span>
                      </button>
                    ) : null}
                  </>
                ) : (
                  <p className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-pretty text-meta text-secondary-foreground">
                    {failed ? <ImageOff className="size-5" aria-hidden /> : <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />}
                    {failed
                      ? customerErrorText({ code: frame?.errorCode }, locale, copy.frameFailed)
                      /// 还没交给出图服务的别说「正在画」：几秒后才轮到它
                      : frame?.status === "QUEUED" && !regenerating ? copy.queued : copy.drawingOne}
                  </p>
                )}
              </div>
              {done && frame?.redrawFailed ? (
                <p role="status" className="mt-2 text-pretty text-meta text-gold" data-testid="redraw-failed">{copy.redrawFailed}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                {choosing && shown ? (
                  /// 看得见的这颗和图是同一件事：键盘和读屏走图上那一颗，这里不再停一次
                  <Button type="button" variant="outline" size="sm" aria-hidden tabIndex={-1} aria-pressed={pressed} disabled={locked} onClick={() => onPick(ordinal)}>
                    {pressed ? <Check aria-hidden /> : null}
                    {pressed ? copy.using : copy.use}
                  </Button>
                ) : null}
                {!approved && (done || (failed && frameCanRedraw(frame!))) ? (
                  <Button
                    id={redrawButtonId(ordinal)}
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!canRedraw(frame)}
                    aria-expanded={redrawing === ordinal}
                    aria-label={`${copy.redraw} · ${label(ordinal)}`}
                    onClick={() => setRedrawing(redrawing === ordinal ? null : ordinal)}
                    className="text-muted-foreground"
                  >
                    {copy.redraw}
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {redrawing !== null && canRedraw(redrawFrame) ? (
        <RedrawForm
          key={redrawFrame.id}
          copy={copy}
          locale={locale}
          title={label(redrawing)}
          left={redrawsLeft(redrawFrame)}
          /// 表收起来，焦点要有地方去：不重画回到那颗「重画」，重画了回到画面那一块
          onCancel={() => {
            setRedrawing(null);
            reveal(redrawButtonId(redrawing), { focus: true, block: "nearest" });
          }}
          onSubmit={(wish) => {
            setRedrawing(null);
            onRedraw(redrawFrame.id, wish);
            reveal(OPENING_FRAMES_ID, { focus: true, block: "nearest" });
          }}
        />
      ) : null}

      {prompts.length > 0 ? (
        <details className="group" data-testid="frame-prompt">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center rounded-(--radius-sm) text-meta text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9 [&::-webkit-details-marker]:hidden">
            {copy.prompt}
          </summary>
          <p className="text-meta text-muted-foreground">{copy.promptHint}</p>
          {prompts.map((prompt) => (
            <p key={prompt} lang="en" className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-(--radius-md) bg-sunken p-3 text-meta leading-relaxed text-muted-foreground">
              {prompt}
            </p>
          ))}
        </details>
      ) : null}

      <Dialog open={comparing !== null} onOpenChange={(open) => (open ? undefined : setComparing(null))}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] gap-3 p-5 sm:max-w-5xl" data-testid="compare-frames">
          <DialogTitle className="py-1 pr-10 text-subhead font-semibold">{total > 1 ? copy.compare : copy.titleOne}</DialogTitle>
          {/* 手机上一张占大半屏、旁边那张露个边，左右划着比；电脑上两张并排。图最高到上下那几行还留在窗口里为止，窗口跟着图走 */}
          <ul className="flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto">
            {frames.filter(({ frame }) => frameDone(frame) && frame?.imageUrl).map(({ ordinal, frame }) => {
              const pressed = pickedOrdinal === ordinal;
              return (
                <li
                  key={frame!.id}
                  ref={ordinal === comparing ? centre : undefined}
                  className={cn("flex min-w-0 shrink-0 snap-center flex-col gap-2 sm:shrink sm:basis-0 sm:grow", total > 1 ? "basis-[80%]" : "basis-full")}
                >
                  <p className="text-meta font-medium text-muted-foreground">{total > 1 ? interpolate(copy.optionOf, { n: ordinal + 1, total }) : copy.titleOne}</p>
                  <StoredPicture
                    src={frame!.imageUrl!}
                    alt={label(ordinal)}
                    {...(SHAPE[run.aspectRatio] ?? SHAPE["1:1"])}
                    sizes="(min-width: 640px) 50vw, 80vw"
                    className="mx-auto h-auto max-h-[calc(100dvh-12.5rem)] w-auto max-w-full rounded-(--radius-lg)"
                  />
                  {choosing ? (
                    <Button
                      type="button"
                      variant="outline"
                      aria-pressed={pressed}
                      aria-label={`${pressed ? copy.using : copy.use} · ${label(ordinal)}`}
                      disabled={locked}
                      onClick={() => {
                        onPick(ordinal);
                        setComparing(null);
                      }}
                    >
                      {pressed ? <Check aria-hidden /> : null}
                      {pressed ? copy.using : copy.use}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * 一张画好的开场画面。图真的到了才换上来，淡进来；到之前还是那块「正在画」，不闪一下空白。
 * 宽度：手机上半屏，电脑上右栏的一半（右栏最宽 34rem）。
 */
function FramePicture({ src, alt, waiting, onFailed }: { src: string; alt: string; waiting: string; onFailed: () => void }) {
  const [arrived, setArrived] = useState(false);
  /// 图要是赶在页面接上之前就到了，那一声 onLoad 会丢，画好的图就一直盖着「正在画」：接上时自己看一眼
  const look = useCallback((box: HTMLElement | null) => {
    const picture = box?.querySelector("img");
    if (picture?.complete && picture.naturalWidth > 0) setArrived(true);
  }, []);
  return (
    <span ref={look} className="contents">
      {arrived ? null : (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-meta text-secondary-foreground">
          <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
          {waiting}
        </span>
      )}
      <StoredPicture
        src={src}
        alt={alt}
        fill
        sizes="(min-width: 1280px) 17rem, (min-width: 1024px) 10rem, 50vw"
        loading="eager"
        onLoad={() => setArrived(true)}
        onFailed={onFailed}
        className={cn("object-contain transition-opacity duration-base motion-reduce:transition-none", arrived ? "opacity-100" : "opacity-0")}
      />
    </span>
  );
}

/** 重画之前补一句想怎么改；不填就照原样再画一张。 */
function RedrawForm({
  copy,
  locale,
  title,
  left,
  onCancel,
  onSubmit,
}: {
  copy: FramesCopy;
  locale: Locale;
  title: string;
  left: number;
  onCancel: () => void;
  onSubmit: (wish?: string) => void;
}) {
  const [wish, setWish] = useState("");
  const fieldId = "create-redraw-wish";
  if (left === 0) return <p className="text-pretty text-meta text-muted-foreground">{copy.redrawNone}</p>;
  return (
    <form
      ref={bringIntoView}
      aria-label={`${copy.redraw} · ${title}`}
      className="space-y-2 border-y border-border py-4"
      data-testid="redraw-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(wish.trim() || undefined);
      }}
    >
      <label htmlFor={fieldId} className="block text-meta font-medium text-muted-foreground">{title} · {copy.redrawWish}</label>
      <Input
        id={fieldId}
        type="text"
        autoFocus
        value={wish}
        maxLength={STORYBOARD_FRAME_DIRECTION_MAX}
        placeholder={copy.redrawPlaceholder}
        aria-describedby={`${fieldId}-hint`}
        onChange={(event) => setWish(event.target.value)}
      />
      <p id={`${fieldId}-hint`} className="text-pretty text-meta tabular-nums text-muted-foreground">{plural(locale, left, copy.redrawLeft)}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" size="sm">{copy.redrawGo}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{copy.redrawCancel}</Button>
      </div>
    </form>
  );
}
