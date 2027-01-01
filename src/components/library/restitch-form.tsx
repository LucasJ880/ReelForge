"use client";

import { useState } from "react";
import { Captions, Loader2, Music2, Stamp } from "lucide-react";
import { LogoThumb } from "@/components/brand/logo-thumb";
import { UnshownText } from "@/components/brand/unshown-text";
import { Button } from "@/components/ui/button";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import {
  CAPTION_STYLE_OPTIONS,
  captionStyleSelectValue,
} from "@/components/video-generation/audio-caption-controls";
import type { Locale } from "@/i18n/config";
import { formatNumber } from "@/i18n/format";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import { signoffTextProblem } from "@/lib/video-generation/brand-signoff";
import type {
  BgmTrackId,
  CaptionPosition,
  CaptionSettings,
  CaptionStyle,
} from "@/types/video-generation";
import { BgmPicker } from "@/components/video-generation/bgm-picker";

/**
 * 成品库详情 · P05-B 只重拼：READY 成片换字幕样式 / 位置 / BGM / 右上角 Logo / 片尾落款。
 *
 * 复用 AudioCaptionControls 的字幕样式 / 位置 / BGM 子集（同一份选项与样式类），不放口播：
 * 改口播稿要重新生成，不是重拼。提交到 render-retry 的 { restitch } 分支，零生成计费；
 * 服务端限流 action "restitch"；合成没成会自动回滚到旧成片。
 * 新的一版在做的时候表单留在原处、只是锁住：商家按下去的地方就写着做到哪一步了，页面也不往上跳。
 */
export interface RestitchDefaults {
  captions: CaptionSettings;
  bgm: { trackId: BgmTrackId; volume: number };
  /** 这条片自带出片模型原生配的音乐（导演线路）：不摆曲库，再加一首会和它叠在一起 */
  nativeMusic?: boolean;
  /** 这条成片现在的片尾落款；没设过 = null */
  signoff?: { enabled: boolean; brandName: string; cta?: string | null; logo?: boolean } | null;
  /** 右上角现在挂没挂 Logo */
  cornerLogo?: boolean;
}

export type SignoffCopy = {
  title: string;
  hint: string;
  brandLabel: string;
  brandPlaceholder: string;
  ctaLabel: string;
  ctaPlaceholder: string;
  brandRequired: string;
  brandTooLong: string;
  ctaTooLong: string;
  /** 「在品牌名上方带上 Logo」；{name} = 品牌包的名字 */
  logoToggle: string;
  logoHint: string;
};

/// 与创作页的缺省配乐音量一致（streamlined-video-studio 的 bgmVolume: 0.2）
const DEFAULT_BGM_VOLUME = 0.2;

const SELECT_CLASS =
  "mt-2 h-(--control-height) w-full rounded-(--radius-md) x-well border-input px-3 text-body text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50";

const LABELS: Record<Locale, {
  captions: string;
  style: string;
  position: string;
  positions: Record<CaptionPosition, string>;
  nativeMusic: string;
  music: string;
  volume: string;
  cornerLogo: string;
}> = {
  "zh-CN": {
    captions: "字幕",
    style: "字幕样式",
    position: "字幕位置",
    positions: { bottom: "底部", center: "居中", top: "顶部" },
    nativeMusic: "这条片的配乐是随画面一起配好的，这里不用另选。",
    music: "背景音乐",
    volume: "音乐音量",
    cornerLogo: "右上角挂 Logo",
  },
  "en-US": {
    captions: "Captions",
    style: "Style",
    position: "Position",
    positions: { bottom: "Bottom", center: "Centre", top: "Top" },
    nativeMusic: "This video's music was made together with the footage, so there is no track to pick here.",
    music: "Background music",
    volume: "Music volume",
    cornerLogo: "Logo in the top-right corner",
  },
  "fr-CA": {
    captions: "Sous-titres",
    style: "Style",
    position: "Position",
    positions: { bottom: "En bas", center: "Au centre", top: "En haut" },
    nativeMusic: "La musique de cette vidéo a été créée en même temps que les images; il n'y a donc pas de piste à choisir ici.",
    music: "Musique de fond",
    volume: "Volume de la musique",
    cornerLogo: "Logo dans le coin supérieur droit",
  },
};

export function RestitchForm({
  briefId,
  locale,
  defaults,
  branded = false,
  signoffSuggestion = null,
  signoffCopy,
  videoUrl,
  updating,
  changeFailed,
  copy,
}: {
  briefId: string;
  locale: Locale;
  defaults: RestitchDefaults;
  /** 现在放着的那一版；换上新的一版，地址就变 */
  videoUrl: string;
  /** 新的一版正在做 */
  updating: boolean;
  /** 刚才那次没做成，已经退回原来的一版 */
  changeFailed: boolean;
  /** 已有品牌封装成片：提示换完要重新封装（服务端会清空旧封装） */
  branded?: boolean;
  /** 第一次勾选落款时预填的品牌名 / 行动指引：商家自己工作区的默认品牌包（不取全局包）；商家可以改 */
  signoffSuggestion?: { brandName: string; cta: string | null; packageName?: string; logoUrl?: string | null } | null;
  signoffCopy: SignoffCopy;
  copy: {
    title: string;
    hint: string;
    submit: string;
    submitting: string;
    updating: string;
    started: string;
    done: string;
    watch: string;
    failed: string;
    changeFailed: string;
    repackageHint: string;
  };
}) {
  const { refreshPage, refreshing } = usePageRefresh();
  const labels = LABELS[locale];
  const [submitting, setSubmitting] = useState(false);
  /// 没交出去的原因
  const [fault, setFault] = useState<string | null>(null);
  /// 这一次更新：从哪一版开始的，页面看没看到它在做
  const [update, setUpdate] = useState(updating ? { from: videoUrl, seen: true } : null);
  if (updating && !update?.seen) {
    setUpdate({ from: update?.from ?? videoUrl, seen: true });
    setFault(null);
  }
  const replaced = update !== null && !submitting && !updating && videoUrl !== update.from;
  const waiting = update !== null && !submitting && !replaced && (updating || !update.seen);
  /// 做过、没换上、也没说没成 = 自己取消的：不用再说一遍
  const undone = update !== null && !submitting && !replaced && !waiting && changeFailed;
  const locked = submitting || updating;
  const [captionsEnabled, setCaptionsEnabled] = useState(defaults.captions.enabled);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(defaults.captions.style);
  const [captionPosition, setCaptionPosition] = useState<CaptionPosition>(defaults.captions.position);
  const [bgmTrackId, setBgmTrackId] = useState<BgmTrackId>(defaults.bgm.trackId);
  const [bgmVolume, setBgmVolume] = useState(defaults.bgm.volume);
  /// 片尾落款：默认不带；勾上才出现两个输入框，预填这条成片上次用的，其次是自己的默认品牌包
  const savedSignoff = defaults.signoff ?? null;
  const [signoffEnabled, setSignoffEnabled] = useState(Boolean(savedSignoff?.enabled));
  const [signoffBrand, setSignoffBrand] = useState(savedSignoff?.brandName || signoffSuggestion?.brandName || "");
  const [signoffCta, setSignoffCta] = useState(savedSignoff?.cta ?? signoffSuggestion?.cta ?? "");
  /// Logo：只有自己的品牌包里有 Logo 才给这个选项；用哪张图由服务端按账号取，这里只传一个开关
  const logoAvailable = Boolean(signoffSuggestion?.logoUrl);
  const [signoffLogo, setSignoffLogo] = useState(Boolean(savedSignoff?.logo) && logoAvailable);
  const [cornerLogo, setCornerLogo] = useState(Boolean(defaults.cornerLogo));
  const signoffEffect = (enabled: boolean, brand: string, cta: string | null | undefined, logo: boolean) =>
    enabled && brand.trim() ? `${brand.trim()}\n${cta?.trim() ?? ""}\n${logo ? "logo" : ""}` : "off";
  const signoffChanged =
    signoffEffect(signoffEnabled, signoffBrand, signoffCta, signoffLogo) !==
    signoffEffect(Boolean(savedSignoff?.enabled), savedSignoff?.brandName ?? "", savedSignoff?.cta, Boolean(savedSignoff?.logo));
  /// 品牌页存的名字和行动指引可以比落款放得下的长：预填进来就标出来，写在是哪一栏旁边
  const signoffProblem = signoffEnabled ? signoffTextProblem(signoffBrand, signoffCta) : null;
  const signoffInvalid = signoffProblem !== null;
  const brandProblem =
    signoffProblem === "brand_missing" ? signoffCopy.brandRequired : signoffProblem === "brand_too_long" ? signoffCopy.brandTooLong : null;
  const ctaProblem = signoffProblem === "cta_too_long" ? signoffCopy.ctaTooLong : null;

  const unchanged =
    captionsEnabled === defaults.captions.enabled &&
    captionStyle === defaults.captions.style &&
    captionPosition === defaults.captions.position &&
    bgmTrackId === defaults.bgm.trackId &&
    bgmVolume === defaults.bgm.volume &&
    cornerLogo === Boolean(defaults.cornerLogo) &&
    !signoffChanged;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unchanged || locked || signoffInvalid) return;
    setSubmitting(true);
    setFault(null);
    try {
      const response = await fetch(`/api/briefs/${briefId}/render-retry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          restitch: {
            captions: {
              ...defaults.captions,
              enabled: captionsEnabled,
              style: captionStyle,
              position: captionPosition,
            },
            bgm: { trackId: bgmTrackId, volume: bgmTrackId === "none" ? 0 : bgmVolume },
            cornerLogo,
            /// 落款有变化才带上（没动过的老成片不平白多一个键）
            ...(signoffChanged
              ? {
                  signoff: {
                    enabled: signoffEnabled,
                    brandName: signoffBrand.trim(),
                    cta: signoffCta.trim() || null,
                    ...(signoffLogo && logoAvailable ? { logo: true } : {}),
                  },
                }
              : {}),
          },
        }),
      });
      if (!response.ok) {
        setFault(customerErrorText(await response.json().catch(() => null), locale, copy.failed));
        return;
      }
      setUpdate({ from: videoUrl, seen: false });
      requestPulseRefresh();
      refreshPage();
    } catch (error) {
      setFault(customerExceptionText(error, locale, copy.failed));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      data-testid="restitch-form"
      aria-label={copy.title}
      className="flex min-w-0 flex-col gap-3 border-t border-border pt-4"
    >
      <div>
        <p className="flex items-center gap-2 text-body font-semibold text-foreground">
          <Captions className="size-4 text-muted-foreground" aria-hidden />
          {copy.title}
        </p>
        <p className="mt-1 text-pretty text-meta text-muted-foreground">{copy.hint}</p>
        {branded ? <p className="mt-1 text-meta text-muted-foreground">{copy.repackageHint}</p> : null}
      </div>

      <label className="flex min-h-(--control-height) cursor-pointer items-center justify-between gap-4 text-body text-foreground">
        {labels.captions}
        <input
          type="checkbox"
          checked={captionsEnabled}
          disabled={locked}
          className="size-4 accent-primary"
          onChange={(event) => setCaptionsEnabled(event.target.checked)}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-meta font-medium text-muted-foreground">
          {labels.style}
          <select
            value={captionStyleSelectValue(captionStyle)}
            disabled={locked || !captionsEnabled}
            className={SELECT_CLASS}
            onChange={(event) => setCaptionStyle(event.target.value as CaptionStyle)}
          >
            {CAPTION_STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.name[locale]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-meta font-medium text-muted-foreground">
          {labels.position}
          <select
            value={captionPosition}
            disabled={locked || !captionsEnabled}
            className={SELECT_CLASS}
            onChange={(event) => setCaptionPosition(event.target.value as CaptionPosition)}
          >
            <option value="bottom">{labels.positions.bottom}</option>
            <option value="center">{labels.positions.center}</option>
            <option value="top">{labels.positions.top}</option>
          </select>
        </label>
      </div>

      {defaults.nativeMusic ? (
        <p className="flex items-start gap-2 text-meta text-muted-foreground" data-testid="restitch-native-music">
          <Music2 className="mt-0.5 size-4 shrink-0 text-tertiary" aria-hidden />
          <span className="text-pretty">{labels.nativeMusic}</span>
        </p>
      ) : (
        <>
        <div className="block text-meta font-medium text-muted-foreground">
          <label htmlFor="restitch-bgm-track" className="flex items-center gap-2">
            <Music2 className="size-4" aria-hidden />
            {labels.music}
          </label>
          <BgmPicker
            id="restitch-bgm-track"
            value={bgmTrackId}
            disabled={locked}
            locale={locale}
            selectClassName={SELECT_CLASS}
            onChange={(next) => {
              setBgmTrackId(next);
              /// 原来没配乐的成片音量存的是 0：选了曲子却停在 0% 等于没加。给一个听得见又不抢口播的起始音量
              if (next !== "none" && bgmVolume === 0) setBgmVolume(DEFAULT_BGM_VOLUME);
            }}
          />
        </div>
        <label className="block text-meta font-medium text-muted-foreground">
          <span className="flex justify-between">
            <span>{labels.volume}</span>
            <span className="font-mono tabular-nums">{formatNumber(locale, bgmVolume, { style: "percent" })}</span>
          </span>
          <input
            type="range"
            min="0"
            max="0.35"
            step="0.01"
            value={bgmVolume}
            disabled={locked || bgmTrackId === "none"}
            className="mt-2 w-full accent-primary disabled:opacity-50"
            onChange={(event) => setBgmVolume(Number(event.target.value))}
          />
        </label>
        </>
      )}

      {logoAvailable ? (
        <label
          className="flex min-h-(--control-height) cursor-pointer items-center justify-between gap-4 border-t border-border pt-3 text-body text-foreground"
          data-testid="restitch-corner-logo"
        >
          <span className="flex min-w-0 items-center gap-3">
            <LogoThumb url={signoffSuggestion?.logoUrl ?? ""} />
            {labels.cornerLogo}
          </span>
          <input
            type="checkbox"
            checked={cornerLogo}
            disabled={locked}
            className="size-4 shrink-0 accent-primary"
            onChange={(event) => setCornerLogo(event.target.checked)}
          />
        </label>
      ) : null}

      {/* 片尾落款：最后两秒在画面上压品牌名 + 行动指引；每条片子单独勾，默认不带 */}
      <div className="flex min-w-0 flex-col gap-3 border-t border-border pt-3" data-testid="restitch-signoff">
        <label className="flex min-h-(--control-height) cursor-pointer items-center justify-between gap-4 text-body text-foreground">
          <span className="flex items-center gap-2">
            <Stamp className="size-4 text-muted-foreground" aria-hidden />
            {signoffCopy.title}
          </span>
          <input
            type="checkbox"
            checked={signoffEnabled}
            disabled={locked}
            className="size-4 accent-primary"
            onChange={(event) => setSignoffEnabled(event.target.checked)}
          />
        </label>
        <p className="text-pretty text-meta text-muted-foreground">{signoffCopy.hint}</p>
        {signoffEnabled ? (
          <>
            <label className="block text-meta font-medium text-muted-foreground">
              {signoffCopy.brandLabel}
              <input
                type="text"
                value={signoffBrand}
                disabled={locked}
                placeholder={signoffCopy.brandPlaceholder}
                aria-invalid={brandProblem !== null}
                aria-describedby={brandProblem ? "restitch-signoff-brand-problem" : undefined}
                className={SELECT_CLASS}
                onChange={(event) => setSignoffBrand(event.target.value)}
              />
              <UnshownText text={signoffBrand} locale={locale} />
              {brandProblem ? (
                <span id="restitch-signoff-brand-problem" role="alert" className="mt-1.5 block text-pretty font-normal text-danger">{brandProblem}</span>
              ) : null}
            </label>
            <label className="block text-meta font-medium text-muted-foreground">
              {signoffCopy.ctaLabel}
              <input
                type="text"
                value={signoffCta}
                disabled={locked}
                placeholder={signoffCopy.ctaPlaceholder}
                aria-invalid={ctaProblem !== null}
                aria-describedby={ctaProblem ? "restitch-signoff-cta-problem" : undefined}
                className={SELECT_CLASS}
                onChange={(event) => setSignoffCta(event.target.value)}
              />
              <UnshownText text={signoffCta} locale={locale} />
              {ctaProblem ? (
                <span id="restitch-signoff-cta-problem" role="alert" className="mt-1.5 block text-pretty font-normal text-danger">{ctaProblem}</span>
              ) : null}
            </label>
            {logoAvailable ? (
              <label className="flex cursor-pointer items-start justify-between gap-4 text-meta text-muted-foreground" data-testid="restitch-signoff-logo">
                <span className="flex min-w-0 items-center gap-3">
                  {/* 预览用的就是合成时会取的那张：商家自己默认品牌包的 Logo */}
                  <LogoThumb url={signoffSuggestion?.logoUrl ?? ""} />
                  <span className="min-w-0">
                    <span className="block text-body text-foreground">
                      {signoffCopy.logoToggle.replace("{name}", signoffSuggestion?.packageName ?? "")}
                    </span>
                    <span className="block">{signoffCopy.logoHint}</span>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={signoffLogo}
                  disabled={locked}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  onChange={(event) => setSignoffLogo(event.target.checked)}
                />
              </label>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={!locked && (unchanged || signoffInvalid)} busy={locked || refreshing}>
          {locked ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {submitting ? copy.submitting : updating ? copy.updating : copy.submit}
        </Button>
        <span role="status" className="text-pretty text-meta text-muted-foreground">
          {waiting ? copy.started : null}
          {replaced ? (
            <>
              {copy.done}{" "}
              <a href="#film" className="rounded-(--radius-sm) text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {copy.watch}
              </a>
            </>
          ) : null}
        </span>
        {fault || undone ? <span role="alert" className="text-pretty text-meta text-danger">{fault ?? copy.changeFailed}</span> : null}
      </div>
    </form>
  );
}
