"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Copy, Download, MoreHorizontal, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { rememberWall } from "@/components/library/back-to-library";
import { HoverPreviewVideo } from "@/components/library/hover-preview-video";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StoredPicture } from "@/components/ui/stored-picture";
import { LOCALE_TAG, type Locale } from "@/i18n/config";
import type { LibraryCopy } from "@/i18n/library-copy";
import { dayStamp, groupByMonth } from "@/lib/library/library-view";
import { cn } from "@/lib/utils";

/** 墙上的一格。日期是 ISO 串：哪个月、哪一天，到了浏览器里按看的人的时区算。 */
export interface WallTile {
  id: string;
  href: string;
  /// 以前的批量成片和图文帖没有自己的页面：点开就是文件，开新标签页
  opensFile: boolean;
  name: string;
  /// 片里开头那句话（已经加好页面语言的引号）和它自己的语言；同一件商品的几条片靠它分开。没有口播就是 null
  line: { text: string; language: string | null } | null;
  madeAt: string;
  aspectRatio: string | null;
  videoUrl: string | null;
  pictureUrl: string | null;
  /// 「15 秒」这样写好的片长、语言的短写法；没有就不写
  length: string | null;
  language: string | null;
  liked: boolean;
  sample: boolean;
  changing: boolean;
  /// 下载下来叫什么（不带哪一天：那要按商家所在的时区算，在浏览器里接上）
  fileStem: string;
  download: string | null;
  /// 以前封装过品牌尾卡的那一版（封装入口已经下线，文件照旧能下）
  branded: string | null;
  postText: string | null;
}

/// 一格有多宽，对着下面那面墙的列数
const TILE_SIZES = "(min-width: 1024px) 14rem, (min-width: 640px) 32vw, 48vw";
/// 一打开就看得见的那几格，封面不等滚到才取
const FIRST_TILES = 6;

const noChanges = () => () => {};

function monthName(month: string, locale: Locale): string {
  const [year, index] = month.split("-").map(Number);
  const name = new Intl.DateTimeFormat(LOCALE_TAG[locale].html, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    Date.UTC(year, index - 1, 15),
  );
  return name.charAt(0).toLocaleUpperCase(LOCALE_TAG[locale].html) + name.slice(1);
}

/** 格子上只写几月几号：年份在上面那一行月份里，跨年的时候也不用每格都写。 */
function dayName(iso: string, locale: Locale, zone: "local" | "utc"): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale].html, { month: "short", day: "numeric", timeZone: zone === "utc" ? "UTC" : undefined }).format(new Date(iso));
}

/**
 * 做好的片：一面墙，新的在前，按月分开。片子自己的比例摆在一块安静的底上，鼠标移上去静音放。
 * 下载和复制发布文案在每一格名字旁边的小菜单里，不压在画面上，手机上不靠悬停。
 */
export function FinishedWall({ tiles, locale, copy }: { tiles: readonly WallTile[]; locale: Locale; copy: LibraryCopy["finished"] }) {
  /// 服务端不知道看的人在哪个时区，先按 UTC 分月；到了浏览器里换成本地的（只有月初月末那几条会挪）
  const zone = useSyncExternalStore(noChanges, () => "local" as const, () => "utc" as const);
  const months = groupByMonth(tiles, zone);

  async function copyPost(text: string) {
    const ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
    if (ok) toast.success(copy.copied);
    else toast.error(copy.copyFailed);
  }

  return (
    <div className="flex flex-col gap-8">
      {months.map(({ month, items }, group) => (
        <section key={month} aria-label={monthName(month, locale)} className="flex flex-col gap-4">
          <h3 className="text-body font-medium text-muted-foreground">{monthName(month, locale)}</h3>
          <ul className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {items.map((tile, index) => (
              <Tile key={tile.id} tile={tile} first={group === 0 && index < FIRST_TILES} locale={locale} zone={zone} copy={copy} onCopy={copyPost} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Tile({
  tile,
  first,
  locale,
  zone,
  copy,
  onCopy,
}: {
  tile: WallTile;
  first: boolean;
  locale: Locale;
  zone: "local" | "utc";
  copy: LibraryCopy["finished"];
  onCopy: (text: string) => void;
}) {
  const hasMenu = tile.download !== null || tile.branded !== null || tile.postText !== null;
  const fileName = `${tile.fileStem}-${dayStamp(tile.madeAt, zone)}`;
  const cover = tile.pictureUrl ? (
    <StoredPicture src={tile.pictureUrl} alt="" fill sizes={TILE_SIZES} loading={first ? "eager" : "lazy"} className="object-cover" />
  ) : null;
  return (
    <li className="group/tile min-w-0" data-library-row={tile.id}>
      <Link
        href={tile.href}
        {...(tile.opensFile ? { target: "_blank", rel: "noreferrer" } : {})}
        aria-label={`${copy.open} · ${tile.name}`}
        onClick={tile.opensFile ? undefined : () => rememberWall(tile.href)}
        className="block rounded-(--radius-lg) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {/* 底是一块 9:16 的安静的纸：竖片铺满，横片、方片照自己的比例居中，不裁 */}
        <span className="relative flex aspect-[9/16] items-center justify-center overflow-hidden rounded-(--radius-lg) bg-raised">
          <span
            className={cn(
              "relative block w-full overflow-hidden",
              tile.aspectRatio === "16:9" ? "aspect-video" : tile.aspectRatio === "1:1" ? "aspect-square" : tile.aspectRatio === "3:2" ? "aspect-[3/2]" : "h-full",
            )}
          >
            {tile.videoUrl ? <HoverPreviewVideo src={tile.videoUrl}>{cover}</HoverPreviewVideo> : cover}
          </span>
        </span>
      </Link>
      <div className="mt-2 flex min-w-0 items-start gap-1">
        <div className="min-w-0 flex-1">
          {tile.line ? (
            <>
              <p className="truncate text-body font-medium" title={tile.name}>{tile.name}</p>
              <p lang={tile.line.language ?? undefined} className="truncate text-body text-muted-foreground" title={tile.line.text}>{tile.line.text}</p>
            </>
          ) : (
            <p className="line-clamp-2 min-h-[2lh] text-pretty text-body font-medium" title={tile.name}>{tile.name}</p>
          )}
          <p className="flex min-w-0 items-center gap-x-1.5 text-meta tabular-nums text-muted-foreground">
            <span className="truncate">
              <time dateTime={tile.madeAt}>{dayName(tile.madeAt, locale, zone)}</time>
              {[tile.length, tile.language, tile.sample ? copy.sample : null].filter(Boolean).map((part) => ` · ${part}`)}
            </span>
            {tile.liked ? <ThumbsUp className="size-3.5 shrink-0 text-success" aria-label={copy.likedMark} /> : null}
          </p>
          {tile.changing ? <p className="text-meta text-accent">{copy.newVersion}</p> : null}
        </div>
        {hasMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`${copy.menu} · ${tile.name}`}
              className="-mr-2 -mt-1.5 flex size-11 shrink-0 items-center justify-center rounded-(--radius-pill) text-muted-foreground transition-colors hover:bg-raised hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-ring aria-expanded:bg-raised"
            >
              <MoreHorizontal className="size-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-52">
              {tile.download ? (
                <DropdownMenuItem render={<a href={tile.download} download={`${fileName}.mp4`} />} aria-label={`${copy.download} · ${tile.name}`}>
                  <Download aria-hidden />
                  {copy.download}
                </DropdownMenuItem>
              ) : null}
              {tile.branded ? (
                <DropdownMenuItem render={<a href={tile.branded} download={`${fileName}-brand.mp4`} />} aria-label={`${copy.downloadBranded} · ${tile.name}`}>
                  <Download aria-hidden />
                  {copy.downloadBranded}
                </DropdownMenuItem>
              ) : null}
              {tile.postText ? (
                <DropdownMenuItem onClick={() => onCopy(tile.postText!)} aria-label={`${copy.copyPost} · ${tile.name}`}>
                  <Copy aria-hidden />
                  {copy.copyPost}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </li>
  );
}
