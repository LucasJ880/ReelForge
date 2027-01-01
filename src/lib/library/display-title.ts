/**
 * 成品库、成片页与「做好了」提示里的标题都从这里取：商家那段描述的第一层意思。
 *
 * 长度按占多宽算，不按字数：汉字和全角标点算 2，其余算 1。以前数 22 个字——中文是一整句，
 * 英文、法文却只剩「Our handmade soy candl…」：半个词，而且几件不同的商品截出来一模一样。
 */

/** 标题最多占多宽（约 22 个汉字 / 44 个字母）：手机上成品库的卡片正好两行。 */
export const TITLE_MAX_WIDTH = 44;

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const WORD_CHAR = /[\p{L}\p{M}\p{N}'’-]/u;
/// 句末：中文句号、问号叹号（连着的引号、括号算在这一句里）、换行，或「词 + 点 + 空格」。
/// 点前面不到三个字母的是缩写（Dr. / No. 5 / 350 ml.），不算断句
const SENTENCE_END = /(?<=[。！？!?；;]["”’」』)）]?)(?!["”’」』)）。！？!?])\s*|(?<=(?:\p{L}{3}|[^\p{L}\s])\.)\s+|\s*\n\s*/u;
/// 小句：逗号、冒号、顿号、破折号；数字中间的（1,000、3:1）不算
const CLAUSE_END = /[，：、—]|(?<!\d)[,:]|[,:](?!\d)|\s[-–·]\s/u;

function charWidth(char: string): number {
  return WIDE.test(char) ? 2 : 1;
}

export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width;
}

/** 截到这么宽以内，加省略号；断在一个外文词中间就退回这个词前面（整段只有一个长词才硬断）。 */
export function truncateAtWord(text: string, maxWidth: number): string {
  if (displayWidth(text) <= maxWidth) return text;
  const chars = Array.from(text);
  let end = 0;
  for (let width = charWidth(chars[0]); width <= maxWidth; width += charWidth(chars[end])) end += 1;
  const inWord = (index: number) => index >= 0 && WORD_CHAR.test(chars[index]) && !WIDE.test(chars[index]);
  if (inWord(end)) {
    let start = end;
    while (inWord(start - 1)) start -= 1;
    if (start > 0) end = start;
  }
  return `${chars.slice(0, end).join("").replace(/[\s,，、;；:：·–—-]+$/u, "")}…`;
}

/** 这几个字能不能单独当标题：至少四个汉字或两个外文词。「New!」「我们」这样的半句话不行。 */
function standsAlone(text: string): boolean {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.match(/[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{M}\p{N}'’-]*/gu)?.length ?? 0;
  return han + words * 2 >= 4;
}

export function splitSentences(text: string): string[] {
  return text.normalize("NFC").trim().split(SENTENCE_END).filter((part) => part?.trim());
}

/** 描述的第一句（去掉句尾的标点）；第一句只有一两个字（「New!」）就连着下一句。 */
export function firstSentence(title: string): string {
  let text = "";
  for (const sentence of splitSentences(title)) {
    /// 接在全角标点后面不留空格
    text += text && !WIDE.test(text.at(-1) ?? "") ? ` ${sentence}` : sentence;
    if (standsAlone(text)) break;
  }
  return text.replace(/[^\S\n]+/gu, " ").replace(/(?<!\.)[.。；;]$/u, "");
}

/** 第一句，过长在词的边界截断。整段描述由调用处放在 title 属性里。 */
export function libraryDisplayTitle(title: string, maxWidth = TITLE_MAX_WIDTH): string {
  return truncateAtWord(firstSentence(title), maxWidth);
}

/** 第一句里的第一小句（到第一个逗号 / 冒号为止）：通常就是商品名，或这条片在讲什么。 */
export function firstClause(title: string): string {
  const sentence = firstSentence(title);
  const clause = sentence.split(CLAUSE_END)[0]?.trim() ?? "";
  return standsAlone(clause) ? clause : sentence;
}

/** 卡片和成片页的大标题：第一句放得下就是第一句；放不下取它的第一小句，还放不下才截断。 */
export function libraryHeadline(title: string, maxWidth = TITLE_MAX_WIDTH): string {
  const sentence = firstSentence(title);
  return displayWidth(sentence) <= maxWidth ? sentence : truncateAtWord(firstClause(title), maxWidth);
}
