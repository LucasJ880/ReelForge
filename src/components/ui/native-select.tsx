import * as React from "react"

import { CONTROL_CLASS } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** 原生下拉：键盘、读屏、手机的滚轮选择都是系统自带的。右边留给系统的箭头，不再多垫一层。 */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(CONTROL_CLASS, "pr-1", className)} {...props} />
}

export { NativeSelect }
