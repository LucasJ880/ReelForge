"use client";

import { Globe } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { LOCALE_LABELS, LOCALE_TAG, PUBLISHED_LOCALES } from "@/i18n/config";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface LanguageSwitcherProps {
  variant?: "sidebar" | "inline";
  className?: string;
}

export function LanguageSwitcher({ variant = "sidebar", className }: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          /// 手机和触屏上 44px 高，拇指点得准
          "flex h-10 items-center gap-3 text-meta font-medium transition-colors duration-fast ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-md:h-11 pointer-coarse:h-11 motion-reduce:transition-none",
          variant === "sidebar"
            ? "w-full rounded-(--radius-md) px-3 text-muted-foreground hover:bg-muted hover:text-foreground"
            : "w-auto rounded-(--radius-pill) border border-border bg-card px-3.5 text-foreground hover:bg-muted",
          className,
        )}
        /// 名字里带上看得见的那个词，语音控制说「点 English」才找得到它
        aria-label={`${LOCALE_LABELS[locale]} · ${t("language.switch")}`}
      >
        <Globe className="size-4" strokeWidth={1.5} aria-hidden />
        <span className="flex-1 text-left">{LOCALE_LABELS[locale]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="min-w-40">
        <DropdownMenuRadioGroup value={locale} onValueChange={setLocale}>
          {PUBLISHED_LOCALES.map((code) => (
            <DropdownMenuRadioItem
              key={code}
              value={code}
              closeOnClick
              lang={LOCALE_TAG[code].html}
              className="cursor-pointer max-md:min-h-11 pointer-coarse:min-h-11"
            >
              {LOCALE_LABELS[code]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
