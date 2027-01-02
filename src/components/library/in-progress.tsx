import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";
import { RemoveScriptButton } from "@/components/library/remove-script-button";
import { Progress } from "@/components/ui/progress";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";
import { plural } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { cn } from "@/lib/utils";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

const DAY_MS = 24 * 60 * 60_000;

const CARD =
  "x-panel flex min-w-0 items-center gap-3 p-3 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export interface MakingItem {
  id: string;
  name: string;
  pictureUrl: string | null;
  state: "queued" | "filming" | "finishing" | "again" | "changing";
  progress: number;
  /// 已经做了几分钟；说不出来就是 null
  elapsedMinutes: number | null;
}

/**
 * 正在做的：开场画面、现在到哪一步、做了多久、一般多久。整张点进去看进度或取消。排着队的不挂光、不写进度。
 * 卡片矮（约 120px）：做好的那面墙要早点露出来。`stacked` = 旁边还摆着「没开拍的脚本」，这几张竖着排成一列。
 */
export function MakingList({
  items,
  locale,
  highlight = null,
  stacked = false,
}: {
  items: readonly MakingItem[];
  locale: Locale;
  highlight?: string | null;
  stacked?: boolean;
}) {
  const copy = getLibraryCopy(locale).making;
  const elapsed = getPlatformCopy(locale).library.waitingElapsed;
  return (
    <ul className={cn("grid min-w-0 gap-3", stacked ? null : "beside:grid-cols-2 2xl:grid-cols-3")}>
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
              <span className="relative block h-24 w-[3.375rem] shrink-0 overflow-hidden rounded-(--radius-md) bg-raised">
                {item.pictureUrl ? <StoredPicture src={item.pictureUrl} alt="" fill sizes="54px" loading="eager" className="object-cover" /> : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-body font-semibold">{item.name}</span>
                <span className="truncate text-body text-foreground">{copy[item.state]}</span>
                {moving ? (
                  <span className="truncate text-meta tabular-nums text-muted-foreground">
                    {item.elapsedMinutes ? `${plural(locale, item.elapsedMinutes, elapsed)} · ` : null}
                    {quick ? copy.usualFinishing : copy.usual}
                  </span>
                ) : null}
                {item.state === "filming" || item.state === "finishing" ? (
                  <Progress value={item.progress} locale={locale} aria-label={item.name} className="mt-1.5" />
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
  /// 说哪种语言（脚本还没写出来就是 null）、多少秒：同一件商品的几份脚本靠它们分开
  language: SpokenLanguage | null;
  durationSec: number;
  /// 留到哪一刻
  keptUntil: Date;
}

/// 摆出来几份，更早的收起来：没拍的脚本留两周，攒多了不能把成片挤到好几屏以下。
/// 只多出一份就不折：为一行另开一个折叠，比直接摆出来还占地方
const SCRIPTS_SHOWN = 3;

/**
 * 写好了还没拍的脚本：离开创作页之后，这里是回去的路。一张纸，一份一行：小图、名字、现在什么情况和还留几天、「接着做」，
 * 旁边一颗小的 × 是不要这一份了。
 */
export function ScriptList({ items, locale, now }: { items: readonly ScriptItem[]; locale: Locale; now: Date }) {
  const more = getPlatformCopy(locale).library.pendingStoryboard.more;
  const shown = items.length > SCRIPTS_SHOWN + 1 ? items.slice(0, SCRIPTS_SHOWN) : items;
  const older = items.slice(shown.length);
  return (
    <div className="x-panel min-w-0 overflow-hidden" data-testid="script-rows">
      <ScriptRows items={shown} only={items.length === 1} locale={locale} now={now} />
      {older.length > 0 ? (
        <details className="group/scripts border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-body text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 shrink-0 text-tertiary transition-transform duration-base group-open/scripts:rotate-180 motion-reduce:transition-none" aria-hidden />
            {plural(locale, older.length, more)}
          </summary>
          <div className="border-t border-border">
            <ScriptRows items={older} only={false} locale={locale} now={now} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

function ScriptRows({ items, only, locale, now }: { items: readonly ScriptItem[]; only: boolean; locale: Locale; now: Date }) {
  const { scripts: copy, languages } = getLibraryCopy(locale);
  const { pendingStoryboard: states, seconds } = getPlatformCopy(locale).library;
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => {
        const days = Math.floor((item.keptUntil.getTime() - now.getTime()) / DAY_MS);
        const kept = days > 0 ? plural(locale, days, copy.keptDays) : copy.keptToday;
        const state = states[item.status].replace("{ready}", String(item.readyFrames)).replace("{total}", String(item.totalFrames));
        return (
          <li key={item.id} className="flex min-w-0 flex-wrap items-center pr-1">
            <Link
              href={`/app/create?resume=${encodeURIComponent(item.id)}`}
              aria-label={`${copy.continue} · ${item.name}`}
              className="flex min-h-16 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-3 pr-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span className="relative block size-10 shrink-0 overflow-hidden rounded-(--radius-sm) bg-raised">
                {item.pictureUrl ? <StoredPicture src={item.pictureUrl} alt="" fill sizes="40px" loading="eager" className="object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium">{item.name}</span>
                <span className="line-clamp-2 text-pretty text-meta text-muted-foreground">{state}</span>
                {/* 这一行不截：窄屏上折成两行，「还留几天」看得全 */}
                <span className="block text-pretty text-meta tabular-nums text-muted-foreground" data-testid="script-facts">
                  {[item.language ? languages[item.language].name : null, seconds.replace("{n}", String(item.durationSec)), kept].filter(Boolean).join(" · ")}
                </span>
              </span>
              {/* 手机上另起一行，和字对齐：挤在右边的话，左边的字只剩一百像素宽 */}
              <span className="inline-flex shrink-0 items-center gap-1 text-body font-medium text-accent max-sm:basis-full max-sm:pl-[3.25rem]">
                {copy.continue}
                <ArrowRight className="size-4" aria-hidden />
              </span>
            </Link>
            <RemoveScriptButton id={item.id} name={item.name} last={only} copy={copy.remove} />
          </li>
        );
      })}
    </ul>
  );
}
