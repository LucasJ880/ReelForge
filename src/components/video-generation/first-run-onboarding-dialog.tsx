"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";

/**
 * 新手指引弹窗（1025 · B2.8）：用共享 Dialog（Esc、右上角关闭 = 跳过，焦点困在弹窗里、关闭后回到原处），
 * 步骤与页内提示、「当前步骤」同一个来源（platform-copy create.flowSteps）。
 *
 * 只在商家自己点「重开新手指引」时出现，不再自动弹：以前第一次打开创作页就弹，iPhone SE 上它比屏幕还高，
 * 两枚按钮都在屏幕外面、又滚不动，人就卡在第一步。现在步骤放不下就在中间滚，按钮一直贴在弹窗底部。
 */
export function FirstRunOnboardingDialog({
  open,
  locale,
  keepHints,
  onKeepHintsChange,
  onSkip,
  onStart,
}: {
  open: boolean;
  locale: Locale;
  keepHints: boolean;
  onKeepHintsChange: (next: boolean) => void;
  onSkip: () => void;
  onStart: () => void;
}) {
  const create = getPlatformCopy(locale).create;
  const steps = create.flowSteps;
  const copy = create.onboarding;
  const start = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
    >
      {/* 不透明浮层：popover 实底 + 浮空投影，不做模糊；标题自己承重，不加眉题 */}
      {/* 焦点从「开始创作」起：缺省落在第一个能点的东西上，那是个「保留提示」的勾选框 */}
      <DialogContent data-testid="first-run-onboarding" initialFocus={start} className="sm:max-w-lg">
        <DialogHeader className="pr-8">
          <DialogTitle className="text-title font-medium leading-tight">
            {copy.title.replace("{n}", String(steps.length))}
          </DialogTitle>
          <DialogDescription className="text-meta">{copy.body}</DialogDescription>
        </DialogHeader>
        <ol className="divide-y divide-border rounded-(--radius-card) border border-border bg-surface">
          {steps.map((step, index) => (
            <li key={step.title} className="flex items-start gap-3 px-4 py-3">
              <span aria-hidden className="mt-0.5 shrink-0 font-mono text-data tabular-nums text-tertiary">{index + 1}</span>
              <span className="min-w-0">
                <span className="block text-body font-medium text-foreground">{step.title}</span>
                <span className="mt-0.5 block text-pretty text-meta text-muted-foreground">{step.body}</span>
              </span>
            </li>
          ))}
        </ol>
        {/* 贴住弹窗的下沿：`bottom-0` 只到内边距那条线，底下会露出一截正在滚的字 */}
        <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border bg-popover px-6 py-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-meta text-muted-foreground">
            <input
              type="checkbox"
              checked={keepHints}
              className="size-5 shrink-0 accent-primary"
              onChange={(event) => onKeepHintsChange(event.target.checked)}
            />
            {copy.keepHints}
          </label>
          <span className="ml-auto flex gap-2">
            <Button type="button" variant="outline" onClick={onSkip}>{copy.skip}</Button>
            <Button ref={start} type="button" onClick={onStart}>{copy.start}</Button>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
