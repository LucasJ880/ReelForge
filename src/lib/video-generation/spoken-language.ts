/**
 * 台词用哪种语言念：全站唯一的定义（创作页、写手、出片提示词、字幕、语音识别都从这里取）。
 *
 * 以前没有这个字段，全靠「描述里有没有汉字」猜：法语商家拿到英文片；英文描述里带一个中文品牌名，
 * 整条片就变成普通话。现在由商家在创作页选，选了就存进镜头脚本，后面每一步都读存下来的那个。
 *
 * 客户端安全：零依赖、纯函数。
 */
export const SPOKEN_LANGUAGES = ["en-CA", "fr-CA", "zh-CN"] as const;
export type SpokenLanguage = (typeof SPOKEN_LANGUAGES)[number];

export interface SpokenLanguageProfile {
  /** 写进英文提示词里的叫法 */
  promptName: string;
  /** 交给出片模型的口音说明 */
  accent: string;
  /** 语速按什么数 */
  unit: "word" | "character";
  /** 每秒从容 / 最多说多少（unit） */
  comfortablePerSec: number;
  maxPerSec: number;
  /** 每秒最多几个音节；长词多的句子词数不超、照样说不完。中文一字一音节，不另算 */
  maxSyllablesPerSec: number | null;
}

export const SPOKEN_LANGUAGE_PROFILES: Record<SpokenLanguage, SpokenLanguageProfile> = {
  "en-CA": {
    promptName: "Canadian English",
    accent: "a natural Canadian accent",
    unit: "word",
    comfortablePerSec: 2.5,
    maxPerSec: 3,
    maxSyllablesPerSec: 5.4,
  },
  "fr-CA": {
    promptName: "Québec French",
    accent: "a natural Québec accent, not a France one",
    unit: "word",
    comfortablePerSec: 2.3,
    maxPerSec: 2.8,
    maxSyllablesPerSec: 6.2,
  },
  "zh-CN": {
    promptName: "Mandarin Chinese",
    accent: "standard Mandarin",
    unit: "character",
    comfortablePerSec: 3.5,
    maxPerSec: 4.5,
    maxSyllablesPerSec: null,
  },
};

/** 读存下来的 / 别处传来的语言。旧记录里的 en-US 按加拿大英语读；认不出的回 null，由调用方决定。 */
export function normalizeSpokenLanguage(value: unknown): SpokenLanguage | null {
  if (typeof value !== "string") return null;
  const tag = value.trim().toLowerCase();
  if (tag.startsWith("en")) return "en-CA";
  if (tag.startsWith("fr")) return "fr-CA";
  if (tag.startsWith("zh")) return "zh-CN";
  return null;
}

/** 只在一种语言里常见的虚词：两边都有的（on、plus、a……）不收，免得互相抵消。 */
const FRENCH_WORDS = new Set(
  "le la les des une du et est pour avec dans sur qui votre vos nos notre cette ces très aux au nous vous sont pas où leur chez sous fait faits faite faites à sans ne se il elle ils elles mais tout toute tous toutes".split(" "),
);
const ENGLISH_WORDS = new Set(
  "the and of for with is are in to your our this that it made from by you we an at its be have has when into them they not but all every my so".split(" "),
);
const FRENCH_ELISION = /^(?:l|d|c|j|n|s|qu|jusqu|lorsqu)['’]\p{L}/iu;

/**
 * 从商家写的话猜语言：只用来给选择框定一个起始值，以及给没有这个字段的旧请求兜底。
 * 汉字要比外文词多才算中文——英文描述里夹一个中文品牌名，仍然是英文。
 */
export function guessSpokenLanguage(text: string, uiLocale: string): SpokenLanguage {
  const fallback = normalizeSpokenLanguage(uiLocale) ?? "en-CA";
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.normalize("NFC").match(/[\p{Script=Latin}\p{M}]+(?:['’][\p{Script=Latin}\p{M}]+)*/gu) ?? [];
  if (han === 0 && words.length === 0) return fallback;
  if (han > words.length) return "zh-CN";

  let french = 0;
  let english = 0;
  for (const word of words) {
    const lower = word.toLowerCase();
    if (FRENCH_WORDS.has(lower) || FRENCH_ELISION.test(lower)) french++;
    else if (ENGLISH_WORDS.has(lower)) english++;
    else if (/[àâçèéêëîïôœùûÿ]/u.test(lower)) french += 0.5;
  }
  if (french > english) return "fr-CA";
  if (english > french) return "en-CA";
  return fallback === "zh-CN" ? "en-CA" : fallback;
}

export interface SpokenLength {
  /** 词数（中文是字数） */
  units: number;
  /** 音节数的估计；中文等于字数 */
  syllables: number;
}

/** 数字念出来有多长：按位数估（24 → twenty-four，$24.99 → twenty-four ninety-nine）。 */
function numberLength(token: string): SpokenLength {
  const digits = token.match(/\d/gu)?.length ?? 0;
  const symbols = token.match(/[$€£%]/gu)?.length ?? 0;
  return { units: Math.max(1, Math.ceil(digits * 0.75)) + symbols, syllables: Math.ceil(digits * 1.4) + symbols * 2 };
}

function wordSyllables(word: string, language: SpokenLanguage): number {
  const plain = word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const groups = plain.match(/[aeiouy]+/gu)?.length ?? 0;
  if (groups <= 1) return 1;
  /// 词尾的哑音 e：hope / robe 不多一拍；-le（table）在英语里要念
  const silent =
    language === "fr-CA" ? /[^aeiouy]e(?:s|nt)?$/u.test(plain) : /[^aeiouyl]es?$|[aeiouy]les?$|[^aeiouydt]ed$/u.test(plain);
  return Math.max(1, groups - (silent ? 1 : 0));
}

/** 一句台词念出来有多长。创作页边改边提示、写手检查、口播字数提示用的是同一个数法。 */
export function spokenLength(text: string, language: SpokenLanguage): SpokenLength {
  const normalized = text.normalize("NFC");
  const total: SpokenLength = { units: 0, syllables: 0 };
  const add = (length: SpokenLength) => {
    total.units += length.units;
    total.syllables += length.syllables;
  };
  for (const token of normalized.match(/\p{Script=Han}|[$€£]?\d[\d.,:]*\s?[%$€£]?|[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu) ?? []) {
    if (/^\p{Script=Han}$/u.test(token)) add({ units: 1, syllables: 1 });
    else if (/\d/u.test(token)) add(numberLength(token));
    else {
      for (const part of token.split("-")) {
        const syllables = wordSyllables(part, language);
        /// 中文里夹的外文词按音节折成字：一个 Hydro 差不多占两个字的时间
        add({ units: language === "zh-CN" ? syllables : 1, syllables });
      }
    }
  }
  return total;
}

/** 这么多秒里最多说得完几个词（中文是几个字）：给界面显示「最多 N 个词」。 */
export function spokenUnitLimit(language: SpokenLanguage, seconds: number): number {
  return Math.max(0, Math.floor(seconds * SPOKEN_LANGUAGE_PROFILES[language].maxPerSec));
}

/** 一句台词放进这么多秒里：从容 / 有点赶 / 说不完。 */
export function spokenLineFit(text: string, language: SpokenLanguage, seconds: number): "ok" | "tight" | "too_long" {
  const profile = SPOKEN_LANGUAGE_PROFILES[language];
  const { units, syllables } = spokenLength(text, language);
  if (units === 0) return "ok";
  if (seconds <= 0) return "too_long";
  /// 短句全是短词时按词数算会冤枉（"Rinse it cool, use it again." 六个词才七个音节，1.75 秒说得完）：上限多给一个词
  if (units > seconds * profile.maxPerSec + 1) return "too_long";
  if (profile.maxSyllablesPerSec !== null && syllables > seconds * profile.maxSyllablesPerSec + 1) return "too_long";
  return units > seconds * profile.comfortablePerSec + 0.5 ? "tight" : "ok";
}
