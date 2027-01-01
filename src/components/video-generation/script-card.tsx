"use client";

import { useEffect, useRef } from "react";
import { Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FIELD_CLASS, FieldNote, SPEECH_FIT_TONE } from "@/components/video-generation/create-fields";
import { bringIntoView } from "@/components/video-generation/reveal";
import type { Locale } from "@/i18n/config";
import { plural, quoted, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { spokenLineProblem, typedSpokenLine, type SpokenLineEdit } from "@/lib/create/spoken-line";
import { cn } from "@/lib/utils";
import type { DirectorScriptView } from "@/lib/video-generation/director-line-policy";
import {
  SPOKEN_LANGUAGE_PROFILES,
  spokenLength,
  spokenLineFit,
  spokenUnitLimit,
  type SpokenLanguage,
} from "@/lib/video-generation/spoken-language";

/** 正在改的那句台词的输入框：大按钮差它时把焦点带过来 */
export const LINE_EDIT_ID = "create-line-edit";
const editButtonId = ({ shot, line }: Pick<SpokenLineEdit, "shot" | "line">) => `${LINE_EDIT_ID}-${shot}-${line}`;

/** 台词的引号跟着台词的语言走，不看界面语言 */
const LINE_LOCALE: Record<SpokenLanguage, Locale> = { "en-CA": "en-US", "fr-CA": "fr-CA", "zh-CN": "zh-CN" };

interface ScriptCopy {
  title: PluralForms;
  hint: string;
  scene: string;
  time: string;
  silent: string;
  edit: string;
  /** 读屏念的名字：要以按钮上的字开头，用语音点按钮的人才叫得动它 */
  editLabel: string;
  field: string;
  save: string;
  cancel: string;
  fits: string;
  tight: string;
  tooLong: string;
  tooLongBy: string;
  empty: string;
  /** 「14 个词」：上限和现在的字数都用它 */
  length: Record<"word" | "character", PluralForms>;
}

const COPY: Record<Locale, ScriptCopy> = {
  "zh-CN": {
    title: { other: "镜头脚本 · {n} 个镜头" },
    hint: "引号里的话会念出来，也会做成字幕。价钱、店名不对就直接改。",
    scene: "场景：",
    time: "{from}–{to} 秒",
    silent: "这一镜没有台词",
    edit: "改台词",
    editLabel: "改台词：第 {shot} 个镜头",
    field: "第 {shot} 个镜头的台词",
    save: "保存",
    cancel: "不改了",
    fits: "说得完。",
    tight: "这一镜里有点赶，语速会偏快。",
    tooLong: "这一镜里说不完，请再短一点。",
    tooLongBy: "这一镜里说不完，最多大约 {limit}，现在 {count}。",
    empty: "台词不能空着。",
    length: { word: { other: "{n} 个词" }, character: { other: "{n} 个字" } },
  },
  "en-US": {
    title: { one: "Shot script · {n} shot", other: "Shot script · {n} shots" },
    hint: "The words in quotation marks are spoken and shown as captions. Wrong price or name? Change it here.",
    scene: "Scene: ",
    time: "{from}–{to}s",
    silent: "No spoken line in this shot",
    edit: "Edit line",
    editLabel: "Edit line in shot {shot}",
    field: "Spoken line in shot {shot}",
    save: "Save",
    cancel: "Cancel",
    fits: "This fits.",
    tight: "A little long for this shot, so it will sound rushed.",
    tooLong: "Too long for this shot. Make it a little shorter.",
    tooLongBy: "Too long for this shot: {count}. Keep it to about {limit}.",
    empty: "A line can't be empty.",
    length: { word: { one: "{n} word", other: "{n} words" }, character: { one: "{n} character", other: "{n} characters" } },
  },
  "fr-CA": {
    title: { one: "Scénario · {n}\u00a0plan", other: "Scénario · {n}\u00a0plans" },
    hint: "Les mots entre guillemets sont dits à voix haute et affichés en sous-titres. Vous pouvez corriger ici un prix ou un nom.",
    scene: "Scène\u00a0: ",
    time: "{from}–{to}\u00a0s",
    silent: "Aucune réplique dans ce plan",
    edit: "Modifier",
    editLabel: "Modifier la réplique du plan {shot}",
    field: "Réplique du plan {shot}",
    save: "Enregistrer",
    cancel: "Annuler",
    fits: "Bonne longueur pour ce plan.",
    tight: "Un peu long pour ce plan; la réplique semblera précipitée.",
    tooLong: "Trop long pour ce plan. Raccourcissez un peu la réplique.",
    tooLongBy: "Trop long pour ce plan\u00a0: {count}. Visez environ {limit}.",
    empty: "Une réplique ne peut pas être vide.",
    length: { word: { one: "{n}\u00a0mot", other: "{n}\u00a0mots" }, character: { one: "{n}\u00a0caractère", other: "{n}\u00a0caractères" } },
  },
};

/**
 * 导演写的镜头脚本：每个镜头几秒到几秒、念什么、拍什么。选定开场画面之前台词可以就地改字；
 * 改一处，配音和字幕一起变。画面说明是给商家看的一句话，旧脚本没有就退回写给出片模型的英文原文。
 */
export function ScriptCard({
  script,
  locale,
  editable,
  edit,
  saving,
  error,
  onEdit,
  onSave,
}: {
  script: DirectorScriptView;
  locale: Locale;
  editable: boolean;
  /** 正在改哪一句；没在改 = null */
  edit: SpokenLineEdit | null;
  saving: boolean;
  /** 保存没成时的那句话 */
  error: string | null;
  onEdit: (edit: SpokenLineEdit | null) => void;
  onSave: () => void;
}) {
  const copy = COPY[locale];
  /// 输入框收起来后，焦点回到那一句的「改台词」，不然用键盘的人会被甩回页面最上面。
  /// 只捡掉了的焦点：直接点大按钮（先存这句再开拍）时，焦点要留在大按钮上
  const lastEdit = useRef<SpokenLineEdit | null>(null);
  useEffect(() => {
    const closed = edit ? null : lastEdit.current;
    lastEdit.current = edit;
    if (closed && document.activeElement === document.body) document.getElementById(editButtonId(closed))?.focus();
  }, [edit]);
  const scene = script.scenario
    ? [script.scenario.who, script.scenario.where, script.scenario.moment].filter(Boolean).join(" · ")
    : "";
  return (
    <article className="flex min-w-0 flex-col gap-3 p-4" data-testid="director-script-card">
      <div className="space-y-1">
        <h3 className="text-body font-medium text-foreground">{plural(locale, script.shots.length, copy.title)}</h3>
        {scene ? <p className="max-w-[70ch] text-pretty text-meta text-muted-foreground">{copy.scene}{scene}</p> : null}
        {editable ? <p className="max-w-[70ch] text-pretty text-meta text-tertiary">{copy.hint}</p> : null}
      </div>
      <ol className="divide-y divide-border" data-testid="director-script-shots">
        {script.shots.map((shot) => (
          <li key={shot.index} className="gap-x-3 space-y-1 py-2.5 sm:grid sm:grid-cols-[4.75rem_minmax(0,1fr)] sm:space-y-0">
            <span className="font-mono text-data tabular-nums text-muted-foreground">
              {interpolate(copy.time, { from: shot.fromSec, to: shot.toSec })}
            </span>
            <div className="min-w-0 space-y-1">
              {shot.lines.length === 0 ? <p className="text-meta text-tertiary">{copy.silent}</p> : null}
              {shot.lines.map((line) =>
                edit?.shot === shot.index && edit.line === line.line ? (
                  <LineEditor
                    key={line.line}
                    locale={locale}
                    edit={edit}
                    language={script.spokenLanguage}
                    seconds={line.seconds}
                    saving={saving}
                    error={error}
                    onEdit={onEdit}
                    onSave={onSave}
                  />
                ) : (
                  <div key={line.line} className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 text-pretty text-body text-foreground">{quoted(LINE_LOCALE[script.spokenLanguage] ?? "en-US", line.text)}</p>
                    {editable ? (
                      <Button
                        id={editButtonId({ shot: shot.index, line: line.line })}
                        type="button"
                        variant="ghost"
                        size="sm"
                        /// 一次只改一句：那一句存好、或不改了，才换下一句——免得悄悄丢掉刚打的字
                        disabled={edit !== null || saving}
                        aria-label={interpolate(copy.editLabel, { shot: shot.index })}
                        onClick={() => onEdit({ shot: shot.index, line: line.line, text: line.text })}
                        className="-my-1.5 text-muted-foreground"
                      >
                        <PenLine aria-hidden />
                        {copy.edit}
                      </Button>
                    ) : null}
                  </div>
                ),
              )}
              <p className={cn("text-pretty text-muted-foreground", shot.note ? "text-meta" : "text-micro leading-relaxed")}>
                {shot.note ?? shot.action}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

function LineEditor({
  locale,
  edit,
  language,
  seconds,
  saving,
  error,
  onEdit,
  onSave,
}: {
  locale: Locale;
  edit: SpokenLineEdit;
  language: SpokenLanguage;
  seconds: number;
  saving: boolean;
  error: string | null;
  onEdit: (edit: SpokenLineEdit | null) => void;
  onSave: () => void;
}) {
  const copy = COPY[locale];
  const problem = spokenLineProblem(edit.text, language, seconds);
  const fit = spokenLineFit(edit.text, language, seconds);
  const count = spokenLength(edit.text, language).units;
  const limit = spokenUnitLimit(language, seconds);
  const length = (units: number) => plural(locale, units, copy.length[SPOKEN_LANGUAGE_PROFILES[language].unit]);
  const hint =
    problem === "empty"
      ? copy.empty
      : problem === "too_long"
        ? /// 词数没超、是长词太多才说不完的：不报数字，报了反而看不懂
          count > limit ? interpolate(copy.tooLongBy, { limit: length(limit), count: length(count) }) : copy.tooLong
        : fit === "tight"
          ? copy.tight
          : copy.fits;
  return (
    <form
      ref={bringIntoView}
      className="space-y-2 rounded-(--radius-md) border border-(--accent-line) p-2"
      data-testid="line-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem && !saving) onSave();
      }}
    >
      <label htmlFor={LINE_EDIT_ID} className="sr-only">{interpolate(copy.field, { shot: edit.shot })}</label>
      <textarea
        id={LINE_EDIT_ID}
        autoFocus
        rows={2}
        value={edit.text}
        disabled={saving}
        aria-invalid={problem !== null}
        aria-describedby={`${LINE_EDIT_ID}-hint`}
        className={cn(FIELD_CLASS, "field-sizing-content h-auto min-h-16 resize-none py-2 leading-relaxed")}
        onChange={(event) => onEdit({ ...edit, text: typedSpokenLine(event.target.value) })}
        onKeyDown={(event) => {
          /// 一句台词没有第二行：回车就是保存（输入法正在选字时不算）
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
          if (event.key === "Escape" && !event.nativeEvent.isComposing) onEdit(null);
        }}
      />
      <FieldNote id={`${LINE_EDIT_ID}-hint`} live tone={problem ? "error" : SPEECH_FIT_TONE[fit]} data-testid="line-fit-hint">
        {hint}
      </FieldNote>
      {error ? <FieldNote id={`${LINE_EDIT_ID}-error`} tone="error">{error}</FieldNote> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" size="sm" disabled={problem !== null || saving}>
          {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {copy.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => onEdit(null)}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
}
