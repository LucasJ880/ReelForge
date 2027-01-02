import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 折起来的一行：平时只有一句标题（右边可以写现在的值），点开才露出里面的东西。
 * 用浏览器自带的 details：键盘、读屏、页内查找（会自己展开）都不用另写。
 * 放在一张纸里，几行之间用 divide-y 隔开；自己不画框。
 */
export function Foldout({
  title,
  value,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<"details">, "title"> & {
  title: React.ReactNode;
  /** 折着的时候也看得到的那个值（「英语 · 15 秒」） */
  value?: React.ReactNode;
}) {
  return (
    <details className={cn("group/foldout min-w-0", className)} {...props}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-(--radius-sm) py-2 text-body font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 text-pretty">{title}</span>
        {value ? <span className="min-w-0 truncate text-right font-normal text-muted-foreground">{value}</span> : null}
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-base group-open/foldout:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <div className="pb-4 pt-1">{children}</div>
    </details>
  );
}
