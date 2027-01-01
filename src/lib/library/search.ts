/** 搜索不计较大小写和重音：手机上打「erable」「boeuf」，也找得到「érable」「bœuf」。 */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replaceAll("œ", "oe").replaceAll("æ", "ae");
}

/** 搜的每个词都在这些文字里就算找到，词不用挨着；什么都没搜就全都算。 */
export function matchesSearch(query: string, texts: ReadonlyArray<string | null | undefined>): boolean {
  const target = plain(texts.filter(Boolean).join("\n"));
  return plain(query).split(/\s+/u).every((word) => target.includes(word));
}
