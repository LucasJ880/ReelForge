"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, ChevronRight, ImageIcon, Info, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { StatusTick } from "@/components/exchange/status-tick";
import { Button } from "@/components/ui/button";
import { FIELD_CLASS, FieldNote } from "@/components/video-generation/create-fields";
import { bringIntoView, reveal } from "@/components/video-generation/reveal";
import { ScriptCard } from "@/components/video-generation/script-card";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { frameCanRedraw, frameChecking } from "@/lib/create/next-step";
import type { SpokenLineEdit } from "@/lib/create/spoken-line";
import type { VocabState } from "@/lib/exchange/state-vocab";
import type { DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import { planningDegradationNotice } from "@/lib/video-generation/planning-degradation-notice";
import { storyboardBeatLabel } from "@/lib/video-generation/storyboard-beats";
import {
  STORYBOARD_FRAME_DIRECTION_MAX,
  STORYBOARD_FRAME_SOURCE_ASSETS_MAX,
} from "@/lib/video-generation/storyboard-frame-inputs";
import { customerVisibleFramePrompt } from "@/lib/video-generation/storyboard-prompt-display";
import { cn } from "@/lib/utils";
import type { PlanningStage } from "@/types/video-generation";

/** 大按钮「挑一张」时滚到这里 */
export const OPENING_FRAMES_ID = "create-opening-frames";
const redrawButtonId = (ordinal: number) => `create-redraw-${ordinal}`;

export interface StoryboardFrameView {
  id: string;
  ordinal: number;
  attempt: number;
  beat: string;
  prompt: string;
  status: string;
  imageUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  /** False while the provider's billing acknowledgement is unresolved. */
  canRegenerate?: boolean;
  /** 这一帧还没好的话已经等了多少秒（服务端按服务器时间算好的）；好了、失败了或旧响应没有这一项。 */
  waitedSec?: number | null;
}

/** 出图等了这么久还没好，就算「比平时慢」（平时一两分钟）。 */
export const STORYBOARD_SLOW_AFTER_SEC = 4 * 60;

/** 还在画的帧里等得最久的那一张等了几分钟；没有在画的帧、或旧响应没带等待时间 → null。 */
export function slowestPendingFrameMinutes(frames: StoryboardFrameView[]): number | null {
  const waits = frames
    .map((frame) => frame.waitedSec)
    .filter((sec): sec is number => typeof sec === "number" && Number.isFinite(sec) && sec >= 0);
  if (waits.length === 0) return null;
  return Math.floor(Math.max(...waits) / 60);
}

export interface StoryboardRunView {
  id: string;
  status: string;
  approvalPolicy: string;
  durationSec: number;
  aspectRatio: string;
  approvedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  canApprove: boolean;
  /** 选定开场画面之前，脚本里的台词还能改字；旧响应没有这一项 */
  canEditLines?: boolean;
  /** 建故事板时哪几步 AI 没用上、退回了兜底（目前只有镜头卡）；旧响应没有这一项。 */
  degradedStages?: PlanningStage[];
  /** 导演线路的故事板才有：开场画面 + 这份镜头脚本的摘要。老的四 / 五帧故事板没有（null / 缺省）。 */
  director?: DirectorScriptView | null;
  /** 导演线路这一轮现在有几张开场画面：选定之前是候选张数（2），选定之后或旧轮次是 1；旧响应没有这一项。 */
  openingCandidates?: number;
  frames: StoryboardFrameView[];
}

/** 一轮故事板应有的关键帧数：15 秒及以内 4 帧，更长 5 帧（导演线路之前的老故事板）。 */
export function storyboardFrameTarget(durationSec: number): number {
  return durationSec <= 15 ? 4 : 5;
}

/** 还没选定、要从几张开场画面里挑一张。 */
export function choosingOpeningFrame(run: StoryboardRunView): boolean {
  return Boolean(run.director) && (run.openingCandidates ?? 1) > 1 && run.status !== "APPROVED";
}

/** 重做一帧时可选的商家图（创作台已上传的产品图）。 */
export interface StoryboardReferenceOption {
  assetId: string;
  url: string;
  label: string;
}

/** 重做一帧的可选输入：不填 = 按原方案重抽。 */
export interface StoryboardFrameRegenerateOptions {
  promptOverride?: string;
  sourceAssetIds?: string[];
}

interface PanelCopy {
  pickTitle: string;
  checkTitle: string;
  lockedTitle: string;
  boardTitle: string;
  approved: string;
  drawingTwo: string;
  drawingOne: string;
  drawingBoard: string;
  oneReady: string;
  pickHint: string;
  checkHint: string;
  boardHint: string;
  failedHint: string;
  checkingHint: string;
  stuckHint: string;
  lockedHint: string;
  slow: string;
  candidate: string;
  frame: string;
  pick: string;
  picked: string;
  queued: string;
  drawing: string;
  failed: string;
  preparing: string;
  redraw: string;
  redrawTitle: string;
  redrawPlaceholder: string;
  redrawHint: string;
  redrawCancel: string;
  references: string;
  referencesHint: string;
  viewPrompt: string;
  promptHint: string;
  setAside: string;
  discard: string;
  readyOne: string;
  readyAll: string;
  readySome: string;
}

const COPY: Record<Locale, PanelCopy> = {
  "zh-CN": {
    pickTitle: "挑一张开场画面",
    checkTitle: "确认开场画面和镜头脚本",
    lockedTitle: "开场画面已经定了",
    boardTitle: "确认脚本和画面",
    approved: "脚本已确认",
    drawingTwo: "镜头脚本已经写好，两张开场画面正在画、供你挑一张，一般一两分钟出来；可以先离开这页，回到「创作」会自动接上这一轮。",
    drawingOne: "镜头脚本已经写好，开场画面正在画，一般一两分钟出来；可以先离开这页，回到「创作」会自动接上这一轮。",
    drawingBoard: "关键帧已完成 {ready}/{total}。几帧同时在画，一般两三分钟出齐；可以先离开这页，回到「创作」会自动接上这一轮。",
    oneReady: "一张开场画面已经画好，另一张还在画。可以现在就用画好的这张，也可以等另一张出来再挑。",
    pickHint: "挑一张商品画得更准的：成片从这张开始，按下面的镜头一次拍完。台词也看一眼，不对就直接改。",
    checkHint: "成片从这一帧开始，按列出的镜头一次拍完。出片前请看一眼画面里的商品对不对、台词有没有问题。",
    boardHint: "关键帧已完成 {ready}/{total}。确认每一帧后才会进入视频生成。",
    failedHint: "开场画面没画成。脚本还在，重画一张就能接着做，不扣额度。",
    checkingHint: "开场画面还在核对，不用操作，有结果这一页会自己更新。",
    stuckHint: "开场画面没画成，也不能单独重画。请重新写一份脚本：照片和描述都留着，不扣额度。",
    lockedHint: "成片从这一帧开始，按列出的镜头一次拍完。",
    slow: "这次比平时慢，已经等了 {n} 分钟：出图的人多，正在排队。可以继续等，离开这页也行；也可以放弃这份脚本、稍后再来，取消不扣额度。",
    candidate: "开场画面 · 候选 {n}",
    frame: "第 {n} 张画面",
    pick: "用这一张",
    picked: "已选这一张",
    queued: "排队中，马上开始",
    drawing: "正在画这一张",
    failed: "这张没画成，可以重画一张。",
    preparing: "正在准备镜头节奏",
    redraw: "重做这一帧",
    redrawTitle: "重做前补充要求（可不填）",
    redrawPlaceholder: "例：镜头再近一点，露出拉链细节",
    redrawHint: "重做不扣视频额度。原来那张会换成新画的。",
    redrawCancel: "不重做了",
    references: "参考图",
    referencesHint: "最多 {max} 张；不选就沿用全部商品图",
    viewPrompt: "查看提示词",
    promptHint: "这是画图时发出去的原文，只供参考，不用改。",
    setAside: "先做另一条",
    discard: "放弃这份脚本",
    readyOne: "开场画面画好了。",
    readyAll: "{total} 张开场画面都画好了，挑一张。",
    readySome: "开场画面画好了 {ready} / {total} 张。",
  },
  "en-US": {
    pickTitle: "Pick your opening frame",
    checkTitle: "Check your opening frame and script",
    lockedTitle: "Your opening frame is set",
    boardTitle: "Check your script and frames",
    approved: "Script approved",
    drawingTwo: "Your script is ready. Two opening frames are being drawn for you to pick from, usually in a minute or two. You can leave this page; Create brings you back to this script.",
    drawingOne: "Your script is ready. The opening frame is being drawn, usually in a minute or two. You can leave this page; Create brings you back to this script.",
    drawingBoard: "{ready} of {total} frames are ready. They are drawn at the same time, usually in 2 to 3 minutes. You can leave this page; Create brings you back to this script.",
    oneReady: "One opening frame is ready and the other is still being drawn. Use this one now, or wait and pick between the two.",
    pickHint: "Pick the frame where your product looks right. Your video starts on it and follows the shots below in one go. Check the spoken lines too; you can change them.",
    checkHint: "Your video starts on this frame and follows the listed shots in one go. Check the product in the frame and the spoken lines first.",
    boardHint: "{ready} of {total} frames are ready. Check every frame before you make the video.",
    failedHint: "The opening frames didn't come out. Your script is safe: redraw one frame to go on. This doesn't count toward your monthly videos.",
    checkingHint: "We're still checking on the opening frames. Nothing to do; this page updates by itself.",
    stuckHint: "The opening frames didn't come out and can't be redrawn. Please start a new script. Your photos and description stay, and this doesn't count toward your monthly videos.",
    lockedHint: "Your video starts on this frame and follows the listed shots in one go.",
    slow: "This is slower than usual: {n} minutes so far, because many pictures are being drawn right now. You can keep waiting, even with this page closed. Or discard this script and come back later. It doesn't count toward your monthly videos.",
    candidate: "Opening frame, option {n}",
    frame: "Frame {n}",
    pick: "Use this one",
    picked: "Using this one",
    queued: "In line, starting soon",
    drawing: "Drawing this one",
    failed: "This frame didn't come out. You can redraw it.",
    preparing: "Preparing this frame",
    redraw: "Redraw",
    redrawTitle: "What should change? (optional)",
    redrawPlaceholder: "e.g. closer, so the zipper shows",
    redrawHint: "Redrawing doesn't count toward your monthly videos. The new frame replaces this one.",
    redrawCancel: "Keep this frame",
    references: "Reference photos",
    referencesHint: "up to {max}; choose none to use all your product photos",
    viewPrompt: "See the text sent to the AI",
    promptHint: "The exact text used to draw the picture, for reference only. No need to edit it.",
    setAside: "Start another video",
    discard: "Discard this script",
    readyOne: "Your opening frame is ready.",
    readyAll: "Your {total} opening frames are ready. Pick one.",
    readySome: "Opening frame {ready} of {total} is ready.",
  },
  "fr-CA": {
    pickTitle: "Choisissez votre image d'ouverture",
    checkTitle: "Vérifiez l'image d'ouverture et le scénario",
    lockedTitle: "Votre image d'ouverture est choisie",
    boardTitle: "Vérifiez votre scénario et vos images",
    approved: "Scénario approuvé",
    drawingTwo: "Votre scénario est prêt. Nous créons deux images d'ouverture; vous choisirez celle que vous préférez. Ça prend habituellement une minute ou deux. Vous pouvez quitter cette page\u00a0: «\u00a0Créer\u00a0» vous ramènera à ce scénario.",
    drawingOne: "Votre scénario est prêt. Nous créons l'image d'ouverture. Ça prend habituellement une minute ou deux. Vous pouvez quitter cette page\u00a0: «\u00a0Créer\u00a0» vous ramènera à ce scénario.",
    drawingBoard: "Images prêtes\u00a0: {ready} sur {total}. Elles sont créées en même temps, habituellement en deux ou trois minutes. Vous pouvez quitter cette page\u00a0: «\u00a0Créer\u00a0» vous ramènera à ce scénario.",
    oneReady: "Une image d'ouverture est prête et l'autre est encore en cours de création. Utilisez celle-ci dès maintenant, ou attendez pour choisir entre les deux.",
    pickHint: "Choisissez l'image où votre produit est le mieux rendu. La vidéo commence sur cette image, puis enchaîne les plans ci-dessous. Lisez aussi les répliques; vous pouvez les modifier.",
    checkHint: "La vidéo commence sur cette image, puis enchaîne les plans de la liste. Vérifiez que le produit est bien rendu, puis lisez les répliques.",
    boardHint: "Images prêtes\u00a0: {ready} sur {total}. Vérifiez chaque image avant de créer la vidéo.",
    failedHint: "Les images d'ouverture n'ont pas pu être créées. Votre scénario est conservé\u00a0: refaites une image pour continuer. Ça ne compte pas dans vos vidéos du mois.",
    checkingHint: "Nous vérifions encore où en sont les images d'ouverture. Vous n'avez rien à faire; la page se met à jour toute seule.",
    stuckHint: "Les images d'ouverture n'ont pas pu être créées, et elles ne peuvent pas être refaites. Commencez un nouveau scénario. Vos photos et votre description sont conservées, et ça ne compte pas dans vos vidéos du mois.",
    lockedHint: "La vidéo commence sur cette image, puis enchaîne les plans de la liste.",
    slow: "C'est plus long que d'habitude\u00a0: déjà {n}\u00a0minutes, parce que beaucoup d'images sont en cours de création. Vous pouvez continuer d'attendre, même en fermant cette page, ou abandonner ce scénario et revenir plus tard. Ça ne compte pas dans vos vidéos du mois.",
    candidate: "Image d'ouverture, option {n}",
    frame: "Image {n}",
    pick: "Utiliser celle-ci",
    picked: "Image choisie",
    queued: "En attente, ça commence bientôt",
    drawing: "Création de l'image en cours",
    failed: "Cette image n'a pas pu être créée. Vous pouvez la refaire.",
    preparing: "Préparation de l'image",
    redraw: "Refaire",
    redrawTitle: "Que faut-il changer? (facultatif)",
    redrawPlaceholder: "p. ex. plus près, pour qu'on voie la fermeture éclair",
    redrawHint: "Refaire une image ne compte pas dans vos vidéos du mois. La nouvelle image remplacera celle-ci.",
    redrawCancel: "Garder cette image",
    references: "Photos de référence",
    referencesHint: "{max} au maximum; si vous n'en choisissez aucune, toutes vos photos du produit seront utilisées",
    viewPrompt: "Voir le texte envoyé à l'IA",
    promptHint: "C'est le texte exact qui a servi à créer l'image. Il est là à titre indicatif; pas besoin de le modifier.",
    setAside: "Commencer une autre vidéo",
    discard: "Abandonner ce scénario",
    readyOne: "Votre image d'ouverture est prête.",
    readyAll: "Vos {total}\u00a0images d'ouverture sont prêtes. Choisissez-en une.",
    readySome: "Images d'ouverture prêtes\u00a0: {ready} sur {total}.",
  },
};

const isDone = (frame: StoryboardFrameView | undefined) => frame?.status === "SUCCEEDED";

function expectedFrames(run: StoryboardRunView): number {
  return run.director ? Math.max(1, run.openingCandidates ?? 1) : storyboardFrameTarget(run.durationSec);
}

/** 一张都没画成：还在核对、重画一张就行、还是只能重新来一份。 */
function notDrawnHint(run: StoryboardRunView, copy: PanelCopy): string {
  if (run.frames.some(frameChecking)) return copy.checkingHint;
  return run.frames.some(frameCanRedraw) ? copy.failedHint : copy.stuckHint;
}

/** 给读屏的一句进展：画好一张说一次，没画成也说一声。还在画 → 空。 */
export function openingFramesAnnouncement(run: StoryboardRunView, locale: Locale): string {
  const copy = COPY[locale];
  const total = expectedFrames(run);
  const ready = run.frames.filter(isDone).length;
  if (run.status === "APPROVED") return "";
  if (ready === 0) return run.status === "FAILED" ? notDrawnHint(run, copy) : "";
  if (ready < total) return interpolate(copy.readySome, { ready, total });
  return total === 1 ? copy.readyOne : interpolate(copy.readyAll, { total });
}

export function StoryboardWorkflowPanel({
  run,
  locale,
  locked,
  busyFrameId,
  pickedOrdinal,
  lineEdit,
  savingLine,
  lineError,
  referenceOptions = [],
  onPick,
  onRegenerate,
  onLineEdit,
  onSaveLine,
  onDiscard,
  onSetAside,
}: {
  run: StoryboardRunView;
  locale: Locale;
  /** 正在提交：这一轮里什么都先别动 */
  locked: boolean;
  /** 正在重画的那一帧 */
  busyFrameId: string | null;
  /** 挑了第几张（按序号记：重画后帧 id 会换）。没有默认值——下一步就要花掉一条视频，得商家自己点 */
  pickedOrdinal: number | null;
  lineEdit: SpokenLineEdit | null;
  savingLine: boolean;
  lineError: string | null;
  referenceOptions?: StoryboardReferenceOption[];
  onPick: (ordinal: number) => void;
  onRegenerate: (frameId: string, options: StoryboardFrameRegenerateOptions) => void;
  onLineEdit: (edit: SpokenLineEdit | null) => void;
  onSaveLine: () => void;
  onDiscard: () => void;
  onSetAside: () => void;
}) {
  const copy = COPY[locale];
  /// 正在填「重画要求」的是第几帧；同一时间只开一张表，手机上占整行宽
  const [redrawing, setRedrawing] = useState<number | null>(null);
  const director = run.director ?? null;
  const approved = run.status === "APPROVED";
  const choosing = choosingOpeningFrame(run);
  const total = expectedFrames(run);
  const ready = run.frames.filter(isDone).length;
  /// 出图比平时慢时如实说（2026-11-17：出图排队时一张图等过二十多分钟，页面上还写着「一般一两分钟」）。
  /// 等了多久由服务端算好随每次轮询带回来，这里不看客户端的钟。
  const waitedMinutes = run.status === "GENERATING" ? slowestPendingFrameMinutes(run.frames) : null;
  const slow = waitedMinutes !== null && waitedMinutes * 60 >= STORYBOARD_SLOW_AFTER_SEC;
  /// 导演线路只剩一张时（商家选定之后，或旧轮次）直接取那一张：选中的可能是第 2 张候选，序号不是 0，
  /// 按序号去找会找不到、画出一个空的「正在绘制」（2026-11-17 真机验证时撞到）
  const frameAt = (ordinal: number) =>
    director && total === 1 ? run.frames[0] : run.frames.find((frame) => frame.ordinal === ordinal);
  const redrawFrame = redrawing === null ? undefined : frameAt(redrawing);
  const canRedraw = (frame: StoryboardFrameView | undefined): frame is StoryboardFrameView =>
    !approved && !locked && busyFrameId === null && (isDone(frame) || frame?.status === "FAILED") && frame?.canRegenerate !== false;
  const redrawOpen = redrawing !== null && canRedraw(redrawFrame);

  return (
    <section className="scroll-mt-24 space-y-4" aria-labelledby="storyboard-heading" data-testid="storyboard-workflow-panel">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 id="storyboard-heading" className="text-subhead font-medium">{panelTitle(copy, { director: director !== null, choosing, approved })}</h2>
          <span
            className={cn(
              "font-mono text-data tabular-nums",
              approved ? "text-success" : ready < total ? "text-accent" : "text-foreground",
            )}
          >
            {ready}/{total}
          </span>
          {approved ? (
            <span className="inline-flex items-center gap-1.5 text-meta font-medium text-success">
              <Check className="size-4" aria-hidden />
              {copy.approved}
            </span>
          ) : null}
        </div>
        <p className="max-w-[62ch] text-pretty text-meta text-muted-foreground">
          {interpolate(panelHint(copy, { run, director: director !== null, choosing, approved, ready, total }), { ready, total })}
        </p>
        {slow ? (
          <PanelNotice role="status" data-testid="storyboard-slow-notice">{interpolate(copy.slow, { n: waitedMinutes })}</PanelNotice>
        ) : null}
        {/* 有一步 AI 没用上、退回了兜底：如实说一句；锁定后不再提醒 */}
        {!approved && run.degradedStages?.includes("director_script") ? (
          <PanelNotice data-testid="storyboard-director-degraded-notice">{planningDegradationNotice("director_script", locale)}</PanelNotice>
        ) : null}
        {!approved && run.degradedStages?.includes("shot_cards") ? (
          <PanelNotice data-testid="storyboard-degraded-notice">{planningDegradationNotice("shot_cards", locale)}</PanelNotice>
        ) : null}
      </header>

      <div
        id={OPENING_FRAMES_ID}
        /// 大按钮「挑一张开场画面」把焦点带到这里：用键盘的人接着按 Tab 就是第一张
        tabIndex={-1}
        role="group"
        aria-labelledby="storyboard-heading"
        className={cn(
          "x-wall scroll-mt-24 outline-none",
          director
            ? total > 1
              /// 两张候选并排（手机上各占半宽，一眼能比），脚本在下面 / 右边；各自多高就多高，画面不跟着长脚本拉长
              ? "grid-cols-2 items-start md:grid-cols-[minmax(0,13rem)_minmax(0,13rem)_minmax(0,1fr)]"
              : "grid-cols-1 items-start md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]"
            : cn("grid-cols-2", total === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"),
        )}
        data-testid="storyboard-frame-grid"
      >
        {Array.from({ length: total }, (_, ordinal) => {
          const frame = frameAt(ordinal);
          return (
            <FrameCard
              key={frame?.id ?? ordinal}
              frame={frame}
              label={interpolate(total > 1 && director ? copy.candidate : copy.frame, { n: ordinal + 1 })}
              caption={director ? null : frame?.beat ? storyboardBeatLabel(frame.beat, locale) : copy.preparing}
              aspectRatio={run.aspectRatio}
              locale={locale}
              generating={run.status === "GENERATING"}
              regenerating={frame !== undefined && frame.id === busyFrameId}
              pick={choosing ? { pressed: pickedOrdinal === ordinal && isDone(frame), onPick: () => onPick(ordinal) } : null}
              locked={locked}
              redraw={approved ? null : {
                id: redrawButtonId(ordinal),
                disabled: !canRedraw(frame),
                open: redrawing === ordinal,
                /// 没画成的直接重画；画好的先问一句要改什么
                onRedraw: () => (frame?.status === "FAILED" ? onRegenerate(frame.id, {}) : setRedrawing(redrawing === ordinal ? null : ordinal)),
              }}
            />
          );
        })}
        {redrawOpen ? (
          <RedrawForm
            key={redrawFrame.id}
            copy={copy}
            title={interpolate(total > 1 && director ? copy.candidate : copy.frame, { n: redrawing + 1 })}
            /// 导演线路的脚本是按这几张商品图写的，开场画面不能单独换图（服务端也会拒绝）
            referenceOptions={director ? [] : referenceOptions}
            /// 表收起来，焦点要有地方去：不重画回到那枚「重画」，重画了回到画面那一块
            onCancel={() => {
              setRedrawing(null);
              reveal(redrawButtonId(redrawing), { focus: true, block: "nearest" });
            }}
            onSubmit={(options) => {
              setRedrawing(null);
              onRegenerate(redrawFrame.id, options);
              reveal(OPENING_FRAMES_ID, { focus: true });
            }}
          />
        ) : null}
        {director ? (
          /// 重画的表占一整行，脚本就排到它下面：那一行只有它，也占整行，不缩进第一张画面的窄列里
          <div className={cn("min-w-0", total > 1 && "col-span-2 md:col-span-1", redrawOpen && "md:col-span-full")}>
            <ScriptCard
              script={director}
              locale={locale}
              editable={run.canEditLines === true && !locked}
              edit={lineEdit}
              saving={savingLine}
              error={lineError}
              onEdit={onLineEdit}
              onSave={onSaveLine}
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <PromptDetails copy={copy} frames={run.frames} />
        <div className="-mx-3 flex flex-wrap sm:mx-0">
          {/* 手上同时准备两件商品：这份留着，先去做另一条 */}
          <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={onSetAside} className="text-muted-foreground" data-testid="set-round-aside">
            <Plus aria-hidden />
            {copy.setAside}
          </Button>
          {/* 卡在生成中、失败了、或者脚本不合意，都从这一个出口退出；先问一句再放弃 */}
          <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={onDiscard} className="text-muted-foreground" data-testid="discard-round">
            <X aria-hidden />
            {copy.discard}
          </Button>
        </div>
      </div>
    </section>
  );
}

function panelTitle(copy: PanelCopy, state: { director: boolean; choosing: boolean; approved: boolean }): string {
  if (!state.director) return copy.boardTitle;
  if (state.approved) return copy.lockedTitle;
  return state.choosing ? copy.pickTitle : copy.checkTitle;
}

/** 现在到哪一步、下一步做什么。预期时间是 2026-11-10 实测的：页面开着时多数一两分钟出齐。 */
function panelHint(
  copy: PanelCopy,
  state: { run: StoryboardRunView; director: boolean; choosing: boolean; approved: boolean; ready: number; total: number },
): string {
  if (state.approved) return copy.lockedHint;
  const drawing = state.run.status === "GENERATING" && state.ready < state.total;
  if (!state.director) return drawing ? copy.drawingBoard : copy.boardHint;
  if (drawing) return state.choosing ? (state.ready > 0 ? copy.oneReady : copy.drawingTwo) : copy.drawingOne;
  if (state.ready === 0) return notDrawnHint(state.run, copy);
  return state.choosing ? copy.pickHint : copy.checkHint;
}

function PanelNotice({ children, ...props }: { children: string; role?: "status"; "data-testid": string }) {
  return (
    <p {...props} className="flex max-w-[62ch] items-start gap-1.5 text-pretty text-meta text-warning">
      <Info className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

const PICTURE_ASPECT: Record<string, string> = { "9:16": "aspect-[9/16] max-h-[28rem]", "16:9": "aspect-video" };

/** 一格画面。要挑的轮次里，整张图连同下面那一行是同一枚按钮：点哪里都算选它。 */
function FrameCard({
  frame,
  label,
  caption,
  aspectRatio,
  locale,
  generating,
  regenerating,
  pick,
  locked,
  redraw,
}: {
  frame: StoryboardFrameView | undefined;
  label: string;
  caption: string | null;
  aspectRatio: string;
  locale: Locale;
  generating: boolean;
  regenerating: boolean;
  pick: { pressed: boolean; onPick: () => void } | null;
  locked: boolean;
  redraw: { id: string; disabled: boolean; open: boolean; onRedraw: () => void } | null;
}) {
  const copy = COPY[locale];
  const done = isDone(frame) && !regenerating;
  const failed = frame?.status === "FAILED" && !regenerating;
  const pending = !done && !failed;
  const drawing = regenerating || (pending && generating);
  const state: VocabState<"frame"> = failed ? "failed" : drawing ? "generating" : "queued";

  const picture = (
    <span className={cn("relative block w-full overflow-hidden bg-sunken", PICTURE_ASPECT[aspectRatio] ?? "aspect-square")}>
      {done && frame?.imageUrl ? (
        <Image src={frame.imageUrl} alt={label} fill sizes="(max-width: 768px) 50vw, 25vw" className="object-contain" unoptimized />
      ) : (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-pretty text-meta text-muted-foreground">
          {failed ? <ImageIcon className="size-5" aria-hidden /> : <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />}
          {failed
            ? customerErrorText({ code: frame?.errorCode }, locale, copy.failed)
            /// 还没交给出图服务的帧别说「正在画」：几秒后才轮到它
            : frame?.status === "QUEUED" && !regenerating ? copy.queued : copy.drawing}
        </span>
      )}
      {/* 选中的那张：压在图上面的一圈当前色描边（颜色只表示「现在选的是它」） */}
      {pick?.pressed ? <span aria-hidden className="pointer-events-none absolute inset-0 border-2 border-accent" /> : null}
    </span>
  );

  return (
    <article
      aria-label={label}
      className={cn("flex min-w-0 flex-col overflow-hidden", drawing && "x-beam")}
      data-testid={pick ? "opening-candidate" : undefined}
      data-chosen={pick?.pressed ? "true" : undefined}
    >
      {pick && done ? (
        <button
          type="button"
          aria-pressed={pick.pressed}
          disabled={locked}
          onClick={pick.onPick}
          className="block w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed"
          data-testid="opening-candidate-pick"
        >
          {picture}
          <span className={cn("flex min-h-11 items-center gap-2 px-3 text-body font-medium", pick.pressed ? "text-accent" : "text-foreground")}>
            <span
              aria-hidden
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-(--radius-pill) border",
                pick.pressed ? "border-accent" : "border-border-bright",
              )}
            >
              {pick.pressed ? <Check className="size-3.5" /> : null}
            </span>
            {pick.pressed ? copy.picked : copy.pick}
          </span>
        </button>
      ) : picture}
      <div className="flex flex-col gap-2 p-2">
        {caption ? <p className="line-clamp-2 px-1 text-meta font-medium text-foreground">{caption}</p> : null}
        {/* 在核对的那张不算没画成，也还没在画：画面位置上那句话已经说全了，不再挂一个状态词 */}
        {done || (failed && frameChecking(frame)) ? null : <span className="px-1"><StatusTick entity="frame" state={state} locale={locale} /></span>}
        {/* 在核对的、不能重画的那张：原因写在画面的位置上，不摆一枚点不动的按钮 */}
        {redraw && (done || (failed && frameCanRedraw(frame))) ? (
          <Button
            id={redraw.id}
            type="button"
            variant="ghost"
            size="sm"
            disabled={redraw.disabled}
            aria-expanded={failed ? undefined : redraw.open}
            aria-label={`${copy.redraw} · ${label}`}
            onClick={redraw.onRedraw}
            className="w-full"
          >
            <RefreshCw aria-hidden />
            {copy.redraw}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

/** 重画一张之前补一句要求：占整行宽，手机上也好打字。不填就按原方案再画一张。 */
function RedrawForm({
  copy,
  title,
  referenceOptions,
  onCancel,
  onSubmit,
}: {
  copy: PanelCopy;
  title: string;
  referenceOptions: StoryboardReferenceOption[];
  onCancel: () => void;
  onSubmit: (options: StoryboardFrameRegenerateOptions) => void;
}) {
  const [direction, setDirection] = useState("");
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const atLimit = assetIds.length >= STORYBOARD_FRAME_SOURCE_ASSETS_MAX;
  const fieldId = "create-redraw-direction";
  return (
    <form
      ref={bringIntoView}
      className="col-span-full space-y-3 p-4"
      data-testid="redraw-form"
      onSubmit={(event) => {
        event.preventDefault();
        const promptOverride = direction.trim();
        onSubmit({
          ...(promptOverride ? { promptOverride } : {}),
          ...(assetIds.length > 0 ? { sourceAssetIds: assetIds } : {}),
        });
      }}
    >
      <p className="text-body font-medium text-foreground">{title}</p>
      <div className="space-y-1.5">
        <label htmlFor={fieldId} className="block text-meta font-medium text-muted-foreground">{copy.redrawTitle}</label>
        <textarea
          id={fieldId}
          autoFocus
          rows={2}
          value={direction}
          maxLength={STORYBOARD_FRAME_DIRECTION_MAX}
          placeholder={copy.redrawPlaceholder}
          aria-describedby={`${fieldId}-hint`}
          className={cn(FIELD_CLASS, "h-auto min-h-16 resize-y py-2 leading-relaxed")}
          onChange={(event) => setDirection(event.target.value)}
        />
        <FieldNote id={`${fieldId}-hint`}>{copy.redrawHint}</FieldNote>
      </div>
      {referenceOptions.length > 0 ? (
        <fieldset className="space-y-1.5">
          <legend className="text-meta font-medium text-muted-foreground">
            {copy.references} · {interpolate(copy.referencesHint, { max: STORYBOARD_FRAME_SOURCE_ASSETS_MAX })}
          </legend>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-1.5">
            {referenceOptions.map((option) => {
              const pressed = assetIds.includes(option.assetId);
              return (
                <button
                  key={option.assetId}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={option.label}
                  disabled={!pressed && atLimit}
                  onClick={() => setAssetIds(pressed ? assetIds.filter((id) => id !== option.assetId) : [...assetIds, option.assetId])}
                  className={cn(
                    "relative aspect-square overflow-hidden rounded-(--radius-sm) border bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
                    pressed ? "border-(--accent-line)" : "border-border hover:border-border-strong",
                  )}
                >
                  <Image src={option.url} alt="" fill sizes="64px" className="object-cover" unoptimized />
                  {pressed ? (
                    <span className="absolute right-0.5 top-0.5 inline-flex size-4 items-center justify-center rounded-(--radius-sm) bg-overlay text-accent">
                      <Check className="size-3" aria-hidden />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" size="sm">
          <RefreshCw aria-hidden />
          {copy.redraw}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{copy.redrawCancel}</Button>
      </div>
    </form>
  );
}

/** 查看提示词（上线审核 §3）：原文给想研究的人看，只供参考。两张候选通常用的是同一份，只列一遍。 */
function PromptDetails({ copy, frames }: { copy: PanelCopy; frames: StoryboardFrameView[] }) {
  const prompts = [...new Set(frames.map((frame) => customerVisibleFramePrompt(frame.prompt)).filter(Boolean))];
  if (prompts.length === 0) return <span />;
  return (
    <details className="group/prompt min-w-0 flex-1 basis-56" data-testid="storyboard-frame-prompt">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-(--radius-sm) text-meta text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open/prompt:rotate-90 motion-reduce:transition-none" aria-hidden />
        {copy.viewPrompt}
      </summary>
      <p className="text-meta text-tertiary">{copy.promptHint}</p>
      {prompts.map((prompt) => (
        <p key={prompt} className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-(--radius-sm) bg-sunken p-2 font-mono text-micro leading-relaxed text-muted-foreground">
          {prompt}
        </p>
      ))}
    </details>
  );
}
