"use client";

import { useId, useState } from "react";
import { Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Locale } from "@/i18n/config";
import { formatNumber, plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { VOICEOVER_SCRIPT_MAX, type CreateOptions } from "@/lib/create/create-draft";
import { applyProductSize, detectProductSize, PRODUCT_SIZE_MAX, SIZE_LANGUAGE, stripProductSize } from "@/lib/create/product-size";
import { cn } from "@/lib/utils";
import { DIRECTOR_DESCRIPTION_MAX, DIRECTOR_DESCRIPTION_MIN } from "@/lib/video-generation/director-line-policy";
import {
  SPOKEN_LANGUAGE_PROFILES,
  spokenLength,
  spokenLineFit,
  spokenUnitLimit,
  type SpokenLanguage,
} from "@/lib/video-generation/spoken-language";

/** 大按钮差描述、口播稿太长时把焦点带到这两格 */
export const DESCRIPTION_ID = "create-description";
export const OWN_LINES_ID = "create-own-lines";
/// 快写满了才报字数：几句话就够的地方，一直摆着「0 / 4000」像是要人写一篇作文
const COUNT_FROM = 0.8;

interface DescriptionCopy {
  label: string;
  placeholder: string;
  missing: string;
  write: string;
  polish: string;
  writing: string;
  rewritten: string;
  putBack: string;
  tooLong: string;
  size: string;
  sizeLabel: string;
  sizePlaceholder: string;
  sizeHint: string;
  sizeLater: string;
  ownLines: string;
  ownLinesLabel: string;
  ownLinesPlaceholder: string;
  ownLinesTooLong: string;
  length: Record<"word" | "character", PluralForms>;
  fits: Record<"ok" | "tight" | "too_long", string>;
}

const COPY: Record<Locale, DescriptionCopy> = {
  "en-US": {
    label: "Describe your product",
    placeholder: "Muslin baby bibs, three in a pack. Feeding time always ends up on the shirt; with the bib on, the puree lands on the bib and the shirt stays clean. $18.",
    missing: "Tell us a bit more: a few words about your product and who uses it.",
    write: "Write it for me",
    polish: "Polish my words",
    writing: "Writing…",
    rewritten: "Rewritten from your words.",
    putBack: "Put mine back",
    tooLong: "That’s {over} too many: {max} characters at most. Nothing was cut. A few sentences about the product work better than a pasted page.",
    size: "Add the real size",
    sizeLabel: "Real size",
    sizePlaceholder: "8 cm across, fits in one hand",
    sizeHint: "Keeps your product the same size from shot to shot.",
    sizeLater: "Write the description first.",
    ownLines: "I have my own lines",
    ownLinesLabel: "Your own spoken lines",
    ownLinesPlaceholder: "What should be said in the video, in the order you want it.",
    ownLinesTooLong: "That’s {over} too many: {max} characters at most. Nothing was cut.",
    length: { word: { one: "{n} word", other: "{n} words" }, character: { one: "{n} character", other: "{n} characters" } },
    fits: {
      ok: "{length}. That fits in {sec} seconds.",
      tight: "{length}. A little long for {sec} seconds, so it will sound rushed.",
      too_long: "{length}. Too long for {sec} seconds: the AI director will shorten it to about {limit}. You can change every line afterwards.",
    },
  },
  "fr-CA": {
    label: "Décrivez votre produit",
    placeholder: "Bavoirs en mousseline pour bébé, paquet de trois. Au repas, tout finit sur le chandail. Le bavoir attrape la purée, et le chandail reste propre. 18\u00a0$.",
    missing: "Dites-en un peu plus\u00a0: quelques mots sur votre produit et sur les gens qui s’en servent.",
    write: "Rédiger avec l’IA",
    polish: "Améliorer mon texte",
    writing: "Rédaction…",
    rewritten: "Réécrit à partir de vos mots.",
    putBack: "Remettre mon texte",
    tooLong: "Il y a {over} de trop\u00a0: {max}\u00a0caractères au plus. Rien n’a été coupé. Quelques phrases sur le produit donnent un meilleur résultat qu’une page collée.",
    size: "Ajouter les vraies dimensions",
    sizeLabel: "Dimensions réelles",
    sizePlaceholder: "8\u00a0cm de diamètre, tient dans la main",
    sizeHint: "Votre produit garde ainsi la même taille d’un plan à l’autre.",
    sizeLater: "Écrivez d’abord la description.",
    ownLines: "J’ai mon propre texte",
    ownLinesLabel: "Votre propre narration",
    ownLinesPlaceholder: "Ce qui doit être dit dans la vidéo, dans l’ordre voulu.",
    ownLinesTooLong: "Il y a {over} de trop\u00a0: {max}\u00a0caractères au plus. Rien n’a été coupé.",
    length: { word: { one: "{n}\u00a0mot", other: "{n}\u00a0mots" }, character: { one: "{n}\u00a0caractère", other: "{n}\u00a0caractères" } },
    fits: {
      ok: "{length}. Bonne longueur pour {sec}\u00a0secondes.",
      tight: "{length}. Un peu long pour {sec}\u00a0secondes; la narration semblera précipitée.",
      too_long: "{length}. Trop long pour {sec}\u00a0secondes\u00a0: le réalisateur IA le ramènera à environ {limit}. Vous pourrez modifier chaque réplique ensuite.",
    },
  },
  "zh-CN": {
    label: "说说你的商品",
    placeholder: "婴儿纱布口水巾，三条一包。宝宝吃辅食总漏一身，戴上它，米糊落在口水巾上，衣服干干净净。18 加元。",
    missing: "再多写几个字：这是什么、谁在用。",
    write: "帮我写",
    polish: "帮我润色",
    writing: "正在写…",
    rewritten: "照着你的话改写过了。",
    putBack: "换回我写的",
    tooLong: "多了 {over}：最多 {max} 个字。一个字都没删。写几句商品的事就够，比贴一整页好。",
    size: "加上实际大小",
    sizeLabel: "实际大小",
    sizePlaceholder: "直径约 8 厘米，一只手能握住",
    sizeHint: "写上它，商品在画面里不容易忽大忽小。",
    sizeLater: "先写好上面的描述。",
    ownLines: "我有自己的口播稿",
    ownLinesLabel: "你自己的口播稿",
    ownLinesPlaceholder: "片子里要说的话，按你想要的顺序写。",
    ownLinesTooLong: "多了 {over}：最多 {max} 个字。一个字都没删。",
    length: { word: { other: "{n} 个词" }, character: { other: "{n} 个字" } },
    fits: {
      ok: "{length}，{sec} 秒说得完。",
      tight: "{length}，{sec} 秒有点赶，语速会偏快。",
      too_long: "{length}，{sec} 秒说不完：AI 导演会缩到大约 {limit}，写好之后每一句都能改。",
    },
  },
};

const OPENER =
  "min-h-11 rounded-(--radius-sm) text-meta text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 md:min-h-9";

/**
 * 描述：这一页最大的一格。不想写就让 AI 看着照片起草；照着商家的话改写之后，下面留一句「换回我写的」，到他再动一个字为止。
 * 下面两个不起眼的入口：商品的实际大小、自己的口播稿。贴进来的字再长也不截，只说多了多少。
 */
export function DescriptionField({
  value,
  options,
  spokenLanguage,
  locale,
  locked,
  drafting,
  rewritten,
  missing,
  onChange,
  onChoose,
  onDraft,
  onSubmit,
  onPutBack,
}: {
  value: string;
  options: Pick<CreateOptions, "voiceoverScript" | "durationSec">;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  locked: boolean;
  /** AI 正在写：输入框先锁住，免得它写好之后盖掉刚敲的字 */
  drafting: boolean;
  /** AI 照着商家的话改写过，商家还没再动 */
  rewritten: boolean;
  /** 按了大按钮，差的正是描述 */
  missing: boolean;
  onChange: (value: string) => void;
  onChoose: (patch: Pick<CreateOptions, "voiceoverScript">) => void;
  onDraft: () => void;
  /** 在描述框里按了 Ctrl / ⌘ + 回车：和按「写脚本」一样 */
  onSubmit: () => void;
  onPutBack: () => void;
}) {
  const copy = COPY[locale];
  const noteId = `${DESCRIPTION_ID}-note`;
  const sizeId = useId();
  const size = detectProductSize(value);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [linesOpen, setLinesOpen] = useState(false);
  const showSize = sizeOpen || size !== null;
  const showLines = linesOpen || options.voiceoverScript !== "";
  const described = stripProductSize(value).length >= DIRECTOR_DESCRIPTION_MIN;
  const over = value.length - DIRECTOR_DESCRIPTION_MAX;
  const characters = (count: number) => plural(locale, count, copy.length.character);

  return (
    <section aria-labelledby={`${DESCRIPTION_ID}-label`} className="space-y-2">
      <label id={`${DESCRIPTION_ID}-label`} htmlFor={DESCRIPTION_ID} className="block text-subhead font-semibold text-foreground">{copy.label}</label>
      <Textarea
        id={DESCRIPTION_ID}
        value={value}
        rows={5}
        onKeyDown={(event) => {
          /// Ctrl / ⌘ + 回车 = 按「写脚本」；输入法正在选字时不算
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSubmit();
          }
        }}
        disabled={locked || drafting}
        aria-invalid={missing || over > 0}
        aria-describedby={missing || over > 0 ? noteId : undefined}
        placeholder={copy.placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="max-h-96 min-h-36 rounded-(--radius-lg) px-4 py-3 leading-relaxed"
      />
      <div className="min-h-[1lh] text-pretty text-meta">
          {over > 0 ? (
            <p id={noteId} role="alert" className="text-danger" data-testid="description-too-long">
              {interpolate(copy.tooLong, { over: characters(over), max: formatNumber(locale, DIRECTOR_DESCRIPTION_MAX) })}
            </p>
          ) : missing ? (
            <p id={noteId} role="alert" className="text-danger">{copy.missing}</p>
          ) : rewritten ? (
            <p className="text-muted-foreground" data-testid="description-rewritten">
              {copy.rewritten}{" "}
              <button type="button" onClick={onPutBack} className={OPENER}>{copy.putBack}</button>
            </p>
          ) : value.length >= DIRECTOR_DESCRIPTION_MAX * COUNT_FROM ? (
            <p className="tabular-nums text-muted-foreground">
              {formatNumber(locale, value.length)} / {formatNumber(locale, DIRECTOR_DESCRIPTION_MAX)}
            </p>
          ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <div className="flex flex-wrap gap-x-5">
          {showSize ? null : (
            <button type="button" disabled={locked} onClick={() => setSizeOpen(true)} className={OPENER} data-testid="open-size">{copy.size}</button>
          )}
          {showLines ? null : (
            <button type="button" disabled={locked} onClick={() => setLinesOpen(true)} className={OPENER} data-testid="open-own-lines">{copy.ownLines}</button>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={locked}
          busy={drafting}
          onClick={onDraft}
          data-testid="prompt-draft"
          className="[&_svg]:text-iris"
        >
          {drafting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <PenLine aria-hidden />}
          {drafting ? copy.writing : value.trim() ? copy.polish : copy.write}
        </Button>
      </div>

      {showSize ? (
        <div className="space-y-1.5">
          <label htmlFor={sizeId} className="block text-meta font-medium text-muted-foreground">{copy.sizeLabel}</label>
          <Input
            id={sizeId}
            type="text"
            autoFocus={sizeOpen && size === null}
            value={size ?? ""}
            maxLength={PRODUCT_SIZE_MAX}
            placeholder={copy.sizePlaceholder}
            /// 尺寸是描述最后的一行：描述还空着就没有地方加
            disabled={locked || !described}
            aria-describedby={`${sizeId}-hint`}
            onChange={(event) => onChange(applyProductSize(value, event.target.value, SIZE_LANGUAGE[spokenLanguage]))}
          />
          <p id={`${sizeId}-hint`} className="text-pretty text-meta text-muted-foreground">{described ? copy.sizeHint : copy.sizeLater}</p>
        </div>
      ) : null}

      {showLines ? (
        <OwnLines
          value={options.voiceoverScript}
          seconds={options.durationSec}
          spokenLanguage={spokenLanguage}
          locale={locale}
          disabled={locked}
          autoFocus={linesOpen && options.voiceoverScript === ""}
          onChange={(voiceoverScript) => onChoose({ voiceoverScript })}
        />
      ) : null}
    </section>
  );
}

/** 商家自己的口播稿：边写边说这条片的时长里说不说得完，按选定的台词语言数（和脚本同一把尺）。 */
function OwnLines({
  value,
  seconds,
  spokenLanguage,
  locale,
  disabled,
  autoFocus,
  onChange,
}: {
  value: string;
  seconds: number;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled: boolean;
  autoFocus: boolean;
  onChange: (value: string) => void;
}) {
  const copy = COPY[locale];
  const hintId = `${OWN_LINES_ID}-hint`;
  const fit = spokenLineFit(value, spokenLanguage, seconds);
  const unit = copy.length[SPOKEN_LANGUAGE_PROFILES[spokenLanguage].unit];
  const length = (units: number) => plural(locale, units, unit);
  const over = value.length - VOICEOVER_SCRIPT_MAX;
  return (
    <div className="space-y-1.5" data-testid="own-lines">
      <label htmlFor={OWN_LINES_ID} className="block text-meta font-medium text-muted-foreground">{copy.ownLinesLabel}</label>
      <Textarea
        id={OWN_LINES_ID}
        value={value}
        rows={3}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={copy.ownLinesPlaceholder}
        /// 太长只是提醒（AI 导演会缩短）；真不收的只有超过字符上限
        aria-invalid={over > 0}
        aria-describedby={value.trim() ? hintId : undefined}
        className="min-h-20"
        onChange={(event) => onChange(event.target.value)}
      />
      {over > 0 ? (
        <p id={hintId} role="alert" className="text-pretty text-meta text-danger">
          {interpolate(copy.ownLinesTooLong, {
            over: plural(locale, over, copy.length.character),
            max: formatNumber(locale, VOICEOVER_SCRIPT_MAX),
          })}
        </p>
      ) : value.trim() ? (
        <p
          id={hintId}
          data-fit={fit}
          data-testid="own-lines-fit"
          className={cn("text-pretty text-meta tabular-nums", fit === "ok" ? "text-muted-foreground" : "text-gold")}
        >
          {interpolate(copy.fits[fit], {
            length: length(spokenLength(value, spokenLanguage).units),
            sec: seconds,
            limit: length(spokenUnitLimit(spokenLanguage, seconds)),
          })}
        </p>
      ) : null}
    </div>
  );
}
