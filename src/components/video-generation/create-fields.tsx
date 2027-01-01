"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 创作页各处共用的输入样式：下沉的一格。手机上的高度和字号由 globals.css 统一给。 */
export const FIELD_CLASS =
  "h-(--control-height) w-full min-w-0 rounded-(--radius-md) x-well border-input px-3 text-body text-ellipsis text-foreground outline-none placeholder:text-tertiary focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger";

export interface FieldOption {
  value: string;
  label: string;
  /** 下拉里的分组标题；没写就平铺 */
  group?: string;
}

/** 相邻的同组选项收进一个 optgroup。 */
function optionGroups(options: readonly FieldOption[]): Array<{ group: string | null; options: FieldOption[] }> {
  const groups: Array<{ group: string | null; options: FieldOption[] }> = [];
  for (const option of options) {
    const group = option.group ?? null;
    const last = groups.at(-1);
    if (last && last.group === group) last.options.push(option);
    else groups.push({ group, options: [option] });
  }
  return groups;
}

const NOTE_TONES = { hint: "text-tertiary", warning: "text-gold", error: "text-danger" } as const;

/** 输入框下面的一行说明或一句报错，读屏跟着输入框一起念。`live`：边打字边变的提示，等人停下来再念。 */
export function FieldNote({
  tone = "hint",
  live = false,
  className,
  ...props
}: { id: string; tone?: keyof typeof NOTE_TONES; live?: boolean } & ComponentProps<"p">) {
  return (
    <p
      {...props}
      role={tone === "error" && !live ? "alert" : undefined}
      aria-live={live ? "polite" : undefined}
      className={cn("text-pretty text-meta", NOTE_TONES[tone], className)}
    />
  );
}

/** 台词说不说得完：从容用普通说明，有点赶用提醒色，说不完用报错色。 */
export const SPEECH_FIT_TONE = { ok: "hint", tight: "warning", too_long: "error" } as const;

/** 带标签的原生下拉：键盘、读屏、手机的滚轮选择都是系统自带的。 */
export function SelectField({
  label,
  value,
  options,
  disabled = false,
  hint,
  onChange,
  className,
  ...props
}: {
  label: string;
  value: string;
  options: readonly FieldOption[];
  disabled?: boolean;
  hint?: ReactNode;
  /** 只在真的换了选项时叫 */
  onChange: (value: string) => void;
  className?: string;
  "data-testid"?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div {...props} className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={id} className="block text-meta font-medium text-muted-foreground">{label}</label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
        /// 右边留给系统自带的箭头，不再多垫一层
        className={cn(FIELD_CLASS, "pr-1")}
        onChange={(event) => {
          if (event.target.value !== value) onChange(event.target.value);
        }}
      >
        {optionGroups(options).map((entry) =>
          entry.group === null ? (
            entry.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)
          ) : (
            <optgroup key={entry.group} label={entry.group}>
              {entry.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </optgroup>
          ),
        )}
      </select>
      {hint ? <FieldNote id={hintId}>{hint}</FieldNote> : null}
    </div>
  );
}

/** 单行文字：标签、上限、报错都在一处。 */
export function TextField({
  id,
  label,
  value,
  maxLength,
  placeholder,
  disabled = false,
  hint,
  error,
  onChange,
}: {
  /** 大按钮要把焦点带过来时用的固定 id */
  id?: string;
  label: string;
  value: string;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  hint?: ReactNode;
  error?: string | null;
  onChange: (value: string) => void;
}) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  const noteId = `${fieldId}-note`;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={fieldId} className="block text-meta font-medium text-muted-foreground">{label}</label>
      <input
        id={fieldId}
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? noteId : undefined}
        className={FIELD_CLASS}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <FieldNote id={noteId} tone="error">{error}</FieldNote> : hint ? <FieldNote id={noteId}>{hint}</FieldNote> : null}
    </div>
  );
}

/** 一个开关：整行都能点，说明写在名字下面。 */
export function ToggleField({
  label,
  hint,
  media,
  checked,
  disabled = false,
  onChange,
  ...props
}: {
  label: string;
  hint?: ReactNode;
  /** 名字左边的小图（例如 Logo） */
  media?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  "data-testid"?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div {...props}>
      <label
        htmlFor={id}
        className={cn("flex min-h-11 items-center justify-between gap-4 text-body text-foreground", disabled ? "cursor-not-allowed" : "cursor-pointer")}
      >
        <span className="flex min-w-0 items-center gap-3">
          {media}
          <span className="min-w-0">{label}</span>
        </span>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-describedby={hint ? hintId : undefined}
          className="size-5 shrink-0 accent-primary disabled:opacity-50"
          onChange={(event) => onChange(event.target.checked)}
        />
      </label>
      {hint ? <FieldNote id={hintId}>{hint}</FieldNote> : null}
    </div>
  );
}
