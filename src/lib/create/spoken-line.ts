import { spokenLength, spokenLineFit, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 正在改的那句台词：第几个镜头（从 1 数）的第几句（从 0 数），现在写成了什么。 */
export interface SpokenLineEdit {
  shot: number;
  line: number;
  text: string;
}

/**
 * 边打边理：换行和直双引号会把脚本的格式撑坏，服务端不收，这里直接换成等价的写法。
 * 表情符号也拿掉：它会夹在台词里交给出片模型去「念」，字幕的字体也画不出来。
 */
export function typedSpokenLine(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, "")
    .replace(/\s*[\r\n\u2028\u2029]+\s*/gu, " ")
    .replaceAll('"', "'");
}

/** 这句能不能用：空着（只有标点也念不出来）、这一镜里说不完；null = 可以。和服务端保存时同一条规则。 */
export function spokenLineProblem(
  text: string,
  language: SpokenLanguage,
  seconds: number,
): "empty" | "too_long" | null {
  if (spokenLength(text, language).units === 0) return "empty";
  return spokenLineFit(text, language, seconds) === "too_long" ? "too_long" : null;
}
