"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { useTranslation } from "@/i18n/useTranslation"
import { XIcon } from "lucide-react"

function Dialog({ onOpenChange, ...props }: DialogPrimitive.Root.Props) {
  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      {...props}
      onOpenChange={(open, details) => {
        /// 双击打开的：第二下落在刚铺开的遮罩上，不当成「点旁边关掉」
        if (details.reason === "outside-press" && "detail" in details.event && details.event.detail > 1) return details.cancel()
        onOpenChange?.(open, details)
      }}
    />
  )
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-overlay duration-fast data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  )
}

/// 手机上的表单：从底下升起、几乎整屏高的一张纸，按钮贴着底
const SHEET_CLASS =
  "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:flex max-sm:h-[calc(100dvh-0.75rem)] max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:flex-col max-sm:rounded-b-none max-sm:data-open:zoom-in-100 max-sm:data-open:slide-in-from-bottom-4 max-sm:data-closed:zoom-out-100 max-sm:[&_[data-slot=dialog-footer]]:mt-auto max-sm:[&_[data-slot=dialog-footer]]:pb-[calc(1.5rem+env(safe-area-inset-bottom))]"

function DialogContent({
  className,
  children,
  showCloseButton = true,
  sheet = false,
  initialFocus,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  /** 里面是要填的表单：手机上整屏高，标题和按钮不跟着滚走 */
  sheet?: boolean
}) {
  /// 关闭按钮只有图标，名字给读屏用：跟着界面语言走
  const { t } = useTranslation()
  const popup = React.useRef<HTMLDivElement>(null)
  return (
    <DialogPortal>
      <DialogOverlay />
      {/* 内容比屏幕高时在弹窗里面滚（页面本身锁住了）；标题和按钮那两条粘在上下沿，滚到哪都在。
          粘的位置从内容区算起，所以偏移写成负的留白（-top-6 / -bottom-6），才贴得到纸的边。
          那两条是不透明的：scroll-pt / scroll-pb 让 Tab 到的那一格停在它们之间，手机上两颗按钮叠着，下面留得更多。
          矮的窗口（squat：放大到 400%、横放的手机）里不粘：两条加起来就把窗口占满了，中间的字一行都露不出来 */}
      <DialogPrimitive.Popup
        ref={popup}
        data-slot="dialog-content"
        /// 手指点开的：光标先放在窗口本身，不进第一个输入框，键盘不会一打开就弹上来盖住半张表单
        initialFocus={initialFocus ?? ((openType) => (openType === "touch" ? popup.current : true))}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain scroll-pt-20 scroll-pb-24 max-sm:scroll-pb-40 squat:scroll-py-4 rounded-(--radius-card) border border-border bg-popover p-6 text-body text-popover-foreground shadow-(--shadow-float) duration-fast outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none",
          sheet && SHEET_CLASS,
          className
        )}
        {...props}
      >
        {showCloseButton && (
          <div className="sticky -top-5 z-20 -mt-5 -mr-5 -mb-4 flex h-0 justify-end sm:-top-4 sm:-mt-4 sm:-mr-4 squat:static">
            <DialogPrimitive.Close
              data-slot="dialog-close"
              render={<Button variant="ghost" size="icon-sm" />}
            >
              <XIcon />
              <span className="sr-only">{t("common.close")}</span>
            </DialogPrimitive.Close>
          </div>
        )}
        {children}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("sticky -top-6 z-10 -mx-6 -mt-6 flex flex-col gap-2 bg-popover px-6 pt-6 pb-3 squat:static", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-col-reverse gap-2 border-t bg-popover p-6 sm:flex-row sm:justify-end squat:static",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "text-title font-semibold text-balance",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-body text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
