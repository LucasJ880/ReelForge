import { normalizeSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 机器视频任务指定的台词语言，记在描述的最后一行。任务表里没有放它的列，这一期也不加列；
 * 和「换个开头」以前的做法一样，写的时候加一行，用的时候认出来拿掉，写手和商家都看不到它。
 */
const NOTE = /\n\[spoken-language: ([a-zA-Z-]+)\]$/u;

export function withSpokenLanguageNote(description: string, language: SpokenLanguage | null | undefined): string {
  return language ? `${description}\n[spoken-language: ${language}]` : description;
}

export function readSpokenLanguageNote(description: string): {
  description: string;
  spokenLanguage: SpokenLanguage | null;
} {
  const note = NOTE.exec(description);
  return note
    ? { description: description.slice(0, note.index), spokenLanguage: normalizeSpokenLanguage(note[1]) }
    : { description, spokenLanguage: null };
}
