import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex h-(--control-height) shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-(--radius-md) border text-body font-semibold transition-[background-color,border-color,color,transform] duration-fast ease-out select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.5]",
  {
    variants: {
      variant: {
        default:
          /// 2026-10-28 晚学 Runway 工作台：主行动是电光蓝紫实底、白字、8px 圆角（一屏一个；长春花蓝只给数据与当前项）
          "border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover",
        outline:
          "border-border-strong bg-transparent text-foreground hover:border-border-bright hover:bg-raised aria-expanded:border-border-bright",
        secondary:
          "border-border bg-raised text-secondary-foreground hover:border-border-strong",
        ghost:
          "border-transparent bg-transparent text-foreground hover:bg-raised",
        destructive:
          "border-danger bg-danger-soft text-danger hover:bg-danger hover:text-background",
        link: "border-transparent bg-transparent text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "px-(--control-padding-inline)",
        xs: "px-3",
        sm: "px-3",
        lg: "px-5",
        icon: "w-(--control-height) px-0",
        "icon-xs": "w-(--control-height) px-0",
        "icon-sm": "w-(--control-height) px-0",
        "icon-lg": "w-(--control-height) px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  nativeButton,
  render,
  busy = false,
  disabled = false,
  /// 不写 false：在工具条、标签组里的按钮，停用时本来就留着焦点
  focusableWhenDisabled = busy || undefined,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /** 按下去的事正在做：再点没反应，焦点留在它身上。用原生的 disabled，用键盘和读屏的人会被甩回页面最上面 */
    busy?: boolean
  }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      nativeButton={nativeButton ?? !render}
      render={render}
      disabled={disabled || busy}
      focusableWhenDisabled={focusableWhenDisabled}
      {...props}
    />
  )
}

export { Button, buttonVariants }
