import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";
import { plural } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { cn } from "@/lib/utils";

const DAY_MS = 24 * 60 * 60_000;

const LIST = "grid min-w-0 gap-3 beside:grid-cols-2 2xl:grid-cols-3";
const CARD =
  "x-panel flex min-w-0 items-stretch gap-4 p-3 transition-colors duration-fast hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none";

/** 开场画面（或者商品照片）当这条片的样子：竖着的一小张，和做好之后的那一格同一个比例。 */
function Picture({ url }: { url: string | null }) {
  return (
    <span className="relative block aspect-[9/16] w-[4.5rem] shrink-0 overflow-hidden rounded-(--radius-md) bg-raised">
      {url ? <StoredPicture src={url} alt="" fill sizes="72px" loading="eager" className="object-cover" /> : null}
    </span>
  );
}

export interface MakingItem {
  id: string;
  name: string;
  pictureUrl: string | null;
  state: "queued" | "filming" | "finishing" | "again" | "changing";
  progress: number;
  /// 已经做了几分钟；说不出来就是 null
  elapsedMinutes: number | null;
}

/** 正在做的：开场画面、现在到哪一步、做了多久、一般多久。整张点进去看进度或取消。排着队的不挂光、不写进度。 */
export function MakingList({ items, locale, highlight = null }: { items: readonly MakingItem[]; locale: Locale; highlight?: string | null }) {
  const copy = getLibraryCopy(locale).making;
  const elapsed = getPlatformCopy(locale).library.waitingElapsed;
  return (
    <ul className={LIST}>
      {items.map((item) => {
        const quick = item.state === "finishing" || item.state === "changing";
        const moving = item.state !== "queued";
        return (
          <li key={item.id} className="min-w-0" data-library-row={item.id}>
            <Link
              href={`/app/library/${item.id}`}
              /// 刚提交完被带回来看的那一条：描一圈（globals.css），滚到眼前的是 LibraryHighlight
              data-highlighted={item.id === highlight ? "true" : undefined}
              className={cn(CARD, moving && "x-beam")}
              aria-label={`${copy.open} · ${item.name}`}
            >
              <Picture url={item.pictureUrl} />
              <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                <span className="truncate text-subhead font-semibold">{item.name}</span>
                <span className="text-pretty text-body text-foreground">{copy[item.state]}</span>
                {moving ? (
                  <span className="text-meta tabular-nums text-muted-foreground">
                    {item.elapsedMinutes ? `${elapsed.replace("{n}", String(item.elapsedMinutes))} · ` : null}
                    {quick ? copy.usualFinishing : copy.usual}
                  </span>
                ) : null}
                {item.state === "filming" || item.state === "finishing" ? (
                  <Progress value={item.progress} locale={locale} aria-label={item.name} className="mt-2" />
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export interface ScriptItem {
  id: string;
  name: string;
  pictureUrl: string | null;
  status: "GENERATING" | "AWAITING_APPROVAL" | "APPROVED" | "FAILED";
  readyFrames: number;
  totalFrames: number;
  /// 留到哪一刻
  keptUntil: Date;
}

/// 摆出来几份，更早的收起来：没拍的脚本留两周，攒多了不能把成片挤到好几屏以下
const SCRIPTS_SHOWN = 3;

/** 写好了还没拍的脚本：离开创作页之后，这里是回去的路。留到哪天写在每一张上。 */
export function ScriptList({ items, locale, now }: { items: readonly ScriptItem[]; locale: Locale; now: Date }) {
  const more = getPlatformCopy(locale).library.pendingStoryboard.more;
  const older = items.slice(SCRIPTS_SHOWN);
  return (
    <>
      <ScriptCards items={items.slice(0, SCRIPTS_SHOWN)} locale={locale} now={now} />
      {older.length > 0 ? (
        <details className="group/scripts">
          <summary className="flex min-h-(--control-height) w-fit cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) text-body text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 shrink-0 text-tertiary transition-transform group-open/scripts:rotate-180 motion-reduce:transition-none" aria-hidden />
            {plural(locale, older.length, more)}
          </summary>
          <div className="pt-2">
            <ScriptCards items={older} locale={locale} now={now} />
          </div>
        </details>
      ) : null}
    </>
  );
}

function ScriptCards({ items, locale, now }: { items: readonly ScriptItem[]; locale: Locale; now: Date }) {
  const copy = getLibraryCopy(locale).scripts;
  const states = getPlatformCopy(locale).library.pendingStoryboard;
  return (
    <ul className={LIST}>
      {items.map((item) => {
        const days = Math.floor((item.keptUntil.getTime() - now.getTime()) / DAY_MS);
        return (
          <li key={item.id} className="min-w-0">
            <Link href={`/app/create?resume=${encodeURIComponent(item.id)}`} className={CARD} aria-label={`${copy.continue} · ${item.name}`}>
              <Picture url={item.pictureUrl} />
              <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                <span className="truncate text-subhead font-semibold">{item.name}</span>
                <span className="text-pretty text-body text-foreground">
                  {states[item.status].replace("{ready}", String(item.readyFrames)).replace("{total}", String(item.totalFrames))}
                </span>
                <span className="text-meta tabular-nums text-muted-foreground">{days > 0 ? plural(locale, days, copy.keptDays) : copy.keptToday}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-body font-medium text-accent">
                  {copy.continue}
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
