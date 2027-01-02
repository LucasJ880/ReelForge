"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/i18n/useTranslation";
import { cn } from "@/lib/utils";

/**
 * 密码框，右边一颗「显示 / 隐藏」。手机上打一长串看不见的字很容易错，错了只能整串重打。
 * 那颗按钮不抢 Tab 的顺序里密码框的位置：先到输入框，再到它。
 */
export function PasswordField({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className={cn("pr-12", className)} />
      <button
        type="button"
        onClick={() => setShown((current) => !current)}
        aria-pressed={shown}
        aria-label={t("common.showPassword")}
        title={t(shown ? "common.hidePassword" : "common.showPassword")}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-(--radius-md) text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}
