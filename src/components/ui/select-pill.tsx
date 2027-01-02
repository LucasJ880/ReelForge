import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 药丸形的下拉：一排选项里的一颗（「语言 英语 ▾」）。里面是浏览器自带的下拉，
 * 键盘、读屏和手机上的滚轮选择都是系统的；药丸的宽度跟着选中的字走。
 * label 写在药丸里，颜色浅一档；不想露出来就传 aria-label。
 * shown：合着的时候药丸上写的字，不写就是选中的那一项。手机上两颗并排、「Tous les produits」放不下，就只写「Produits」。
 */
export function SelectPill({
  label,
  shown,
  className,
  children,
  ...props
}: React.ComponentProps<"select"> & { label?: React.ReactNode; shown?: string }) {
  return (
    <label
      className={cn(
        "relative inline-flex h-(--control-height) max-w-full items-center rounded-(--radius-pill) border border-input bg-surface text-body transition-colors duration-fast hover:border-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:opacity-60 has-aria-invalid:border-danger motion-reduce:transition-none",
        className,
      )}
    >
      {label ? <span className="shrink-0 pl-4 text-muted-foreground">{label}</span> : null}
      {shown ? <span aria-hidden className={cn("min-w-0 truncate pr-9 font-medium", label ? "pl-2" : "pl-4")}>{shown}</span> : null}
      <select
        className={cn(
          /// 字号写在下拉自己身上：手机上「输入框 16px」那条规矩只认写了字号的元素（globals.css）
          "h-full min-w-0 cursor-pointer appearance-none truncate rounded-(--radius-pill) bg-transparent pr-9 text-body font-medium text-foreground outline-none disabled:cursor-not-allowed",
          shown && "absolute inset-0 w-full opacity-0",
          label ? "pl-2" : "pl-4",
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted-foreground" aria-hidden />
    </label>
  );
}
