import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/** 表单的一栏：标签在上、控件在下、说明在后。 */
export function Field({
  id,
  label,
  hint,
  problem,
  children,
  className,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** 这一栏哪里不对；控件上配 `aria-describedby={`${id}-problem`}` */
  problem?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={id} className="block text-meta font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="text-meta text-muted-foreground">{hint}</p> : null}
      {problem ? <p id={`${id}-problem`} role="alert" className="text-pretty text-meta text-danger">{problem}</p> : null}
    </div>
  );
}

/** 蜜罐：移出屏幕、读屏隐藏、跳过 Tab；真人看不到也不会填。 */
export function HoneypotField({ name, label, value, onChange }: { name: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div aria-hidden className="pointer-events-none absolute -left-[9999px] top-auto size-px overflow-hidden">
      <label htmlFor={`hp-${name}`}>{label}</label>
      <input
        id={`hp-${name}`}
        name={name}
        type="text"
        tabIndex={-1}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export function FormAlert({ tone, children }: { tone: "error" | "info"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-(--radius-md) border px-3 py-2 text-meta",
        tone === "error" ? "border-danger bg-danger-soft text-danger" : "border-border bg-raised text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

export function ConsentCheckbox({
  id,
  checked,
  onChange,
  problem,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 没勾就提交时写在这一格下面的话 */
  problem?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="flex items-start gap-3 text-meta leading-relaxed text-muted-foreground">
        <Checkbox
          id={id}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? `${id}-problem` : undefined}
        />
        <span>{children}</span>
      </label>
      {problem ? <p id={`${id}-problem`} role="alert" className="text-pretty text-meta text-danger">{problem}</p> : null}
    </div>
  );
}
