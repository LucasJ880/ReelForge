"use client";

import { useLayoutEffect, useRef } from "react";
import { Check } from "lucide-react";
import { FINISHING_END_CARD_ID } from "@/components/finishing/finishing";
import { lineKey, type LineAt, type StoryboardRound } from "@/components/video-generation/use-storyboard-round";
import type { Locale } from "@/i18n/config";
import { plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { spokenLineProblem } from "@/lib/create/spoken-line";
import { cn } from "@/lib/utils";
import { spokenText } from "@/lib/video-generation/burned-text";
import type { DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import {
  SPOKEN_LANGUAGE_PROFILES,
  spokenLength,
  spokenLineFit,
  spokenUnitLimit,
  type SpokenLanguage,
} from "@/lib/video-generation/spoken-language";

/** 一句台词的输入框：大按钮差它时把焦点带过来 */
export const lineFieldId = (at: LineAt) => `create-line-${lineKey(at)}`;

interface ScriptCopy {
  title: string;
  hint: string;
  /** 台词不是界面这种语言时，在台词上面说一句 */
  spokenIn: Partial<Record<SpokenLanguage, string>>;
  /** 最后一句台词太长：{link} 换成去片尾落款的链接 */
  whereToBuy: string;
  endCard: string;
  scene: string;
  time: string;
  silent: string;
  field: string;
  room: string;
  saving: string;
  saved: string;
  verdict: Record<"ok" | "tight" | "too_long" | "empty", string>;
  count: string;
  price: string;
  length: Record<"word" | "character", PluralForms>;
}

const COPY: Record<Locale, ScriptCopy> = {
  "en-US": {
    title: "Script",
    hint: "Tap a line to change it. Each line is spoken and shown as a caption. What you see in a shot is set by the AI director; to change that, change the description.",
    spokenIn: { "fr-CA": "The lines are in French, like the voice-over.", "zh-CN": "The lines are in Mandarin, like the voice-over." },
    whereToBuy: "Where to buy fits better on the {link} below.",
    endCard: "end card",
    scene: "Scene: ",
    time: "{from}–{to} s",
    silent: "Nothing is said in this shot.",
    field: "Spoken line, shot {shot}",
    room: "up to {limit}",
    saving: "Saving…",
    saved: "Saved",
    verdict: {
      ok: "This fits.",
      tight: "A little long for this shot. It will sound rushed.",
      too_long: "Too long for this shot. It isn’t saved yet.",
      empty: "A line can’t be empty. It isn’t saved yet.",
    },
    count: "{count} of {limit}",
    price: "A price counts the way it is said aloud.",
    length: { word: { one: "{n} word", other: "{n} words" }, character: { one: "{n} character", other: "{n} characters" } },
  },
  "fr-CA": {
    title: "Scénario",
    hint: "Chaque réplique se modifie sur place. Elle est dite à voix haute et affichée en sous-titre. Ce qu’on voit dans un plan est décidé par le réalisateur IA; pour le changer, modifiez la description.",
    spokenIn: { "en-CA": "Les répliques sont en anglais, comme la narration.", "zh-CN": "Les répliques sont en mandarin, comme la narration." },
    whereToBuy: "L’endroit où acheter a mieux sa place sur la {link}, plus bas.",
    endCard: "carte de fin",
    scene: "Scène\u00a0: ",
    time: "{from}–{to}\u00a0s",
    silent: "Rien n’est dit dans ce plan.",
    field: "Réplique du plan {shot}",
    room: "{limit} au plus",
    saving: "Enregistrement…",
    saved: "Enregistré",
    verdict: {
      ok: "Bonne longueur.",
      tight: "Un peu long pour ce plan. La réplique semblera précipitée.",
      too_long: "Trop long pour ce plan. Ce n’est pas encore enregistré.",
      empty: "Une réplique ne peut pas être vide. Ce n’est pas encore enregistré.",
    },
    count: "{count} sur {limit}",
    price: "Un prix compte pour tous les mots qu’on prononce.",
    length: { word: { one: "{n}\u00a0mot", other: "{n}\u00a0mots" }, character: { one: "{n}\u00a0caractère", other: "{n}\u00a0caractères" } },
  },
  "zh-CN": {
    title: "脚本",
    hint: "点一句台词就能改。每一句都会念出来，也会做成字幕。每个镜头拍什么由 AI 导演定，想换拍法就改描述。",
    spokenIn: { "en-CA": "台词是英语的，念出来也是英语。", "fr-CA": "台词是法语的，念出来也是法语。" },
    whereToBuy: "去哪里买，写在下面的{link}上更合适。",
    endCard: "片尾落款",
    scene: "场景：",
    time: "{from}–{to} 秒",
    silent: "这个镜头没有台词。",
    field: "第 {shot} 个镜头的台词",
    room: "最多 {limit}",
    saving: "正在存…",
    saved: "存好了",
    verdict: {
      ok: "说得完。",
      tight: "这个镜头里有点赶，语速会偏快。",
      too_long: "这个镜头里说不完，还没存。",
      empty: "台词不能空着，还没存。",
    },
    count: "{count} / {limit}",
    price: "价钱按念出来的字数算。",
    length: { word: { other: "{n} 个词" }, character: { other: "{n} 个字" } },
  },
};

/**
 * 脚本这张纸：每个镜头几秒到几秒、看到什么（小字）、念什么（大字）。
 * 念的那一句本身就是输入框：点进去改，离开就存，Esc 放回原样；每一句一直都能改，直到开拍。
 */
export function ScriptSheet({
  script,
  lines,
  locale,
  editable,
  disabled,
}: {
  script: DirectorScriptView;
  lines: StoryboardRound["lines"];
  locale: Locale;
  /** 选定开场画面之前 */
  editable: boolean;
  /** 正在提交：格子还是格子、一个字都不挪，只是先不能改 */
  disabled: boolean;
}) {
  const copy = COPY[locale];
  const language = script.spokenLanguage;
  /// 最后一句台词常常想写去哪里买，可最后一个镜头只有两三秒
  const lastSpoken = script.shots.findLast((shot) => shot.lines.length > 0)?.index;
  const scene = script.scenario ? [script.scenario.who, script.scenario.where, script.scenario.moment].filter(Boolean).join("\u00a0· ") : "";
  return (
    <section aria-labelledby="create-script-title" data-testid="script-sheet" className="x-panel p-5 sm:p-8">
      <h2 id="create-script-title" tabIndex={-1} className="text-title font-semibold text-foreground outline-none">{copy.title}</h2>
      {scene ? <p className="mt-1 max-w-[64ch] text-pretty text-meta text-muted-foreground">{copy.scene}{scene}</p> : null}
      {editable ? <p className="mt-1 max-w-[64ch] text-pretty text-meta text-muted-foreground">{copy.hint}</p> : null}
      {copy.spokenIn[language] ? <p className="mt-1 max-w-[64ch] text-pretty text-meta text-foreground" data-testid="script-language">{copy.spokenIn[language]}</p> : null}
      <ol className="mt-5 divide-y divide-border" data-testid="script-shots">
        {script.shots.map((shot) => (
          <li key={shot.index} className="grid gap-x-4 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[4.5rem_minmax(0,1fr)]">
            <span className="text-meta tabular-nums text-muted-foreground sm:pt-1.5">{interpolate(copy.time, { from: shot.fromSec, to: shot.toSec })}</span>
            <div className="min-w-0 space-y-1">
              {shot.lines.map((line) => {
                const at = { shot: shot.index, line: line.line };
                return editable ? (
                  <LineField
                    key={line.line}
                    at={at}
                    stored={line.text}
                    seconds={line.seconds}
                    language={language}
                    draft={lines.drafts[lineKey(at)]}
                    note={lines.notes[lineKey(at)]}
                    locale={locale}
                    disabled={disabled}
                    closing={shot.index === lastSpoken}
                    onType={(text) => lines.type(at, text)}
                    onLeave={() => void lines.commit(at)}
                    onRevert={() => lines.revert(at)}
                  />
                ) : (
                  <p key={line.line} lang={language} className="text-pretty text-subhead font-medium text-foreground">{spokenText(line.text, language)}</p>
                );
              })}
              {shot.lines.length === 0 ? <p className="text-meta text-muted-foreground">{copy.silent}</p> : null}
              <p className="text-pretty text-meta text-muted-foreground">{shot.note ?? shot.action}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function LineField({
  at,
  stored,
  seconds,
  language,
  draft,
  note,
  locale,
  disabled,
  closing,
  onType,
  onLeave,
  onRevert,
}: {
  at: LineAt;
  stored: string;
  seconds: number;
  language: SpokenLanguage;
  draft: string | undefined;
  note: StoryboardRound["lines"]["notes"][string] | undefined;
  locale: Locale;
  disabled: boolean;
  /** 最后一个有台词的镜头 */
  closing: boolean;
  onType: (text: string) => void;
  onLeave: () => void;
  onRevert: () => void;
}) {
  const copy = COPY[locale];
  const id = lineFieldId(at);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? spokenText(stored, language);
  /// 一句话多长，格子就多高
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [text]);

  const length = (units: number) => plural(locale, units, copy.length[SPOKEN_LANGUAGE_PROFILES[language].unit]);
  const limit = spokenUnitLimit(language, seconds);
  const problem = draft === undefined ? null : spokenLineProblem(draft, language, seconds);
  const verdict = draft === undefined ? null : problem === "empty" ? "empty" : spokenLineFit(draft, language, seconds);
  const failed = typeof note === "object" ? note.error : null;
  const [beforeEndCard, afterEndCard] = copy.whereToBuy.split("{link}");
  return (
    <div className="group">
      <label htmlFor={id} className="sr-only">{interpolate(copy.field, { shot: at.shot })}</label>
      <textarea
        ref={field}
        id={id}
        lang={language}
        rows={1}
        value={text}
        readOnly={disabled}
        aria-invalid={problem !== null || failed !== null}
        aria-describedby={`${id}-room`}
        data-testid="script-line"
        onChange={(event) => onType(event.target.value)}
        onBlur={onLeave}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          /// 一句台词没有第二行：回车就是写完了
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape" && draft !== undefined) {
            event.stopPropagation();
            onRevert();
          }
        }}
        className="-mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-(--radius-md) border border-transparent bg-transparent px-2 py-1 text-subhead font-medium text-foreground transition-colors duration-fast ease-out hover:bg-sunken focus:border-ring focus:bg-surface focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-invalid:border-danger motion-reduce:transition-none"
      />
      {/* 放得下多少只在改这一句的时候写：读脚本时每行都挂着一句是噪音，也不给它留一行空位 */}
      <p
        id={`${id}-room`}
        className={cn("flex-wrap items-center gap-x-2 text-meta tabular-nums text-muted-foreground", verdict === null && note === undefined ? "hidden group-focus-within:flex" : "flex")}
      >
        {verdict === null ? (
          <span className="hidden group-focus-within:inline">{interpolate(copy.room, { limit: length(limit) })}</span>
        ) : (
          <>
            <span>{interpolate(copy.count, { count: spokenLength(draft ?? "", language).units, limit: length(limit) })}</span>
            <span className={cn(verdict === "ok" ? undefined : verdict === "tight" ? "text-gold" : "text-danger")} data-testid="line-verdict" data-fit={verdict}>
              {copy.verdict[verdict]}
            </span>
            {verdict !== "ok" && /\d/u.test(draft ?? "") ? <span>{copy.price}</span> : null}
            {verdict === "too_long" && closing ? (
              <span data-testid="line-end-card">
                {beforeEndCard}
                <a href={`#${FINISHING_END_CARD_ID}`} className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  {copy.endCard}
                </a>
                {afterEndCard}
              </span>
            ) : null}
          </>
        )}
        {note === "saving" ? <span>{copy.saving}</span> : null}
        {note === "saved" ? (
          <span className="inline-flex items-center gap-1 text-success" data-testid="line-saved">
            <Check className="size-3.5" aria-hidden />
            {copy.saved}
          </span>
        ) : null}
      </p>
      {/* 只在结论变了的时候念：字数每打一个字都变，念出来会盖过打字 */}
      <p aria-live="polite" className="sr-only">{verdict ? copy.verdict[verdict] : note === "saved" ? copy.saved : ""}</p>
      {failed ? <p role="alert" className="text-pretty text-meta text-danger">{failed}</p> : null}
    </div>
  );
}
