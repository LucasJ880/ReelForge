import type { Locale } from "@/i18n/config";
import {
  stateTone,
  stateWord,
  type TickTone,
  type VocabEntity,
  type VocabState,
} from "@/lib/exchange/state-vocab";
import { cn } from "@/lib/utils";

const TONE_CLASS: Record<TickTone, string> = {
  live: "text-accent",
  filled: "text-success",
  partial: "text-gold",
  fault: "text-danger",
  idle: "text-muted-foreground",
  void: "text-tertiary",
  queued: "text-muted-foreground",
};

export function tickToneClass(tone: TickTone): string {
  return TONE_CLASS[tone];
}

/*
 * 状态记号：颜色之外还有形状，分不清颜色的人也认得出。尺寸跟着字号走。
 * 缺口的圈 = 正在做，打勾 = 做好了，半圆 = 做成一部分，感叹号 = 没做成，双竖 = 停着，叉 = 取消了，空心圈 = 排队。
 */
export function TickGlyph({ tone, className }: { tone: TickTone; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={cn("size-[1.05em] shrink-0", className)} fill="currentColor">
      {tone === "live" ? <path d="M6 2a4 4 0 1 1-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null}
      {tone === "fault" ? <path fillRule="evenodd" d="M6 1a5 5 0 1 0 0 10A5 5 0 0 0 6 1Zm-.7 2.4h1.4v3.4H5.3V3.4Zm0 4.2h1.4V9H5.3V7.6Z" /> : null}
      {tone === "filled" ? <path fillRule="evenodd" d="M6 1a5 5 0 1 0 0 10A5 5 0 0 0 6 1Zm2.9 3.75L5.35 8.3 3.1 6.05l.85-.85 1.4 1.4 2.7-2.7.85.85Z" /> : null}
      {tone === "partial" ? (
        <>
          <circle cx="6" cy="6" r="3.75" fill="none" stroke="currentColor" strokeWidth="1.25" />
          <path d="M6 1.75a4.25 4.25 0 0 1 0 8.5Z" />
        </>
      ) : null}
      {tone === "idle" ? (
        <>
          <rect x="3" y="2" width="2" height="8" rx="0.5" />
          <rect x="7" y="2" width="2" height="8" rx="0.5" />
        </>
      ) : null}
      {tone === "void" ? (
        <path d="m2.75 2.75 6.5 6.5m0-6.5-6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      ) : null}
      {tone === "queued" ? <circle cx="6" cy="6" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.3" /> : null}
    </svg>
  );
}

/**
 * 行情状态：一个记号 + 一个状态词，都从状态词典（state-vocab）取，颜色与形状成对出现。
 * 只接收「实体 × 状态」，不接收自由文本——不是状态的标签（样片、话题）用 Tag。
 */
export function StatusTick<E extends VocabEntity>({
  entity,
  state,
  locale,
  className,
}: {
  entity: E;
  state: VocabState<E>;
  locale: Locale;
  className?: string;
}) {
  const tone = stateTone(entity, state);
  return (
    <span
      data-state={state}
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-meta font-medium", TONE_CLASS[tone], className)}
    >
      <TickGlyph tone={tone} />
      {stateWord(entity, state, locale)}
    </span>
  );
}
