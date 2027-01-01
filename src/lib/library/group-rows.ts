import { firstSentence, libraryDisplayTitle, libraryHeadline } from "@/lib/library/display-title";
import { guessSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 成品库按商品分组（2026-11-17）。之前是一张平铺的大网格：同一件商品的几条片标题一模一样、分不出谁是谁，
 * 做得多了往前翻就是一堆重复的卡片。现在每件商品一栏，栏里按时间倒序排它的几条片；每条片用开头那句台词来区分。
 * 纯函数、不引服务端模块。
 */

export interface GroupableLibraryRow {
  id: string;
  title: string;
  source: "order" | "batch" | "post";
  isShowcase: boolean;
  updatedAt: Date;
  /// 这条片拍的是哪件存好的商品；没存过就没有
  product?: { id: string; name: string } | null;
}

export interface LibraryProductGroup<Row extends GroupableLibraryRow> {
  key: string;
  /// 这一栏的名字：存好的商品名，没存过就是描述在讲什么
  name: string;
  /// 只读样片（不是访问者自己的片）单独成栏
  isShowcase: boolean;
  /// 时间倒序
  rows: Row[];
  latest: Date;
}

/** 批量成片的标题是「商品名 #序号 · 模板名」，归栏只看商品名。 */
function productText(row: Pick<GroupableLibraryRow, "title" | "source">): string {
  return row.source === "batch" ? row.title.split(/\s#\d+/u)[0] ?? row.title : row.title;
}

export function libraryGroupName(row: Pick<GroupableLibraryRow, "title" | "source" | "product">): string {
  return row.product?.name ?? libraryHeadline(productText(row));
}

/**
 * 归栏的键：存好的商品认商品，其余认完整的第一句。不能拿显示用的短标题当键——
 * 几件不同的商品开头几个词相同，会被并成一栏。
 */
function groupKey(row: GroupableLibraryRow): string {
  const product = row.product ? `product:${row.product.id}` : firstSentence(productText(row)).toLocaleLowerCase();
  return `${row.isShowcase ? "showcase" : "own"}:${product}`;
}

/** 按商品分组：栏按「最近做过的在前」排，样片栏永远放最后。 */
export function groupLibraryRows<Row extends GroupableLibraryRow>(rows: readonly Row[]): LibraryProductGroup<Row>[] {
  const groups = new Map<string, LibraryProductGroup<Row>>();
  for (const row of rows) {
    const key = groupKey(row);
    const group = groups.get(key);
    if (group) {
      group.rows.push(row);
      if (row.updatedAt > group.latest) group.latest = row.updatedAt;
    } else {
      groups.set(key, { key, name: libraryGroupName(row), isShowcase: row.isShowcase, rows: [row], latest: row.updatedAt });
    }
  }
  const list = [...groups.values()];
  const names = list.map((group) => group.name);
  for (const group of list) {
    /// 两件商品的短名字一样（「Our handmade soy candle, lavender…」和「…, vanilla…」）：把第一句写长一点，好认出谁是谁
    if (!group.rows[0].product && names.filter((name) => name === group.name).length > 1) {
      group.name = libraryDisplayTitle(productText(group.rows[0]));
    }
    group.rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  return list.sort((a, b) =>
    a.isShowcase === b.isShowcase ? b.latest.getTime() - a.latest.getTime() : a.isShowcase ? 1 : -1,
  );
}

/** 从后期快照里读口播稿；没开口播、没有稿子、快照读不懂 → null。 */
export function spokenScript(postProduction: unknown): string | null {
  if (!postProduction || typeof postProduction !== "object") return null;
  const audio = (postProduction as { audio?: unknown }).audio;
  const voiceover = audio && typeof audio === "object" ? (audio as { voiceover?: unknown }).voiceover : null;
  if (!voiceover || typeof voiceover !== "object") return null;
  const { enabled, script } = voiceover as { enabled?: unknown; script?: unknown };
  return enabled === true && typeof script === "string" && script.trim() ? script.trim() : null;
}

/** 这条片开头说的那句话：同一件商品的几条片靠它区分。 */
export function firstSpokenLine(postProduction: unknown): string | null {
  const script = spokenScript(postProduction);
  return script ? libraryDisplayTitle(script) || null : null;
}

const QUOTES: Record<SpokenLanguage, readonly [string, string]> = {
  "zh-CN": ["「", "」"],
  "en-CA": ["“", "”"],
  "fr-CA": ["«\u00a0", "\u00a0»"],
};

/** 给片里说的那句话加引号：用那句话自己的语言的引号，和界面语言无关。 */
export function quoteSpokenLine(line: string): string {
  const [open, close] = QUOTES[guessSpokenLanguage(line, "en-CA")];
  return `${open}${line}${close}`;
}
