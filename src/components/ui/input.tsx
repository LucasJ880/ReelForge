import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

/** 输入框、多行框、下拉共用的样子。手机上的高度和字号由 globals.css 统一给。 */
const CONTROL_CLASS =
  "h-(--control-height) w-full min-w-0 rounded-(--radius-md) border border-input bg-surface px-3 text-body text-ellipsis text-foreground transition-[border-color] duration-fast ease-out placeholder:text-tertiary hover:border-border-bright focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-danger"

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(
        CONTROL_CLASS,
        "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-meta file:font-medium file:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { CONTROL_CLASS, Input }
