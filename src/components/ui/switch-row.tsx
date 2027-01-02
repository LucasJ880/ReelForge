import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * 一句话加一个开关：整行都能点。开关就是浏览器的勾选框（role="switch"），空格键切换，读屏念「开 / 关」。
 * 名字只是标题那一句，下面的小字是它的说明：不然读屏每次把整段念成名字。
 * 正在存的时候用 busy：还留着焦点，只是再点没反应。
 */
export function SwitchRow({
  label,
  hint,
  media,
  checked,
  onChange,
  busy = false,
  disabled = false,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type" | "role" | "onChange" | "checked"> & {
  label: React.ReactNode;
  /** 标签下面的一句小字 */
  hint?: React.ReactNode;
  /** 标签左边的小图（Logo） */
  media?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  busy?: boolean;
}) {
  const id = useId();
  return (
    <label className={cn("flex min-h-11 items-center gap-4", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer", className)}>
      {media}
      <span className="min-w-0 flex-1">
        <span id={`${id}-title`} className="block text-pretty text-body font-medium text-foreground">{label}</span>
        {hint ? <span id={`${id}-hint`} className="block text-pretty text-meta text-muted-foreground">{hint}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-title`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-busy={busy || undefined}
        onChange={(event) => (busy ? undefined : onChange(event.target.checked))}
        className="peer sr-only"
        {...props}
      />
      {/* 轨道有边：分不清颜色、开着高对比度的人也看得出它在哪一头 */}
      <span
        aria-hidden
        className="relative h-6 w-10 shrink-0 rounded-(--radius-pill) border border-input bg-raised transition-colors duration-fast after:absolute after:left-0.5 after:top-1/2 after:size-[18px] after:-translate-y-1/2 after:rounded-full after:bg-surface after:shadow-(--shadow-card) after:outline after:outline-1 after:outline-border-strong after:transition-transform after:duration-fast peer-checked:border-primary peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring motion-reduce:transition-none motion-reduce:after:transition-none"
      />
    </label>
  );
}
