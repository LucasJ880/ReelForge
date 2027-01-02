"use client";

import type { ReactNode } from "react";
import { Finishing, FINISHING_BESIDE_PICTURE, PICTURE_BESIDE_FINISHING } from "@/components/finishing/finishing";
import { FINISHING_COPY } from "@/components/finishing/finishing-copy";
import { chosenLogo, type FinishingBrand, type FinishingValue } from "@/components/finishing/finishing-value";
import { PicturePreview } from "@/components/finishing/picture-preview";
import { OpeningFrames } from "@/components/video-generation/opening-frames";
import { RoundSource } from "@/components/video-generation/round-source";
import type { StoryboardRunView } from "@/components/video-generation/round-view";
import { ScriptSheet } from "@/components/video-generation/script-sheet";
import type { StoryboardRound } from "@/components/video-generation/use-storyboard-round";
import type { Locale } from "@/i18n/config";
import type { CreationContent } from "@/lib/create/creation-request";
import type { DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import { cn } from "@/lib/utils";

/// 开场画面是这一步要定的事：宽屏上它那一栏跟着窗口长，两张画面连同下面的按钮都留在最底下那一条上面。
/// 竖的两张并排，窗口每高 8 份它宽 9 份；方的并排；横的一张在上一张在下
const FRAMES_COLUMN: Record<string, string> = {
  "9:16": "xl:grid-cols-[minmax(0,1fr)_minmax(24rem,min(34rem,calc((100svh-27rem)*9/8_+_0.75rem)))]",
  "1:1": "xl:grid-cols-[minmax(0,1fr)_minmax(24rem,min(34rem,calc((100svh-27rem)*2_+_0.75rem)))]",
  "16:9": "xl:grid-cols-[minmax(0,1fr)_minmax(16rem,min(24rem,calc((100svh-24rem)*8/9)))]",
};

/**
 * 第二、三步：脚本领头，开场画面在它旁边（手机上跟在后面，她读脚本的时候画面还在画）；
 * 往下是「画面上加什么」，紧挨着最底下那条「生成视频」。
 */
export function StepScript({
  run,
  script,
  round,
  content,
  locale,
  locked,
  brands,
  shopName,
  chosenUrl,
  pressed,
  onFinishing,
  onRedraw,
  onChangeDescription,
  onKeepForLater,
  children,
}: {
  run: StoryboardRunView;
  script: DirectorScriptView;
  round: StoryboardRound;
  /** 这份脚本是照着什么写的，和现在定的几样 */
  content: CreationContent;
  locale: Locale;
  /** 正在提交 */
  locked: boolean;
  brands: readonly FinishingBrand[];
  shopName: string;
  /** 挑中的那张开场画面；还没挑 = null */
  chosenUrl: string | null;
  /** 按过「生成视频」、落款还差字 */
  pressed: boolean;
  onFinishing: (patch: Partial<FinishingValue>) => void;
  onRedraw: (frameId: string, wish?: string) => void;
  onChangeDescription: () => void;
  onKeepForLater: () => void;
  /** 最底下那一条和确认的弹窗 */
  children: ReactNode;
}) {
  const vertical = content.options.aspectRatio === "9:16";
  return (
    /// 滚到的、按 Tab 走到的东西都停在顶栏和底下那一条之间，不被它们盖住
    <div className="space-y-8 pb-40 sm:pb-28 squat:pb-0 [&_*]:scroll-mb-44 [&_*]:scroll-mt-20 squat:[&_*]:scroll-my-4" data-testid="create-script">
      <RoundSource
        photos={content.photos}
        prompt={content.prompt}
        options={content.options}
        spokenLanguage={content.spokenLanguage}
        locale={locale}
        disabled={locked}
        onChange={onChangeDescription}
        onKeep={onKeepForLater}
      />
      <div className={cn("grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-10", FRAMES_COLUMN[content.options.aspectRatio])}>
        <ScriptSheet script={script} lines={round.lines} locale={locale} editable={run.canEditLines === true} disabled={locked} />
        <div className="lg:sticky lg:top-20">
          <OpeningFrames
            run={run}
            locale={locale}
            locked={locked}
            busyFrameId={round.busyFrameId}
            pickedOrdinal={round.pickedOrdinal}
            onPick={round.pick}
            onRedraw={onRedraw}
          />
        </div>
      </div>
      <section aria-labelledby="create-finishing-title" className="x-panel p-5 sm:p-8" data-testid="create-finishing">
        <h2 id="create-finishing-title" className="text-title font-semibold text-foreground">{FINISHING_COPY[locale].title}</h2>
        <div className={cn("mt-5", FINISHING_BESIDE_PICTURE)}>
          <PicturePreview
            picture={chosenUrl}
            aspectRatio={content.options.aspectRatio}
            line={script.shots.flatMap((shot) => shot.lines)[0]?.text ?? null}
            spokenLanguage={content.spokenLanguage}
            value={content.options}
            logoUrl={chosenLogo(brands, content.options)?.url ?? null}
            locale={locale}
            className={PICTURE_BESIDE_FINISHING}
          />
          <Finishing
            value={content.options}
            onChange={onFinishing}
            locale={locale}
            spokenLanguage={content.spokenLanguage}
            vertical={vertical}
            brands={brands}
            shopName={shopName}
            scriptId={run.id}
            checked={pressed}
            disabled={locked}
          />
        </div>
      </section>
      {children}
    </div>
  );
}
