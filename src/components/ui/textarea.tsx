import * as React from "react"

import { CONTROL_CLASS } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** 多行框：跟着字数长高，不出现里外两条滚动条。 */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(CONTROL_CLASS, "field-sizing-content block h-auto min-h-24 resize-none py-2.5 leading-relaxed", className)}
      {...props}
    />
  )
}

export { Textarea }
