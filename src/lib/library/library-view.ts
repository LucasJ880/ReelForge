import { libraryCardName } from "@/lib/library/group-rows";
import { matchesSearch } from "@/lib/library/search";
import { normalizeSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 成品库那面墙怎么摆：搜什么、筛什么都写在网址里（后退、刷新、另开一个标签页都还在），
 * 一行落在哪一栏、成片按哪个月归在一起。纯函数，页面、客户端组件和测试共用。
 */
export interface LibraryFilters {
  q: string;
  /// 存好的商品认编号（「商品」页的链接带的就是它），没存过的认描述里讲的那件东西叫什么
  product: string | null;
  language: SpokenLanguage | null;
  liked: boolean;
  /// 成片摆出来几条
  shown: number;
}

/// 一次摆出来几条成片：电脑上六列正好四排，手机上两列十二排
export const WALL_PAGE = 24;

/// 「还没开拍的脚本」那一栏的标题：移除一份之后焦点落在这里
export const SCRIPTS_HEADING_ID = "library-scripts";

type Params = Readonly<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value.trim() : "");

export function readLibraryFilters(params: Params): LibraryFilters {
  const shown = Number.parseInt(one(params.shown), 10);
  return {
    q: one(params.q),
    product: one(params.product) || null,
    language: normalizeSpokenLanguage(one(params.lang)),
    liked: one(params.liked) === "1",
    shown: Number.isFinite(shown) && shown > WALL_PAGE ? shown : WALL_PAGE,
  };
}

export function isFiltered(filters: LibraryFilters): boolean {
  return Boolean(filters.q || filters.product || filters.language || filters.liked);
}

/** 换一样筛选条件之后的网址。换了条件，「摆出来几条」从头算；只点「再看一些」才带着它。 */
export function libraryHref(filters: LibraryFilters, change: Partial<LibraryFilters> = {}): string {
  const next = { ...filters, shown: WALL_PAGE, ...change };
  const query = new URLSearchParams();
  if (next.q) query.set("q", next.q);
  if (next.product) query.set("product", next.product);
  if (next.language) query.set("lang", next.language);
  if (next.liked) query.set("liked", "1");
  if (next.shown > WALL_PAGE) query.set("shown", String(next.shown));
  const text = query.toString();
  return text ? `/app/library?${text}` : "/app/library";
}

/// 语言和片长怎么搜：三种界面语言里的叫法都认，法语商家搜「anglais」、中文商家搜「法语」都找得到
const LANGUAGE_WORDS: ReadonlyArray<readonly [SpokenLanguage, string]> = [
  ["en-CA", "english anglais 英语 英文 en"],
  ["fr-CA", "french français 法语 法文 fr"],
  ["zh-CN", "chinese mandarin chinois 中文 普通话 zh"],
];

const lengthWords = (seconds: number) => `${seconds}s ${seconds} s ${seconds} sec ${seconds} seconds ${seconds} secondes ${seconds}秒 ${seconds} 秒`;

export interface SearchableRow {
  id: string;
  title: string;
  source: "order" | "batch" | "post";
  product?: { id: string; name: string } | null;
  lines: readonly string[];
  language: SpokenLanguage | null;
  durationSec: number | null;
  liked: boolean;
}

/** 这一行过不过得了现在的搜索和筛选。搜得到：商品名、描述、片里说的每一句、语言、片长。 */
export function matchesLibraryFilters(row: SearchableRow, filters: LibraryFilters): boolean {
  if (filters.product && productKey(row) !== filters.product) return false;
  if (filters.language && row.language !== filters.language) return false;
  if (filters.liked && !row.liked) return false;
  return matchesSearch(filters.q, [
    row.product?.name,
    row.title,
    ...row.lines,
    LANGUAGE_WORDS.find(([language]) => language === row.language)?.[1],
    row.durationSec ? lengthWords(row.durationSec) : null,
    row.id,
  ]);
}

type ProductRow = Pick<SearchableRow, "title" | "source" | "product">;

function productKey(row: ProductRow): string {
  return row.product?.id ?? libraryCardName(row);
}

/** 筛选条里摆哪些商品：顺序照进来的行（最近做过的在前），后面是各有几条。 */
export function productChoices(rows: readonly ProductRow[]): Array<{ key: string; name: string; count: number }> {
  const choices = new Map<string, { key: string; name: string; count: number }>();
  for (const row of rows) {
    const key = productKey(row);
    const choice = choices.get(key) ?? { key, name: libraryCardName(row), count: 0 };
    choice.count += 1;
    choices.set(key, choice);
  }
  return [...choices.values()];
}

/** 哪个月的：`local` 按看的人所在的时区（浏览器里），`utc` 只在服务端先画一遍时用。 */
export function monthKey(iso: string, zone: "local" | "utc"): string {
  const at = new Date(iso);
  const [year, month] = zone === "utc" ? [at.getUTCFullYear(), at.getUTCMonth()] : [at.getFullYear(), at.getMonth()];
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/** 哪一天做的（2026-12-30），写进下载的文件名：按看的人所在的时区，晚上做的片不会记成第二天。 */
export function dayStamp(iso: string, zone: "local" | "utc"): string {
  const at = new Date(iso);
  const [year, month, day] = zone === "utc" ? [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()] : [at.getFullYear(), at.getMonth(), at.getDate()];
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 按月归在一起，顺序不动（进来时已经是新的在前）。 */
export function groupByMonth<Item extends { madeAt: string }>(items: readonly Item[], zone: "local" | "utc"): Array<{ month: string; items: Item[] }> {
  const groups: Array<{ month: string; items: Item[] }> = [];
  for (const item of items) {
    const month = monthKey(item.madeAt, zone);
    const last = groups.at(-1);
    if (last?.month === month) last.items.push(item);
    else groups.push({ month, items: [item] });
  }
  return groups;
}

/** 「正在做」那一栏里，这一行现在到哪一步了。排着队、停着的不算在动：不挂光、不写进度。 */
export function makingState(row: PlacedRow): "queued" | "filming" | "finishing" | "again" | "changing" {
  if (row.restitchInFlight) return "changing";
  if (row.redoInFlight) return "again";
  if (row.status === "assembling") return "finishing";
  return row.status === "generating" ? "filming" : "queued";
}

export interface PlacedRow {
  status: string;
  source: "order" | "batch" | "post";
  videoUrl: string | null;
  redoInFlight: boolean;
  restitchInFlight: boolean;
}

/**
 * 一行落在哪几栏。正在重拍、正在换字幕的成片两栏都在：旧的那一版照样能用，新的那一版正在做。
 * 没做成但留着能放的片算成片，商家不丢东西。
 */
export function wallPlaces(row: PlacedRow): { making: boolean; finished: boolean; failed: boolean; cancelled: boolean } {
  const playable = Boolean(row.videoUrl);
  const changing = row.redoInFlight || row.restitchInFlight;
  const finished = row.source === "post" ? row.status === "ready" : playable && (row.status === "ready" || row.status === "failed" || changing);
  const waiting = row.source !== "post" && !finished && ["planning", "generating", "assembling", "paused"].includes(row.status);
  return {
    making: waiting || (finished && changing),
    finished,
    failed: row.source !== "post" && row.status === "failed" && !playable,
    /// 自己取消的：不是没做成，不算进「有几条没做成」，但留在最后一栏里，重新开始的路才不丢
    cancelled: row.source === "order" && row.status === "cancelled" && !playable,
  };
}
