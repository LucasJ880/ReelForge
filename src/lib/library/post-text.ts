import { firstClause } from "@/lib/library/display-title";
import { guessSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 发布用的文案和话题标签：照着片子里说的话和商家自己填的名字拼，用片子的语言。
 *
 * 不调模型，也不添一句片里没有的话——说得比片子多，就是替商家做他没做过的承诺。
 * 「#小店」「#shoplocal」这类套话标签同理：我们不知道是不是真的，不放。
 */
export interface FilmPost {
  caption: string;
  /** 带 #，可能是空的：拿不准就不放 */
  hashtags: string[];
}

export function buildFilmPost(film: {
  language: SpokenLanguage;
  /** 片里说的每一句，按先后 */
  lines: readonly string[];
  brandName: string | null;
  cta: string | null;
  /** 存好的商品名；没存过是 null */
  productName: string | null;
  /** 商家写的描述：没存过商品时从它的第一小句里取商品叫什么 */
  description: string;
}): FilmPost | null {
  const { language, lines, productName } = film;
  const brandName = film.brandName?.trim() || null;
  const signoff = [brandName, film.cta?.trim()].filter(Boolean).join(" · ");
  /// 开头那句单独一行（各平台折叠前只看得到它），收尾那句和品牌放最后
  const middle = joinLines(lines.slice(1, -1), language);
  const closing = lines.length > 1 ? lines.at(-1)! : "";
  const caption = [lines[0] ?? productName ?? "", middle, [closing, signoff].filter(Boolean).join("\n")]
    .filter(Boolean)
    .join("\n\n");
  if (!caption) return null;
  const tags = [
    brandName ? toTag(words(brandName)) : null,
    ...(productName ? nameTags(productName, language) : describedProductTags(film.description, language)),
  ].filter((tag): tag is string => tag !== null);
  const seen = new Set<string>();
  const hashtags = tags.filter((tag) => !seen.has(tag.toLocaleLowerCase()) && seen.add(tag.toLocaleLowerCase()));
  return { caption, hashtags };
}

function joinLines(lines: readonly string[], language: SpokenLanguage): string {
  const end = language === "zh-CN" ? "。" : ".";
  return lines
    .map((line) => (/[.!?。！？…]["”’»]?$/u.test(line) ? line : `${line}${end}`))
    .join(language === "zh-CN" ? "" : " ");
}

/// 撇号不断词：标签里写不了它，大家的写法是直接去掉（Brown's → Browns，l'avoine → lavoine）
function words(text: string): string[] {
  return text.normalize("NFC").replace(/(?<=\p{L})['’](?=\p{L})/gu, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** Maple & Clay Studio → #MapleClayStudio。太长的没人会点，不要。 */
function toTag(parts: readonly string[]): string | null {
  const body = parts.map((part) => part.charAt(0).toLocaleUpperCase() + part.slice(1)).join("");
  return body && Array.from(body).length <= 30 && /\p{L}/u.test(body) ? `#${body}` : null;
}

/// 法语里把两个名词连起来的小词：bougie de soja、tasse en céramique
const FRENCH_LINK = /^(?:de|d|du|des|en|à|au|aux)$/iu;

/** 商品名 → 全名一个标签，外加它属于哪一类：英语看最后两个词（soy candle），法语看开头（bougie de soja）。 */
function nameTags(name: string, language: SpokenLanguage): Array<string | null> {
  const parts = words(firstClause(name));
  if (language === "zh-CN") return [toTag(parts)];
  const full = parts.length <= 5 ? toTag(parts) : null;
  if (language === "fr-CA") return [full, toTag(parts.slice(0, FRENCH_LINK.test(parts[1] ?? "") ? 3 : 2))];
  return [full, toTag(parts.slice(-2))];
}

/// 描述的开头哪些字不算商品名（冠词、我们的）、到哪个词为止、哪些开头说明这句不是在讲商品（「帮我拍一条……」）
const DESCRIBED: Record<SpokenLanguage, { lead: RegExp; end: RegExp; notProduct: RegExp }> = {
  "en-CA": {
    lead: /^(?:(?:our|my|the|a|an|this|these|new)\s+)+/iu,
    end: /\s(?:from|for|with|in|on|at|by|to|of|that|which|who|and|or|is|are|was|made|poured|has|have|keeps?|holds?)\s/iu,
    notProduct: /^(?:i|we|you|it|it['’]s|they|there|here|please|make|create|film|shoot|show|video|ad|want|need|try|introducing|meet|get|looking|tired|say|do|does|did|can|is|are|how|what|why|when|who|where)\b/iu,
  },
  "fr-CA": {
    lead: /^(?:(?:notre|nos|mon|ma|mes|le|la|les|un|une|des|ce|cet|cette|ces)\s+|l['’])+/iu,
    end: /\s(?:pour|avec|dans|sur|qui|que|et|ou|est|sont|faite?s?|coulée?s?|fabriquée?s?|à\s+la|à\s+l['’])(?:\s|$)|\sà\sl['’]/iu,
    notProduct: /^(?:je|j['’]|nous|vous|tu|il|elle|on|c['’]est|voici|voilà|faites|faire|fais|créer|créez|crée|filmer|filmez|montrer|montrez|découvrez|essayez|besoin|fatigué|comment|pourquoi|quand|où|quoi)/iu,
  },
  "zh-CN": {
    lead: /^(?:这款|这个|这件|一款|新款)/u,
    end: /(?!)/u,
    notProduct: /^(?:我|你|您|请|帮|做|拍|给|想|要|用|在|把|让|有|是|怎么|为什么|如何|谁)/u,
  },
};

/** 没存过商品时：描述第一小句里的商品叫法，只有认得准才给。 */
function describedProductTags(description: string, language: SpokenLanguage): Array<string | null> {
  /// 描述和片子不是同一种语言（英文描述拍法语片）：商家的原话不能直接拿来发
  if (guessSpokenLanguage(description, language) !== language) return [];
  const rule = DESCRIBED[language];
  const phrase = firstClause(description).replace(rule.lead, "").split(rule.end)[0]?.trim() ?? "";
  /// 带逗号的是一串东西（「Mugs, bowls and plates」），拼不成一个商品名
  if (!phrase || rule.notProduct.test(phrase) || phrase.includes(",")) return [];
  if (language === "zh-CN") return Array.from(phrase).length <= 12 ? nameTags(phrase, language) : [];
  return words(phrase).length <= 5 ? nameTags(phrase, language) : [];
}
