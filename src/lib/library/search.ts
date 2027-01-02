/**
 * 搜的词和被搜的文字都先过这一道，两边才对得上：
 * - 大小写和重音不算数：手机上打「erable」「boeuf」，也找得到「érable」「bœuf」；
 * - 撇号只认一种：iPhone 打出来的是「’」，商家写描述时多半是「'」；
 * - 别的标点都当空格（引号、连字符、句号）：「soy-candle」「mug.」「"Nordic"」照样找得到；$ 和 % 留着（价格、折扣）。
 */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .replace(/[’‘ʼ`´]/gu, "'")
    .replace(/[^\p{L}\p{N}$%']+/gu, " ")
    .trim();
}

/** 搜的每个词都在这些文字里就算找到，词不用挨着；什么都没搜就全都算。 */
export function matchesSearch(query: string, texts: ReadonlyArray<string | null | undefined>): boolean {
  const target = plain(texts.filter(Boolean).join("\n"));
  return plain(query).split(" ").every((word) => target.includes(word));
}
