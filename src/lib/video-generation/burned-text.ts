/**
 * 烧进画面的字：换掉字体画不好的字符、量宽、断行、切句。字幕、片尾落款、「AI 生成」角标共用这一份。
 *
 * 为什么不交给 libass 自己换行：它只在空格处换，中文整句没有空格，字号一大就冲出画面；外文会剩一个词
 * 孤零零占一行，「49,99 $」「St. John's」会从中间断开。这里把每一行断好，写进 ASS 的就是成品。
 *
 * 纯函数、零依赖：独立的拼接脚本（scripts/stitch-runner.ts）和客户端的落款预览也在引。
 */

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";
const CJK_CHARACTER = new RegExp(`[${CJK}]`, "u");

export function hasCjk(value: string): boolean {
  return CJK_CHARACTER.test(value);
}

/** 中文为主的一句：英文句子里夹一个中文品牌名不算。 */
export function isMostlyCjk(value: string): boolean {
  const characters = Array.from(value);
  return characters.length > 0 && characters.filter(hasCjk).length / characters.length >= 0.3;
}

// ---------------------------------------------------------------------------
// 字符
// ---------------------------------------------------------------------------

/** 法语的空格规矩（魁北克用法）：; ! ? 前面不空；: 前、« » 里、% 和 $ 前是不断行的空格，千位之间也是。 */
export function frenchSpacing(text: string): string {
  return text
    .replace(/[\u202F\u2009]/gu, "\u00A0")
    .replace(/[^\S\n]+(?=[;!?])/gu, "")
    .replace(/(?<=\S)[^\S\n]*:(?=\s|$)/gu, "\u00A0:")
    .replace(/«[^\S\n]*/gu, "«\u00A0")
    .replace(/[^\S\n]*»/gu, "\u00A0»")
    .replace(/(?<=\d)[^\S\n]*(?=[%$€])/gu, "\u00A0")
    .replace(/(?<=\d) (?=\d{3}(?!\d))/gu, "\u00A0");
}

/** 弯引号、弯撇号、省略号换成直的。 */
const straightened = (text: string) => text.replace(/[’‘ʼ]/gu, "'").replace(/[“”„]/gu, '"').replace(/…/gu, "...");

/// 打包的字体里没有的欧洲字母（Ÿ、Š、ş、ł、ț……）烧出来是打叉的方框，换成不带附加符号的那个字母。
/// 法语其余的重音字母、越南语和拼音的字母它都有
const UNDRAWABLE_LATIN = /(?![ĀāĂăĐđĒēĚěĨĩĪīŃńŇňŌōŎŏŒœŨũŪūŬŭ])[\u0100-\u017F\u0200-\u024F]/gu;
const PLAIN_LETTERS: Record<string, string> = { Ł: "L", ł: "l", ı: "i" };
const plainLetter = (letter: string) => PLAIN_LETTERS[letter] ?? letter.normalize("NFD")[0];

/**
 * 上屏之前换掉字体画不好的字符：打包的是一份中文字体，弯引号、弯撇号、省略号都画成一个汉字那么宽
 * （L’été 中间空出一大截），表情符号和少数欧洲字母它没有、会烧成方框。只用在烧进画面的字上，字幕文件里保留原文。
 */
export function burnedText(text: string): string {
  const drawable = text
    .normalize("NFC")
    .replace(/[\p{Emoji_Presentation}❤✔✖\uFE0F\u200D]/gu, "")
    .replace(/[\u202F\u2009\u200A\u2007]/gu, "\u00A0")
    .replace(UNDRAWABLE_LATIN, plainLetter);
  return isMostlyCjk(drawable) ? drawable.replace(/(?<=\p{Script=Latin})[’‘](?=\p{Script=Latin})/gu, "'") : straightened(drawable);
}

// ---------------------------------------------------------------------------
// 量宽
// ---------------------------------------------------------------------------

/** 打包的那份字体整行高是字母高（1 em）的这么多倍；ASS 的 Fontsize 写的是整行高，所以字母比看上去的数字小 */
export const FONT_LINE_HEIGHT_EM = 1.448;

/// 打包的 Noto Sans SC Bold 的字宽（千分之一字号），从字体文件里量的；标点相近的归在一起、取宽的。
/// Regular 略窄，一律按 Bold 算：只会留多，不会出界
const LOWERCASE = [591, 644, 527, 644, 581, 372, 597, 640, 304, 306, 604, 315, 964, 641, 626, 644, 644, 437, 495, 421, 637, 576, 863, 562, 574, 511];
const UPPERCASE = [641, 681, 656, 714, 615, 585, 717, 757, 330, 568, 686, 578, 853, 749, 770, 667, 770, 682, 624, 625, 748, 619, 915, 627, 580, 613];
const OTHER_WIDTHS = new Map(
  (
    [
      [" \u00A0", 227],
      [".,:;'|", 325],
      ["!-()[]/\\", 387],
      ["?«»", 529],
      ["–_\"*", 574],
      ["0123456789$€£¢¥+=<>~#°", 590],
      ["&", 740],
      ["—œŒæÆ%", 981],
    ] as const
  ).flatMap(([characters, width]) => Array.from(characters, (character) => [character, width] as const)),
);

/** 一行字烧出来有多宽（单位：字号）。重音不占宽度；没列出来的按一个汉字宽算。 */
export function textWidthEm(text: string): number {
  let width = 0;
  for (const character of (hasCjk(text) ? text : straightened(text)).normalize("NFD")) {
    if (/\p{M}/u.test(character)) continue;
    if (/[a-z]/u.test(character)) width += LOWERCASE[character.charCodeAt(0) - 97];
    else if (/[A-Z]/u.test(character)) width += UPPERCASE[character.charCodeAt(0) - 65];
    else width += OTHER_WIDTHS.get(character) ?? 1000;
  }
  return width / 1000;
}

// ---------------------------------------------------------------------------
// 哪里能断
// ---------------------------------------------------------------------------

/** 一段不能拆开的字：一个外文词（连同它离不开的数字、单位、缩写），或一个汉字（连同后面的标点）。 */
interface Piece {
  text: string;
  /** 到下一段之间的字符：外文是空格，中文里什么都没有 */
  gap: "" | " ";
  /** 在这一段后面断开有多难看；0 = 一句话正好说完 */
  cost: number;
}

const NEVER = Number.POSITIVE_INFINITY;

/** 后面跟着号码 / 人名 / 地名才完整的缩写 */
const LEADS_TO_NUMBER = /^["'«(]*(?:no|nos|n°)\.?$/iu;
const LEADS_TO_NAME = /^["'«(]*(?:(?:[Dd]r|[Mm]rs?|[Mm]s|[Pp]rof|[Ss]te?|[Ss]ts|[Vv]ol|[Ee]xt|[Aa]pt|[Ee]nv|[Aa]pprox)\.|(?:[Mm]mes?|[Mm]lles?|MM)\.?|\p{Lu}\.)$/u;
/** 跟在名字后面的街道、公司后缀（King St.、Home Goods Co.） */
const ENDS_NAME = /^(?:St|Ave?|Blvd|Boul|Rd|Dr|Ln|Hwy|Inc|Ltd|Ltée|Co|Corp|Jr|Sr)\.?[,.;:!?]*$/u;
/** 跟在数字后面的单位 */
const UNIT = /^(?:m[lmg²]?|[ck][mgl]|cm[²³]|[lgsh]|oz|lbs?|po|pi|ft|in|min|sec|x|×|°?[cf]|[ap]\.?m\.?)[,.;:!?)]*$/iu;
/** 引出下一个词组的词：在它前面断开最自然，在它后面断开像话没说完 */
const STARTS_PHRASE = new Set(
  (
    "to in on at by for from with without and or but if when than into over under " +
    "à au aux en dans sur sous avec sans pour par et ou mais ni qui que chez vers dès"
  ).split(" "),
);
/** 后面一定还有话的其它虚词：不在它后面断 */
const LEADS_ON = new Set(
  (
    "a an the of your our my his her its their this that these those no not very so as is are be was you we they i he she it every each just only one two " +
    "le la les un une des du de ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs ne pas plus très si est sont se on nous vous il elle ils elles je tu"
  ).split(" "),
);
/** 多半是前面那个动词的宾语（keep you warm、get it today） */
const OBJECT = new Set(["you", "it", "them", "us", "me", "him"]);
const functionWord = (word: string) => word.toLowerCase().replace(/^["'«(]+/u, "");

/** 两个外文词之间断开有多难看。 */
function breakCost(word: string, next: string): number {
  /// 单独写的标点跟着前面走；价格、数量、地址、称呼拆开就读不懂
  if (/^[–—-]$/u.test(next) || /^[%$€£¢°:;!?»)]/u.test(next) || /^[«($€£#]$/u.test(word)) return NEVER;
  if (/\d$/u.test(word) && (/^\d/u.test(next) || UNIT.test(next))) return NEVER;
  if (/^(?:[x×h]|n°)$/iu.test(word) && /^\d/u.test(next)) return NEVER;
  if (LEADS_TO_NUMBER.test(word) && /^#?\d/u.test(next)) return NEVER;
  if (LEADS_TO_NAME.test(word) && /^["'«(]*[\p{Lu}\d]/u.test(next)) return NEVER;
  if (/^["'«(]*\p{Lu}.*[\p{L}\d]$/u.test(word) && ENDS_NAME.test(next)) return NEVER;

  const nextIsLowercase = /^["'«(]*\p{Ll}/u.test(next);
  if (/[.!?…]["'»)]*$/u.test(word) && !nextIsLowercase) return 0;
  if (/[,;:!?–—]["'»)]*$/u.test(word)) return 1;
  if (STARTS_PHRASE.has(functionWord(word)) || LEADS_ON.has(functionWord(word))) return 6;
  if (STARTS_PHRASE.has(functionWord(next))) return 2;
  if (/\d$/u.test(word)) return 6;
  return OBJECT.has(functionWord(next)) ? 4 : 3;
}

const CJK_OPENING = "（【《〈「『“‘(\\[«";
const CJK_CLOSING = "，。！？；：、）】》〉」』”’…—～,.!?;:)\\]»%";
const CJK_PIECE = new RegExp(
  `[${CJK_OPENING}]*(?:[${CJK}]|[^${CJK}${CJK_OPENING}${CJK_CLOSING}]+(?:[.,:’'][^${CJK}${CJK_OPENING}${CJK_CLOSING}]+)*|.)[${CJK_CLOSING}]*`,
  "gu",
);

/** 只跟在别的字后面的中文虚词：一行不从它们开头 */
const CJK_TRAILING = /^[的地得了着过们吗呢吧啊呀嘛]$/u;

/**
 * 中文里的一串字拆到单字（标点跟着前面的字走）。断在词中间比断在词之间难看；
 * 分词常把「下单」拆成两个单字，所以挨着单字的词边界也算难看一点。
 */
function cjkPieces(run: string): Piece[] {
  const wordEnds = new Map<number, number>();
  if (typeof Intl.Segmenter === "function") {
    const words = Array.from(new Intl.Segmenter("zh", { granularity: "word" }).segment(run));
    words.forEach(({ index, segment }, position) => {
      const next = words[position + 1]?.segment ?? "";
      if (CJK_TRAILING.test(next)) return;
      const single = [segment, next].filter((word) => word.length === 1 && !CJK_TRAILING.test(word)).length;
      wordEnds.set(index + segment.length, 3 + single);
    });
  }
  let end = 0;
  return (run.match(CJK_PIECE) ?? []).map((text) => {
    end += text.length;
    const cost = /[。！？!?][”’」』）)]*$/u.test(text) ? 0 : /[，、；：,;:][”’」』）)]*$/u.test(text) ? 1 : (wordEnds.get(end) ?? 7);
    return { text, gap: "" as const, cost };
  });
}

function piecesOf(text: string): Piece[] {
  /// 不断行的空格不在这里断
  const words = text.split(/[^\S\u00A0]+/u).filter(Boolean);
  const pieces: Piece[] = [];
  let pending = "";
  words.forEach((word, index) => {
    const next = words[index + 1];
    const cost = next === undefined ? 0 : breakCost(word, next);
    if (cost === NEVER) {
      pending += `${word} `;
      return;
    }
    const whole = `${pending}${word}`;
    pending = "";
    pieces.push(...(hasCjk(whole) ? cjkPieces(whole) : [{ text: whole, gap: "" as const, cost }]));
    /// 词尾那一段和下一个词之间是空格；中文段的结尾照它自己的标点算
    const last = pieces[pieces.length - 1];
    last.gap = next === undefined ? "" : " ";
    if (next === undefined) last.cost = 0;
  });
  return pieces;
}

function joinPieces(pieces: ReadonlyArray<Piece>, from: number, to: number): string {
  return pieces
    .slice(from, to)
    .map((piece, index, range) => (index + 1 < range.length ? piece.text + piece.gap : piece.text))
    .join("");
}

// ---------------------------------------------------------------------------
// 排成两行
// ---------------------------------------------------------------------------

/** 这一段最多排两行：第二行从哪一段开始（等于 to = 一行就够）、最宽的那行多宽、断得有多难看。 */
function wrapRange(
  pieces: ReadonlyArray<Piece>,
  from: number,
  to: number,
  maxEm: number,
): { breakAt: number; widthEm: number; cost: number } {
  const whole = textWidthEm(joinPieces(pieces, from, to));
  if (whole <= maxEm) return { breakAt: to, widthEm: whole, cost: 0 };
  let best = { breakAt: to, widthEm: whole, cost: NEVER };
  for (let breakAt = from + 1; breakAt < to; breakAt++) {
    const first = textWidthEm(joinPieces(pieces, from, breakAt));
    const second = textWidthEm(joinPieces(pieces, breakAt, to));
    const widthEm = Math.max(first, second);
    /// 放得下的比断得好不好、两行齐不齐、有没有一个词孤零零占一行；都放不下就只比谁窄（之后缩字号）
    const { cost: breakCost, gap } = pieces[breakAt - 1];
    const lonely = gap === " " && breakCost > 1 && (breakAt === from + 1 || breakAt === to - 1);
    const cost = widthEm <= maxEm ? breakCost + 4 * ((first - second) / maxEm) ** 2 + (lonely ? 2 : 0) : 1_000 + widthEm;
    if (cost < best.cost) best = { breakAt, widthEm, cost };
  }
  return best;
}

export interface BurnedTextLayout {
  lines: string[];
  /** 字号要缩到几成才放得下；1 = 不用缩 */
  scale: number;
}

/** 在最合适的地方折成两行；一行就够的不折。 */
function wrapText(text: string, maxEm: number): string[] {
  const pieces = piecesOf(text);
  const { breakAt } = wrapRange(pieces, 0, pieces.length, maxEm);
  return [joinPieces(pieces, 0, breakAt), joinPieces(pieces, breakAt, pieces.length)].filter(Boolean);
}

/**
 * 把一条字排进给定的行宽（单位：字号）：最多两行，两行还放不下（一个特别长的词）就缩字号，绝不出界。
 * 返回的行已经换掉画不好的字符，转义之后就能写进 ASS。自己带着换行的（wholeSpokenLine）照它的断法。
 * minScale：为了少折一行、或者折在更好的地方，字可以缩到这个比例；缺省不缩。
 */
export function layoutBurnedText(text: string, maxEm: number, minScale = 1): BurnedTextLayout {
  const burned = burnedText(text);
  const lines = burned.includes("\n") ? burned.split("\n") : wrapText(burned, maxEm / minScale);
  return { lines, scale: Math.min(1, maxEm / Math.max(...lines.map(textWidthEm), 0.001)) };
}

// ---------------------------------------------------------------------------
// 切成几条字幕
// ---------------------------------------------------------------------------

/** 比这还窄的半句话（十来个字母、五个汉字）单独上屏像漏了字 */
const SHORTEST_EM = 5.4;
/** 念出来的词；一个汉字算一个。 */
const SPOKEN_WORD = new RegExp(`[${CJK}]|[\\p{L}\\p{N}][^\\s${CJK}]*`, "gu");

/**
 * 一句台词切成几条字幕，每条排得进两行。挑总代价最小的切法：先在句子、逗号、词组的边界断，各条长短相近；
 * 不留一个词或十来个字符的尾巴（一句完整的短句除外）。
 */
export function splitSpokenLine(line: string, maxEm: number): string[] {
  const pieces = piecesOf(line);
  const count = pieces.length;
  const best: Array<{ cost: number; from: number }> = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= count; to++) {
    best[to] = { cost: NEVER, from: to - 1 };
    for (let from = to - 1; from >= 0; from--) {
      const text = joinPieces(pieces, from, to);
      const wrap = wrapRange(pieces, from, to, maxEm);
      if (wrap.widthEm > maxEm && to - from > 1) break;
      const wholeSentence = (from === 0 || pieces[from - 1].cost === 0) && pieces[to - 1].cost === 0;
      const leftover = (text.match(SPOKEN_WORD)?.length ?? 0) < 2 || (textWidthEm(text) < SHORTEST_EM && !wholeSentence);
      const cost =
        best[from].cost +
        (from === 0 ? 0 : pieces[from - 1].cost) +
        3 +
        6 * (textWidthEm(text) / (maxEm * 2)) ** 2 +
        Math.min(wrap.cost, 10) / 2 +
        /// 本可以断在句末、逗号的地方却没断
        pieces.slice(from, to - 1).reduce((sum, piece) => sum + (piece.cost === 0 ? 4 : piece.cost === 1 ? 1 : 0), 0) +
        (leftover && to - from < count ? 20 : 0);
      if (cost < best[to].cost) best[to] = { cost, from };
    }
  }
  const chunks: string[] = [];
  for (let to = count; to > 0; to = best[to].from) chunks.unshift(joinPieces(pieces, best[to].from, to));
  return chunks;
}

/** 整句不切开，排成两行（中间是换行）；排不进这个行宽返回 null。 */
export function wholeSpokenLine(line: string, maxEm: number): string | null {
  const rows = wrapText(line, maxEm);
  return rows.every((row) => textWidthEm(row) <= maxEm) ? rows.join("\n") : null;
}
