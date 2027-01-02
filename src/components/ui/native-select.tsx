import * as React from "react"
import { ChevronDown } from "lucide-react"

import { CONTROL_CLASS } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/**
 * 原生下拉：键盘、读屏、手机的滚轮选择都是系统自带的；只有箭头换成我们自己的那一个，和 SelectPill 同一个位置。
 * className 给外面那一层（宽度、圆角）；id、ref、aria、value 照旧落在 <select> 上。
 * 箭头用字的颜色画：Windows 高对比度下跟着系统的字色走，照样看得出这一格点得开。
 */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <span className={cn("relative flex w-full min-w-0 rounded-(--radius-md)", className)}>
      <select className={cn(CONTROL_CLASS, "cursor-pointer appearance-none rounded-[inherit] pr-9")} {...props} />
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground forced-colors:text-[CanvasText]" aria-hidden />
    </span>
  )
}

export { NativeSelect }
