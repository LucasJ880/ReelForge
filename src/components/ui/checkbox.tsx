import * as React from "react"

import { cn } from "@/lib/utils"

/** 勾选框：浏览器自带的那个，只统一大小和颜色。整行可点由外面的 label 管。 */
function Checkbox({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      className={cn("size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60", className)}
      {...props}
    />
  )
}

export { Checkbox }
