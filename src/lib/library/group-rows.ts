import { libraryDisplayTitle, libraryHeadline } from "@/lib/library/display-title";

/**
 * 成品库里一条片叫什么、片里说了什么：存好的商品用商品名，没存过取描述的第一层意思。
 * 纯函数、不引服务端模块。
 */
export interface NamedLibraryRow {
  title: string;
  source: "order" | "batch" | "post";
  /// 这条片拍的是哪件存好的商品；没存过就没有
  product?: { id: string; name: string } | null;
}

/** 批量成片的标题是「商品名 #序号 · 模板名」，名字只看商品名。 */
function productText(row: Pick<NamedLibraryRow, "title" | "source">): string {
  return row.source === "batch" ? row.title.split(/\s#\d+/u)[0] ?? row.title : row.title;
}

export function libraryGroupName(row: NamedLibraryRow): string {
  return row.product?.name ?? libraryHeadline(productText(row));
}

/**
 * 墙上那一格写的名字：存好的商品用商品名；没存过的写描述的第一句（放得下两行），
 * 「…soy candle, lavender…」和「…soy candle, vanilla…」这样开头一样的两件商品才分得开。筛选条里的商品也用它。
 */
export function libraryCardName(row: NamedLibraryRow): string {
  return row.product?.name ?? libraryDisplayTitle(productText(row));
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
