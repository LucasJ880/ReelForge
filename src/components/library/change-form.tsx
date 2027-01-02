"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { Finishing, FINISHING_BESIDE_PICTURE, FINISHING_BRAND_NAME_ID, FINISHING_CTA_ID, PICTURE_BESIDE_FINISHING } from "@/components/finishing/finishing";
import { chosenLogo, finishingProblem, type FinishingBrand, type FinishingValue } from "@/components/finishing/finishing-value";
import { PicturePreview } from "@/components/finishing/picture-preview";
import { Button } from "@/components/ui/button";
import { reveal } from "@/components/ui/reveal";
import { BgmPicker } from "@/components/video-generation/bgm-picker";
import type { Locale } from "@/i18n/config";
import { formatNumber, sentenceGap } from "@/i18n/format";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { BgmTrackId, CaptionSettings } from "@/types/video-generation";

export interface ChangeDefaults {
  captions: CaptionSettings;
  bgm: { trackId: BgmTrackId; volume: number };
  /** 这条片自带出片模型原生配的音乐：不摆曲库，再加一首会和它叠在一起 */
  nativeMusic?: boolean;
  /** 这条成片现在的片尾落款；没设过 = null */
  signoff?: { enabled: boolean; brandName: string; cta?: string | null; logo?: boolean } | null;
  cornerLogo?: boolean;
  /** 这条片点名用的那张 Logo；旧片没有，用的是默认品牌的 */
  logoAssetId?: string | null;
}

const DEFAULT_BGM_VOLUME = 0.2;

const MUSIC: Record<Locale, { music: string; volume: string }> = {
  "en-US": { music: "Background music", volume: "Music volume" },
  "fr-CA": { music: "Musique de fond", volume: "Volume de la musique" },
  "zh-CN": { music: "背景音乐", volume: "音乐音量" },
};

function startingValue(defaults: ChangeDefaults, brands: readonly FinishingBrand[], aiLabelInFile: boolean): FinishingValue {
  const signoff = defaults.signoff ?? null;
  /// 这条片当初选的品牌：按快照里那张 Logo、再按落款的名字认
  const choice = { ...(defaults.logoAssetId ? { logoAssetId: defaults.logoAssetId } : {}), signoffBrand: signoff?.brandName ?? "" };
  const hasLogo = chosenLogo(brands, choice) !== null;
  return {
    ...choice,
    captionsEnabled: defaults.captions.enabled,
    captionStyle: defaults.captions.style,
    captionPosition: defaults.captions.position,
    cornerLogo: Boolean(defaults.cornerLogo) && hasLogo,
    signoffEnabled: Boolean(signoff?.enabled),
    signoffCta: signoff?.cta ?? "",
    signoffLogo: Boolean(signoff?.logo) && hasLogo,
    /// 做好之后这两样改不了，表单不问；带着「AI 生成」小字的片，预览里照样画出来
    aiLabel: aiLabelInFile,
    platform: null,
  };
}

/** 落款实际会变成什么样：关着的、名字空着的都算「没有」，免得没动过的老片平白多交一项。 */
function signoffEffect(value: Pick<FinishingValue, "signoffEnabled" | "signoffBrand" | "signoffCta" | "signoffLogo">): string {
  return value.signoffEnabled && value.signoffBrand.trim() ? `${value.signoffBrand.trim()}\n${value.signoffCta.trim()}\n${value.signoffLogo ? "logo" : ""}` : "off";
}

/** 这条片实际带着哪张 Logo（角上或片尾至少开着一处）；都没开、或者选定的品牌没有 Logo → null。换一个品牌算一处改动。 */
function carriedLogo(brands: readonly FinishingBrand[], value: FinishingValue): string | null {
  const carries = value.cornerLogo || (value.signoffEnabled && value.signoffLogo);
  return carries ? (chosenLogo(brands, value)?.assetId ?? null) : null;
}

/**
 * 成片页 · 换字幕、Logo、片尾落款：画面不重拍，只把压在画面上的几样换掉，不算条数。开关就是创作页开拍前的那一套（Finishing）。
 * 交到 render-retry 的 { restitch }；没合成成功会自己退回原来那一版。新的一版在做的时候表单留在原处、只是锁住，
 * 按钮旁边写着做到哪一步。按钮不发灰：没改东西、落款还差字，按下去都说差什么。
 */
export function ChangeForm({
  briefId,
  locale,
  defaults,
  spokenLanguage,
  brands,
  shopName,
  aiLabelInFile,
  picture,
  aspectRatio,
  firstLine,
  videoUrl,
  updating,
  remakingNote = null,
  changeFailed,
  copy,
}: {
  briefId: string;
  locale: Locale;
  defaults: ChangeDefaults;
  spokenLanguage: SpokenLanguage;
  brands: readonly FinishingBrand[];
  shopName: string;
  aiLabelInFile: boolean;
  /** 一张干净的画面（选定的开场画面）：预览画在它上面。成片的封面不行，上面已经带着旧字幕 */
  picture: string | null;
  aspectRatio: "9:16" | "16:9" | "1:1";
  /** 片里说的第一句：预览里的字幕写它 */
  firstLine: string | null;
  /** 现在放着的那一版；换上新的一版，地址就变 */
  videoUrl: string;
  /** 新的一版正在做 */
  updating: boolean;
  /** 另一栏里订的重拍正在做：这里的开关先锁住，说一句为什么；那不是这一栏订的改动，不说「已开始」 */
  remakingNote?: string | null;
  /** 刚才那次没做成，已经退回原来的一版 */
  changeFailed: boolean;
  copy: {
    submit: string;
    submitting: string;
    updating: string;
    started: string;
    done: string;
    watch: string;
    failed: string;
    changeFailed: string;
    nothingChanged: string;
  };
}) {
  const { refreshPage, refreshing } = usePageRefresh();
  const initial = startingValue(defaults, brands, aiLabelInFile);
  const [value, setValue] = useState(initial);
  const logo = chosenLogo(brands, value);
  const carried = carriedLogo(brands, value);
  const [bgmTrackId, setBgmTrackId] = useState<BgmTrackId>(defaults.bgm.trackId);
  const [bgmVolume, setBgmVolume] = useState(defaults.bgm.volume);
  const [submitting, setSubmitting] = useState(false);
  /// 按过按钮了：落款还差的字写出来
  const [pressed, setPressed] = useState(false);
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
  const locked = submitting || updating || remakingNote !== null;
  const signoffChanged = signoffEffect(value) !== signoffEffect(initial);
  const unchanged =
    value.captionsEnabled === initial.captionsEnabled &&
    value.captionStyle === initial.captionStyle &&
    value.captionPosition === initial.captionPosition &&
    value.cornerLogo === initial.cornerLogo &&
    carried === carriedLogo(brands, initial) &&
    bgmTrackId === defaults.bgm.trackId &&
    bgmVolume === defaults.bgm.volume &&
    !signoffChanged;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    setPressed(true);
    const problem = finishingProblem(value);
    if (problem) {
      reveal(problem === "signoff_cta" ? FINISHING_CTA_ID : FINISHING_BRAND_NAME_ID, { focus: true });
      return;
    }
    if (unchanged) {
      setFault(copy.nothingChanged);
      return;
    }
    setSubmitting(true);
    setFault(null);
    try {
      const response = await fetch(`/api/briefs/${briefId}/render-retry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          restitch: {
            captions: { ...defaults.captions, enabled: value.captionsEnabled, style: value.captionStyle, position: value.captionPosition },
            bgm: { trackId: bgmTrackId, volume: bgmTrackId === "none" ? 0 : bgmVolume },
            cornerLogo: value.cornerLogo && logo !== null,
            ...(carried ? { logoAssetId: carried } : {}),
            ...(signoffChanged
              ? {
                  signoff: {
                    enabled: value.signoffEnabled,
                    brandName: value.signoffBrand.trim(),
                    cta: value.signoffCta.trim() || null,
                    ...(value.signoffLogo && logo ? { logo: true } : {}),
                  },
                }
              : {}),
          },
        }),
      });
      if (!response.ok) {
        setFault(customerErrorText(await response.json().catch(() => null), locale, copy.failed));
        /// 这条片的状态和页面上看到的不一样了（别处已经换过、或者正在做）：替她把最新的拉回来，不叫她自己刷新
        if (response.status === 409) refreshPage();
        return;
      }
      setUpdate({ from: videoUrl, seen: false });
      setPressed(false);
      requestPulseRefresh();
      refreshPage();
    } catch (error) {
      setFault(customerExceptionText(error, locale, copy.failed));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate data-testid="restitch-form" className="flex min-w-0 flex-col gap-5">
      <div className={FINISHING_BESIDE_PICTURE}>
        <PicturePreview
          picture={picture}
          aspectRatio={aspectRatio}
          line={firstLine}
          spokenLanguage={spokenLanguage}
          value={value}
          logoUrl={logo?.url ?? null}
          locale={locale}
          className={PICTURE_BESIDE_FINISHING}
        />
        <div className="min-w-0">
          <Finishing
            value={value}
            onChange={(patch) => {
              setValue((current) => ({ ...current, ...patch }));
              setFault(null);
            }}
            locale={locale}
            spokenLanguage={spokenLanguage}
            /// 「发到哪里」是开拍前定的，做好之后不问
            vertical={false}
            brands={brands}
            shopName={shopName}
            aiLabel={aiLabelInFile ? "carried" : "absent"}
            checked={pressed}
            disabled={locked}
          />
          {defaults.nativeMusic ? null : (
            <div className="flex max-w-md flex-col gap-3 border-t border-border pt-4">
              <div className="text-meta font-medium text-muted-foreground">
                <label htmlFor="restitch-bgm-track">{MUSIC[locale].music}</label>
                <BgmPicker
                  id="restitch-bgm-track"
                  value={bgmTrackId}
                  disabled={locked}
                  locale={locale}
                  onChange={(next) => {
                    setBgmTrackId(next);
                    /// 原来没配乐的成片音量存的是 0：选了曲子却停在 0% 等于没加。给一个听得见又不抢口播的起始音量
                    if (next !== "none" && bgmVolume === 0) setBgmVolume(DEFAULT_BGM_VOLUME);
                  }}
                />
              </div>
              <label className="block text-meta font-medium text-muted-foreground">
                <span className="flex justify-between">
                  <span>{MUSIC[locale].volume}</span>
                  <span className="tabular-nums">{formatNumber(locale, bgmVolume, { style: "percent" })}</span>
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
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="submit" busy={locked || refreshing}>
          {locked ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {submitting ? copy.submitting : updating ? copy.updating : copy.submit}
        </Button>
        <span role="status" className="text-pretty text-meta text-muted-foreground">
          {waiting ? copy.started : remakingNote}
          {replaced ? (
            <>
              {copy.done}{sentenceGap(locale)}
              <a href="#film" className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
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
