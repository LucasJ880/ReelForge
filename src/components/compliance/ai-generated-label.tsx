"use client";

import { useI18n } from "@/i18n/I18nProvider";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";

const COPY: Record<Locale, { badge: string; full: string }> = {
  "en-US": { badge: "AI", full: "AI-generated" },
  "fr-CA": { badge: "IA", full: "Généré par IA" },
  "zh-CN": { badge: "AI", full: "AI 生成" },
};

/**
 * AI 生成标识（合规必需）：等宽的鸢尾紫标签，叠在成片上也要可读。
 * compact 只显示两个字母，读屏照样听到全文——写成看不见的文字而不是 aria-label：没有角色的 span 上的 aria-label 读屏不一定念。
 */
export function AiGeneratedLabel({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const copy = COPY[useI18n().locale];
  return (
    <span
      className={cn(
        /// relative：看不见的那几个字是绝对定位的，要留在标签里，不然会从横滑的列表里漏出去把整页撑宽
        "relative inline-flex items-center gap-1.5 rounded-(--radius-sm) border border-iris/40 bg-sunken/90 px-1.5 py-0.5 font-mono text-micro font-medium uppercase tracking-wider text-iris",
        className,
      )}
    >
      <span className="size-1 rounded-(--radius-sm) bg-iris" aria-hidden />
      {compact ? (
        <>
          <span aria-hidden>{copy.badge}</span>
          <span className="sr-only">{copy.full}</span>
        </>
      ) : (
        `${copy.full} · Aivora`
      )}
    </span>
  );
}
