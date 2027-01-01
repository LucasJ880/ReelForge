"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-lg)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast !border-border !bg-popover !text-foreground !shadow-(--shadow-float)",
          /// 组件自带的焦点圈是深色的，压在深色提示上看不见；按钮只有 24px 高，手机上点不准
          actionButton: "focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-ring max-md:!h-11 max-md:!px-4 pointer-coarse:!h-11 pointer-coarse:!px-4",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
