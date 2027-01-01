import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { LocalTime } from "@/components/exchange/local-time";
import { SectionHead } from "@/components/exchange/section-head";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { plural } from "@/i18n/plural";
import { libraryHeadline } from "@/lib/library/display-title";
import type { PendingStoryboardSummary } from "@/lib/video-generation/storyboard-service";

/// 摆出来几轮，更早的收起来：写了没拍的脚本留 14 天，攒多了不能把成片挤到好几屏以下
const SHOWN = 3;

/**
 * 成品库 · 脚本写好了、还没开拍的几轮。它们不属于成片的任何一栏，离开创作页之后这是唯一能回去的入口。
 * 一轮一行，点哪一轮就回哪一轮：以前只摆最近的一轮，同时准备两件商品时另一件就找不回来了。
 */
export function UnfinishedRounds({ rounds, locale }: { rounds: readonly PendingStoryboardSummary[]; locale: Locale }) {
  const copy = getPlatformCopy(locale).library.pendingStoryboard;
  const older = rounds.slice(SHOWN);
  return (
    <section aria-label={copy.title} className="space-y-3" data-testid="library-unfinished-rounds">
      <SectionHead title={copy.title} count={rounds.length} hint={copy.hint} />
      <RoundList rounds={rounds.slice(0, SHOWN)} locale={locale} />
      {older.length > 0 ? (
        <details className="group/rounds">
          <summary className="flex min-h-(--control-height) w-fit cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) text-body text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 text-tertiary transition-transform group-open/rounds:rotate-90 motion-reduce:transition-none" aria-hidden />
            {plural(locale, older.length, copy.more)}
          </summary>
          <RoundList rounds={older} locale={locale} />
        </details>
      ) : null}
    </section>
  );
}

function RoundList({ rounds, locale }: { rounds: readonly PendingStoryboardSummary[]; locale: Locale }) {
  const copy = getPlatformCopy(locale).library.pendingStoryboard;
  return (
    <ul className="x-panel overflow-hidden">
      {rounds.map((round) => (
        <li key={round.id} className="border-b border-border last:border-b-0">
          <Link
            href={`/app/create?resume=${encodeURIComponent(round.id)}`}
            className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <span className="relative block size-12 shrink-0 overflow-hidden rounded-(--radius-sm) border border-border bg-sunken">
              {round.photoUrl ? <Image src={round.photoUrl} alt="" fill unoptimized sizes="48px" className="object-cover" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-body font-medium" title={round.prompt}>{libraryHeadline(round.prompt)}</span>
              <span className={round.status === "AWAITING_APPROVAL" ? "block text-pretty text-meta text-gold" : "block text-pretty text-meta text-muted-foreground"}>
                {copy[round.status].replace("{ready}", String(round.readyFrames)).replace("{total}", String(round.totalFrames))}
              </span>
              <LocalTime iso={round.updatedAt.toISOString()} locale={locale} variant="relative" className="block font-mono text-data tabular-nums text-tertiary" />
            </span>
            <span className="hidden shrink-0 text-meta text-accent sm:block">{copy.action}</span>
            <ArrowRight className="size-4 shrink-0 text-tertiary" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
