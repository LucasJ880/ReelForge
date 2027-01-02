import { firstClause } from "@/lib/library/display-title";
import { spokenText } from "@/lib/video-generation/burned-text";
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
  /// 法语的标点照魁北克的排法（和烧在片子上的字幕一样）：? 前不空，冒号前、« » 里、$ 和 % 前是不换行的空格
  return { caption: spokenText(caption, language), hashtags };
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

/** Maple & Clay Studio → #MapleClayStudio。商家自己写了大小写的词照原样（iPhone、eBay）。太长的没人会点，不要。 */
function toTag(parts: readonly string[]): string | null {
  const body = parts
    .map((part) => (part === part.toLocaleLowerCase() ? part.charAt(0).toLocaleUpperCase() + part.slice(1) : part))
    .join("");
  return body && Array.from(body).length <= 30 && /\p{L}/u.test(body) ? `#${body}` : null;
}

/// 分量、尺寸、件数不是商品叫什么：「Soy candle 250 g」「口水巾三条装」。没写单位的数字留着（No. 5、2027 calendar）
const MEASURE =
  /(?<![\p{Script=Latin}\p{N}])\d+(?:[.,/]\d+)?\s*(?:[x×]\s*\d+(?:[.,]\d+)?\s*)*(?:%|["”″]|[\s-]*(?:kg|g|mg|lbs?|oz|ml|cl|l|cm|mm|m|ft|inch(?:es)?|po|packs?|pk|pcs?|ct|pièces?|paquets?|克|千克|公斤|斤|毫升|升|厘米|毫米|米|寸|条|只|个|件|包|盒|瓶|片|支)(?![\p{L}\p{N}]))|[\d一二两三四五六七八九十]+[条只个件包盒瓶片支]装/giu;

/// 名字里有没有法语的痕迹。同一家店的商品名常常一种语言、片子另一种：拿法语的规矩去切英文名，切出来的是 #HandPoured、#DeSoya
const FRENCH_MARK = /[àâçèéêëîïôœùûÿ]|(?<!\p{L})(?:(?:de|du|des|la|le|les|au|aux|pour|avec|sans)(?!\p{L})|[dl]['’]\p{L})/iu;

/** 英语：属于哪一类看最后两个词（soy candle、fleece blanket）。 */
function englishKind(name: string): readonly string[] {
  const parts = words(name.replace(/^(?:the|a|an)\s+/iu, ""));
  if (parts.some((part) => /^(?:and|or)$/iu.test(part))) return [];
  const [third = "", second = ""] = [parts.at(-3), parts.at(-2)];
  /// 「Out of the Blue」：整句才是名字，最后一个词不是类别
  if (/^(?:the|a|an)$/iu.test(second)) return [];
  /// 「Bar of soap」「Ready to eat granola」「3 in 1 charger」「Salt of the Earth soap」：最后两个词连不成一个类别，只留最后一个
  const loose = /^(?:of|to|in|on|at|\d+)$/iu.test(second) || /^(?:to|the|a|an)$/iu.test(third);
  const kind = parts.slice(loose ? -1 : -2);
  /// 「Mapleleaf No. 7」的「No7」是型号，拿来当标签就成了别人家的牌子
  return kind.some((part) => /\p{N}/u.test(part)) ? [] : kind;
}

/// 放在名词前面的形容词：« petite chandelle » 要的是 chandelle；« grand-mère » 是一个词，不拆
const FRENCH_BEFORE_NOUN = /^(?:(?:petite?s?|grande?s?|gros(?:se|ses)?|mini|belles?|beaux?|bonnes?|bons?|jolie?s?|nouvelles?|nouveaux?)\s+)+(?=\S)/iu;
/// 把两个名词连起来的小词：bougie de soja、tasse en céramique、miel de la Mauricie
const FRENCH_LINK = /^(?:de|d|du|des|en|à|au|aux|la|le|les)$/iu;

/** 法语：属于哪一类看开头（bougie de soja、tasse en céramique）。 */
function frenchKind(name: string): readonly string[] {
  const parts = words(name.replace(FRENCH_BEFORE_NOUN, ""));
  let end = 1;
  while (end < parts.length - 1 && FRENCH_LINK.test(parts[end]!)) end += 1;
  return parts.slice(0, end + 1);
}

/// tail = 往后说的不是商品本身：「… from Peterborough」「… with lid」「… in a tin」« … coulée à la main »
const NAMING = {
  "en-CA": { kind: englishKind, tail: /\s(?:from|for|with|without|by|(?:in|on)\s+(?:a|an|the))\s.*$/iu },
  "fr-CA": {
    kind: frenchKind,
    tail: /\s(?:(?:pour|avec|sans|dans|sur|par|chez|et|ou|faite?s?|coulée?s?|fabriquée?s?)\s.*|à\s+(?:la|l['’]).*)$/iu,
  },
};

/**
 * 商品名 → 全名一个标签，外加它属于哪一类（soy candle、bougie de soja）；名字不是片子那种语言的只要全名。
 * 连文字都不是一种的（英语、法语片配中文名，普通话片配拉丁字母的名字）不给：整段文案底下挂一个读的人看不懂的标签，商家每次都得手动删。
 */
function nameTags(name: string, language: SpokenLanguage): Array<string | null> {
  const phrase = firstClause(name).replace(MEASURE, " ");
  const full = words(phrase);
  const han = /\p{Script=Han}/u.test(phrase);
  if (language === "zh-CN") return han ? [toTag(full)] : [];
  if (han) return [];
  const { kind, tail } = NAMING[language];
  const product = phrase.replace(tail, "");
  const wholeName = [full, words(product)].find((parts) => parts.length <= 5);
  const sameLanguage = FRENCH_MARK.test(phrase) === (language === "fr-CA");
  return [wholeName ? toTag(wholeName) : null, sameLanguage ? toTag(kind(product)) : null];
}

/// 描述的开头哪些字不算商品名（冠词、我们的）、到哪个词为止、哪些开头说明这句不是在讲商品（「帮我拍一条……」）
const DESCRIBED: Record<SpokenLanguage, { lead: RegExp; end: RegExp; notProduct: RegExp }> = {
  "en-CA": {
    lead: /^(?:(?:our|my|the|a|an|this|these|new)\s+)+/iu,
    end: /\s(?:from|for|with|in|on|at|by|to|that|which|who|and|or|is|are|was|made|poured|has|have|can|will|let|lets|keeps?|holds?|smells?|burns?|lasts?|comes?|gives?|feels?|looks?|works?|helps?|makes?|stays?)\s/iu,
    notProduct: /^(?:i|we|you|it|it['’]s|they|there|here|please|make|create|film|shoot|show|video|ad|want|need|try|introducing|meet|get|looking|tired|say|do|does|did|can|is|are|how|what|why|when|who|where)\b/iu,
  },
  "fr-CA": {
    lead: /^(?:(?:notre|nos|mon|ma|mes|le|la|les|un|une|des|ce|cet|cette|ces)\s+|l['’])+/iu,
    end: /\s(?:pour|avec|dans|sur|qui|que|et|ou|est|sont|a|ont|se|ne|vous|nous|faite?s?|coulée?s?|fabriquée?s?|sent|sentent|brûle(?:nt)?|dure(?:nt)?|tient|tiennent|garde(?:nt)?|donne(?:nt)?|vient|viennent|aide(?:nt)?|reste(?:nt)?|à\s+la|à\s+l['’])(?:\s|$)|\sà\sl['’]/iu,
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
