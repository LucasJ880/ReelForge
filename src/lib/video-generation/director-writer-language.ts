/**
 * 导演写手里跟着语言走的部分：示例草稿的台词与场景卡、用户消息里的语速 / 市场 / 怎么说话、不能凭空说的话。
 * 怎么拍与语言无关，那些规矩在 director-writer.ts 的系统提示词里；这里改一种语言，不动另外两种。
 *
 * 为什么示例也要换语言：模型照着示例学得最多。以前只有一份普通话的示例，英文片、法语片都是看着它写的。
 */
import { SPOKEN_LINE_ENDING_SEC, SPOKEN_LINE_LEAD_SEC } from "@/lib/video-generation/director-plan";
import { guessSpokenLanguage, SPOKEN_LANGUAGE_PROFILES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 示例草稿（四个镜头）里跟着台词语言走的部分。 */
export const EXAMPLE_SPEECH: Record<SpokenLanguage, { voice: string; lines: readonly [string, string, string, string] }> = {
  "en-CA": {
    voice: "a bright young female voice speaking Canadian English, upbeat and close-mic",
    lines: ["Cold hands again?", "Wrap up, and you're warm.", "So soft, and it doesn't shed.", "Bring one home."],
  },
  "fr-CA": {
    voice: "a bright young female voice speaking Québec French, upbeat and close-mic",
    lines: ["Les mains gelées?", "On s'emmitoufle, et on a chaud.", "Toute douce, et sans peluches.", "La tienne t'attend."],
  },
  "zh-CN": {
    voice: "a bright young female voice speaking Mandarin, upbeat and close-mic",
    lines: ["一到冬天，手脚冰凉？", "羊羔绒贴身，一裹就暖。", "细绒面顺滑，不掉毛。", "今天就带走！"],
  },
};

/** 示例草稿里给商家看的部分：场景卡与每个镜头一句话，跟商家的界面语言走。 */
export const EXAMPLE_CARD: Record<
  SpokenLanguage,
  {
    scenario: { who: string; where: string; moment: string; trouble: string; after: string; emotion: string };
    notes: readonly [string, string, string, string];
  }
> = {
  "en-CA": {
    scenario: {
      who: "A young woman who is always cold, buying for herself",
      where: "The living-room sofa",
      moment: "A cold winter day at home",
      trouble: "Stiff, cold hands",
      after: "Wrapped up, she lets go",
      emotion: "Her warm, easy smile",
    },
    notes: [
      "She rubs her cold hands",
      "Wrapped up on the sofa, she smiles",
      "Close-up: a palm strokes the soft pile",
      "The folded blanket on the sofa",
    ],
  },
  "fr-CA": {
    scenario: {
      who: "Une jeune femme frileuse, qui l'achète pour elle",
      where: "Le sofa du salon",
      moment: "Une journée d'hiver à la maison",
      trouble: "Les mains raides de froid",
      after: "Emmitouflée, elle se détend",
      emotion: "Son sourire, bien au chaud",
    },
    notes: [
      "Elle frotte ses mains gelées",
      "Emmitouflée sur le sofa, elle sourit",
      "Gros plan : la paume sur le poil doux",
      "La couverture pliée sur le sofa",
    ],
  },
  "zh-CN": {
    scenario: {
      who: "怕冷的年轻女性，自己买自己用",
      where: "家里客厅的沙发上",
      moment: "冬天，屋里也冷",
      trouble: "手冻得发僵",
      after: "裹上毯子，整个人松下来、笑了",
      emotion: "她暖和放松的表情",
    },
    notes: ["搓着冻僵的手", "裹着毯子靠在沙发上，笑了", "手掌抚过绒面的特写", "毯子叠好放在沙发上，定格"],
  },
};

/** 场景卡与每镜说明用哪种语言写（提示词里的叫法）。 */
export const CARD_LANGUAGE_NAME: Record<SpokenLanguage, string> = {
  "en-CA": "English",
  "fr-CA": "French",
  "zh-CN": "Simplified Chinese",
};

/** 写进用户消息的语速：每秒多少，换算成 2 秒 / 3 秒的镜头和结尾那一镜最多几个词（字）。 */
export function speechPaceBrief(language: SpokenLanguage): string {
  const { unit, comfortablePerSec, maxPerSec, maxSyllablesPerSec } = SPOKEN_LANGUAGE_PROFILES[language];
  const fits = (seconds: number) => Math.floor(maxPerSec * (seconds - SPOKEN_LINE_LEAD_SEC));
  return [
    `${comfortablePerSec} ${unit}s per second comfortable, ${maxPerSec} the limit`,
    `at most ${fits(2)} ${unit}s in a 2 s shot, ${fits(3)} in a 3 s shot, ${fits(3 - SPOKEN_LINE_ENDING_SEC)} in a 3 s last shot, which ends half a second before the film does`,
    ...(maxSyllablesPerSec === null ? [] : ["a word of four or more syllables counts as two"]),
  ].join("; ");
}

/// 出片模型和写手都是照着一家中国家纺品牌的片子磨出来的：不写明市场，房子、插座、街景、节日就听天由命
const CANADA_MARKET =
  "MARKET: Canada. Homes are ordinary, lived-in Canadian houses, condos and apartments with North American fixtures and flat-blade outlets. People are everyday Canadians of varied ages and backgrounds, never a stereotype. Season: the one the brief implies, otherwise neutral indoor daylight. Sizes and prices exactly as the brief gives them, temperatures in °C. No holiday the brief does not name. For children's products, speak to the parent. Keep these out, without mentioning them: readable street signs and licence plates, flags, maple leaves, moose, Mounties.";

/**
 * 这条片给谁看、话怎么说。普通话片不写：那套规矩本来就是照着中文片磨的，别动它。
 * 法语是直接写出来的魁北克法语，不是从英文译的：词、称呼、标点都和法国不一样，译出来的腔调当地人一听就知道。
 */
export const AUDIENCE_BRIEF: Record<SpokenLanguage, string | null> = {
  "en-CA": `${CANADA_MARKET}
LINES: Canadian English, the way a friendly shopkeeper talks: contractions, short everyday words, "you" and "we". They become captions, so spell them the Canadian way (colour, centre, grey, cozy) and use local words where they fit (toque, not beanie). Prices as $24.99. Unless the description says it, never claim: guaranteed, proven, recommended by doctors or experts, eco-friendly, non-toxic, organic, made in Canada, the best, the warmest or any other "-est" in Canada.`,
  "fr-CA": `${CANADA_MARKET}
LINES: written directly in Québec French, never translated from English: short everyday sentences with "on" and "ça", the way people here talk. "tu" for everyday products, "vous" for services and high-end goods, or whichever the description uses; the same one from start to finish. Words from here: magasiner, fin de semaine, tuque, mitaines, chandail, espadrilles, sofa, souper (the evening meal), cellulaire, en solde. Never the France ones: shopping, week-end, bonnet, moufles, pull, baskets, canapé, portable, du coup, trop bien. No joual, no swearing, no English word that has an everyday French one. They become captions: accents on capitals too (À, É), no space before ? or !, prices as 24,99 $, times as 9 h 30. Unless the description says it, never claim: garanti, prouvé, recommandé par des médecins, écologique, non toxique, biologique, fabriqué au Canada, fait au Québec, le meilleur, numéro un.`,
  "zh-CN": null,
};

/** 去掉重音、统一撇号和大小写：法语词的变形和「É」都能用普通字母的规则认。 */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").replace(/’/gu, "'").toLowerCase();
}

/// 没做过的测试不能说成做过
const TESTED =
  /\bwe(?:'ve| have)? tested\b|\bput (?:it|this|them) to the test\b|\b(?:our )?tests? (?:show|prove)s?\b|\bpass(?:es|ed) (?:the|every|our) test\b|\b(?:on l'a|on les a|nous l'avons|nous avons) teste(?:e|s|es)?\b|\bles tests? (?:montrent?|prouvent?)\b|实测/u;

/// 中文片：商家自己的原话里有这个词才可以念（一个词对一个词，不放宽）
const MANDARIN_CLAIMS =
  /最好|最佳|最强|全网最低|销量第一|行业第一|全国第一|第一品牌|顶级|国家级|世界级|100%|百分百|根治|治愈|治疗|疗效|药用|医用级|永不|绝对|\bbest\b|#1|\bno\.? ?1\b|\bnumber one\b|\bguaranteed?\b|\bcures?\b|\bclinically\b|\bmedical[- ]grade\b|\bmiracle\b/giu;

/**
 * 英文片、法语片：一条 = 一种不能凭空说的话，三种语言写在一起——商家用哪种语言说过都算说过
 *（中文描述配英文片、英文描述配法语片都很常见）。匹配的是 fold 之后的字，所以不写重音。
 */
const CLAIMS: readonly RegExp[] = [
  TESTED,
  /(?<!\b(?:its|their|your) )\bbest\b(?! (?:part|bit|thing|way|time|friends?|with|when|for|served|enjoyed|worn)\b)|\bmeilleure?s?\b(?! (?:amie?s?|moment|humeur|partie|facon)\b)|最好|最佳|最强|顶级/u,
  /#1\b|\bno\.? ?1\b|\bnumber one\b|\btop[- ]rated\b|\bbest[- ]?sell(?:ing|ers?)\b|\bnumero (?:un|1)\b|\bn° ?1\b|第一|销量/u,
  /\bguarantee[ds]?\b|\bgaranti(?:e|s|es|r|t)?\b|保证|质保|保修|包退|包换/u,
  /\bcure[ds]?\b|\bheal(?:s|ing)?\b|\bgueri(?:t|r|s|e|son|ssent)?\b|根治|治愈|治疗|疗效|药用/u,
  /\bclinically\b|\bmedical[- ]grade\b|\bcliniquement\b|\bde qualite medicale\b|临床|医用/u,
  /\b(?:doctor|dermatologist|dentist|vet|veterinarian|paediatrician|pediatrician|expert)s?[- ](?:recommended|approved|tested)\b|\b(?:recommended|approved) by (?:\w+ )?(?:doctors?|dermatologists?|dentists?|vets?|veterinarians?|pa?ediatricians?|experts?)\b|\b(?:recommande|approuve|teste)e?s? par (?:\w+ )?(?:medecins?|dermatologues?|dentistes?|veterinaires?|pediatres?|experts?)\b|医生|皮肤科|牙医|兽医|专家/u,
  /\bproven\b|\bscientifically\b|\blab[- ]tested\b|\bprouvee?s?\b|\bscientifiquement\b|\bteste(?:e|s|es)? en laboratoire\b|实验|检测|验证|证明/u,
  /\brisk[- ]free\b|\bno risk\b|\bsans (?:aucun )?risque\b|[无零]风险/u,
  /\bmiracles?\b|\bmiraculous\b|\bmiraculeu(?:x|ses?)\b|奇迹/u,
  /\b100 ?%|\bcent pour cent\b|\bone hundred per ?cent\b|百分百/u,
  /\beco[- ]?friendly\b|\bsustainabl[ey]\b|\becologiques?\b|\becoresponsables?\b|环保|可持续/u,
  /\bzero[- ]waste\b|\bzero dechet\b|零(?:废弃|浪费)/u,
  /\bbiodegradables?\b|\bcompostables?\b|降解|堆肥/u,
  /\bcarbon[- ]neutral\b|\bcarboneutres?\b|碳中和/u,
  /\bnon[- ]?toxic\b|\bnon[- ]toxiques?\b|无毒/u,
  /\bchemical[- ]free\b|\b(?:no|without) (?:harsh )?chemicals\b|\bsans produits? chimiques?\b|无(?:化学|添加)|不含化学/u,
  /\borganic\b|\bbiologiques?\b|\bbio\b|有机/u,
  /\bmade in (?:canada|quebec)\b|\bcanadian[- ]made\b|\bproduct of canada\b|\b(?:fabrique|fait|concu|cousu|tricote)e?s? au (?:canada|quebec)\b|\bproduit du (?:canada|quebec)\b|加拿大(?:制造|生产|本地|手工)|魁北克(?:制造|生产|手工)/u,
  /\bthe (?:most \w+|only|(?!forest|harvest|rest|west|nest|guest)[a-z]{3,}est)\b[^.!?]{0,40}\b(?:in (?:canada|quebec|the (?:world|country|province))|on the market)\b|\bl[ea]s? (?:plus \w+|seule?s?)\b[^.!?]{0,40}\b(?:au|du) (?:canada|quebec|monde|pays|marche)\b|全网|全国|世界级|国家级/u,
];

/**
 * 买家、测评人、专家的口吻，和星级、评价。旁白永远是品牌自己在说话：编一个买家出来说「我买了」是假评价，
 * 担责任的是商家。只有商家自己交来的口播稿里写着，才照念。
 */
const BORROWED_VOICE: readonly RegExp[] = [
  /\bi(?:'ve| have)? (?:just |finally |already |never )?(?:bought|ordered|purchased|tried|tested|owned|returned|switched|been (?:using|wearing)|used|love (?:it|this|mine)|swear by)\b/u,
  /\bas (?:a|an|your) (?:customer|buyer|shopper|reviewer|doctor|dermatologist|dentist|nutritionist|expert)\b/u,
  /\b(?:my|our|an?) honest (?:review|opinion|verdict)\b|\bmy (?:review|verdict)\b/u,
  /\b(?:[1-5](?:[.,]\d)?|four|five)[- ]stars?\b|\bstar rating\b|\breviews?\b|\btestimonials?\b/u,
  /\b(?:customers?|buyers?|shoppers?|users?|reviewers?) (?:say|said|love|rave|swear|agree|report|told|tell)\b/u,
  /\bj'(?:ai|avais) (?:deja |enfin )?(?:achete|commande|essaye|teste|adopte|recu|craque)\b|\bje l(?:'ai|es ai) (?:achete|commande|essaye|teste|adopte)e?s?\b|\bj'(?:utilise|adore)\b/u,
  /\ben tant que (?:client|acheteu(?:r|se)|medecin|dermatologue|expert)e?\b|\bmon (?:avis|verdict|test)\b/u,
  /\bavis (?:de |des |de nos )?(?:client|verifie|acheteur)(?:e?s)?\b|\b(?:[1-5](?:[.,]\d)?|quatre|cinq) etoiles?\b|\btemoignages?\b/u,
  /\b(?:nos|les|mes) (?:client|acheteur|utilisateur)(?:e?s)? (?:disent|adorent|racontent|recommandent|sont)\b/u,
  /我(?:自己|也|就)?(?:买|下单|入手|试用?|测试?|用)(?:了|过)|亲测|自用(?:了|过|款)|回购|好评|五星|[1-5](?:\.\d)?星|真实评价|买家(?:说|都|秀)|(?:客户|顾客|用户)(?:说|都说|反馈)/u,
];

/** 台词里说了、商家自己却没说过的绝对化 / 健康 / 环保 / 产地说法（原样返回那几个字）。 */
export function unsupportedClaims(line: string, language: SpokenLanguage, merchantText: string): string[] {
  const spoken = fold(line);
  const source = fold(merchantText);
  const byRule = (rules: readonly RegExp[]) =>
    rules.flatMap((rule) => {
      const claim = spoken.match(rule)?.[0];
      return claim && !rule.test(source) ? [claim] : [];
    });
  if (language !== "zh-CN") return byRule(CLAIMS);
  const own = merchantText.toLowerCase();
  return [...(line.match(MANDARIN_CLAIMS) ?? []).filter((claim) => !own.includes(claim.toLowerCase())), ...byRule([TESTED])];
}

/** 台词用了买家 / 测评人 / 专家的口吻，或报了评价和测试；没有返回 null。`script` = 商家自己交来的口播稿。 */
export function borrowedVoice(line: string, script: string | undefined): string | null {
  const spoken = fold(line);
  const own = script ? fold(script) : "";
  for (const rule of BORROWED_VOICE) {
    const phrase = spoken.match(rule)?.[0];
    if (phrase && !rule.test(own)) return phrase;
  }
  return null;
}

const BODY_PRODUCT =
  /\b(?:skin ?care|acne|wrinkles?|anti[- ]?aging|hair (?:loss|growth)|weight loss|lose weight|slimming|supplements?|pain relief)\b|\b(?:soins? (?:de la peau|du visage)|rides|perte de (?:poids|cheveux)|minceur|maigrir)\b|护肤|祛痘|祛斑|美白|抗皱|减肥|瘦身|减脂|生发|脱发|保健品|止痛/u;

/** 卖的是不是身体上的变化（护肤、健康、减重，按商家自己的话认）：这类商品不能拍用前用后。 */
export function sellsBodyResults(merchantText: string): boolean {
  return BODY_PRODUCT.test(fold(merchantText));
}

/** 这段话明显是哪种语言；太短、只有专名这类看不出来的返回 null。 */
export function evidentLanguage(text: string): SpokenLanguage | null {
  /// 看不出来时 guessSpokenLanguage 跟着第二个参数走：换两个不同的兜底结果一样，才说明是字里看出来的
  const guess = guessSpokenLanguage(text, "en-CA");
  return guess === guessSpokenLanguage(text, "fr-CA") ? guess : null;
}

/// voice 里点名的语言；没点名不算错（出片提示词里会由代码写明）
const VOICE_LANGUAGE: Record<SpokenLanguage, RegExp> = {
  "en-CA": /\benglish\b/iu,
  "fr-CA": /\bfrench\b|\bfran[cç]ais/iu,
  "zh-CN": /\bmandarin\b|\bchinese\b|\bputonghua\b/iu,
};

/** voice 点名了别的语言、却没点这条片要用的那种。 */
export function voiceNamesOtherLanguage(voice: string, language: SpokenLanguage): boolean {
  if (VOICE_LANGUAGE[language].test(voice)) return false;
  return Object.values(VOICE_LANGUAGE).some((pattern) => pattern.test(voice));
}
