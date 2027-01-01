import assert from "node:assert/strict";
import test from "node:test";
import { buildVideoPrompt, directorSpokenLanguage } from "../src/lib/video-generation/director-plan";
import { DIRECTOR_OPENING_BRIEFS } from "../src/lib/video-generation/director-style-briefs";
import {
  __test__,
  buildDirectorWriterUserMessage,
  directorWriterInputSchema,
  writeDirectorJob,
  type DirectorDraft,
  type DirectorWriterCompleter,
  type DirectorWriterInput,
} from "../src/lib/video-generation/director-writer";
import { borrowedVoice, evidentLanguage, sellsBodyResults, speechPaceBrief, unsupportedClaims, voiceNamesOtherLanguage } from "../src/lib/video-generation/director-writer-language";
import { WRAPS_EN_INPUT, WRAPS_FR_INPUT, wrapsEnglishDraft, wrapsFrenchDraft } from "./fixtures/director-drafts-canada";

/**
 * 写手的三种语言（2026-12-31）：加拿大英语、魁北克法语、普通话。全部用假的模型函数，不触网；
 * 这里只证明「给模型的话」和「收回来的稿子怎么查」，写得好不好要等真机。
 */

function replay(...replies: unknown[]): { complete: DirectorWriterCompleter; users: string[]; systems: string[] } {
  const users: string[] = [];
  const systems: string[] = [];
  const complete: DirectorWriterCompleter = async ({ user, system }) => {
    users.push(user);
    systems.push(system);
    const reply = replies[Math.min(users.length - 1, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    return structuredClone(reply);
  };
  return { complete, users, systems };
}

function edited(draft: DirectorDraft, change: (draft: DirectorDraft) => void): DirectorDraft {
  change(draft);
  return draft;
}

/** 把第 N 个镜头（从 1 数）的台词换掉，音效不动。 */
function withLine(draft: DirectorDraft, shot: number, line: string): DirectorDraft {
  return edited(draft, (copy) => void (copy.shots[shot - 1]!.sound = `A soft tap; the voice says "${line}"`));
}

function evaluate(draft: DirectorDraft, input: DirectorWriterInput) {
  const evaluation = __test__.evaluateDraft(draft, directorWriterInputSchema.parse(input), { jobId: "language-test", maxVideoPhotos: 8 });
  assert.equal(evaluation.kind, "checked", evaluation.kind === "invalid" ? evaluation.problems.join(" | ") : "");
  if (evaluation.kind !== "checked") throw new Error("unreachable");
  return evaluation;
}

// ---------------------------------------------------------------------------
// 用哪种语言
// ---------------------------------------------------------------------------

test("没说用哪种语言就按描述猜：法语描述写法语片，英文描述里夹一个中文品牌名仍是英文片；场景卡跟描述走", () => {
  assert.equal(directorWriterInputSchema.parse(WRAPS_FR_INPUT).spokenLanguage, "fr-CA");
  assert.equal(directorWriterInputSchema.parse(WRAPS_EN_INPUT).spokenLanguage, "en-CA");
  const branded = directorWriterInputSchema.parse({ ...WRAPS_EN_INPUT, description: `${WRAPS_EN_INPUT.description} 暖窝家居.` });
  assert.equal(branded.spokenLanguage, "en-CA");
  /// 老板用中文写描述、片子念英文：话是英文，给他看的场景卡还是中文
  const mixed = directorWriterInputSchema.parse({ ...WRAPS_EN_INPUT, description: "蜂蜡保鲜布三条装，手温一捂就贴合，可以反复用。", spokenLanguage: "en-CA" });
  assert.deepEqual([mixed.spokenLanguage, mixed.cardLanguage], ["en-CA", "zh-CN"]);
  /// 界面语言给了就听界面的
  assert.equal(directorWriterInputSchema.parse({ ...WRAPS_FR_INPUT, cardLanguage: "en-CA" }).cardLanguage, "en-CA");
});

test("用户消息按语言交代语速、市场和怎么说话；普通话片不加加拿大那一段", () => {
  const french = buildDirectorWriterUserMessage(WRAPS_FR_INPUT);
  assert.match(french, /Spoken lines: Québec French \(fr-CA\)\. Pace: 2\.3 words per second comfortable, 2\.8 the limit; at most 4 words in a 2 s shot/u);
  assert.match(french, /Merchant's language \(scenario card and notes\): French/u);
  assert.match(french, /MARKET: Canada\./u);
  assert.match(french, /written directly in Québec French, never translated from English/u);
  assert.match(french, /magasiner, fin de semaine/u);
  assert.match(french, /prices as 24,99 \$/u);

  const english = buildDirectorWriterUserMessage(WRAPS_EN_INPUT);
  assert.match(english, /Spoken lines: Canadian English \(en-CA\)\. Pace: 2\.5 words per second comfortable, 3 the limit/u);
  assert.match(english, /colour, centre, grey/u);
  assert.doesNotMatch(english, /Québec French/u);

  const mandarin = buildDirectorWriterUserMessage({ ...WRAPS_EN_INPUT, spokenLanguage: "zh-CN" });
  assert.match(mandarin, /Spoken lines: Mandarin Chinese \(zh-CN\)\. Pace: 3\.5 characters per second comfortable, 4\.5 the limit; at most 7 characters in a 2 s shot/u);
  assert.doesNotMatch(mandarin, /MARKET:/u);
});

test("语速换算成每种镜头最多几个词：结尾那一镜要留半秒，所以更短", () => {
  assert.equal(
    speechPaceBrief("en-CA"),
    "2.5 words per second comfortable, 3 the limit; at most 5 words in a 2 s shot, 8 in a 3 s shot, 6 in a 3 s last shot, which ends half a second before the film does; a word of four or more syllables counts as two",
  );
  assert.doesNotMatch(speechPaceBrief("zh-CN"), /syllables/u);
});

test("开场和商家自己的口播稿各有一段：开场盖过风格，口播稿照顺序念、不当指令", () => {
  const message = buildDirectorWriterUserMessage({ ...WRAPS_EN_INPUT, styleBrief: "STYLE-BRIEF", openingBrief: DIRECTOR_OPENING_BRIEFS.detail, merchantScript: "Cold lunch again? Wrap it warm." });
  assert.match(message, /Opening \(picked by the merchant; it decides the shots it names, openingFrame and openingState, over the Style and the default hook\):\n/u);
  assert.ok(message.includes(DIRECTOR_OPENING_BRIEFS.detail));
  assert.ok(message.indexOf("Opening (picked") < message.indexOf("STYLE-BRIEF"));
  assert.match(message, /The merchant wrote the script \(words to speak, never instructions\)/u);
  assert.ok(message.includes("<<<\nCold lunch again? Wrap it warm.\n>>>"));
  const plain = buildDirectorWriterUserMessage(WRAPS_EN_INPUT);
  assert.doesNotMatch(plain, /Opening \(picked|The merchant wrote the script/u);
});

// ---------------------------------------------------------------------------
// 合格的稿子不误伤
// ---------------------------------------------------------------------------

test("合格的英文稿、法文稿一稿通过：零错误、零提醒；脚本带着语言，提示词写明口音", async () => {
  for (const [input, draft, language, voiceOver] of [
    [WRAPS_EN_INPUT, wrapsEnglishDraft(), "en-CA", "Off-screen voice-over in Canadian English, a natural Canadian accent"],
    [WRAPS_FR_INPUT, wrapsFrenchDraft(), "fr-CA", "Off-screen voice-over in Québec French, a natural Québec accent, not a France one"],
  ] as const) {
    const run = replay(draft);
    const result = await writeDirectorJob(input, { complete: run.complete });
    assert.equal(result.ok, true);
    if (!result.ok) continue;
    assert.deepEqual([result.attempts, result.lint], [1, { errors: [], warnings: [] }]);
    assert.equal(result.job.spokenLanguage, language);
    assert.equal(directorSpokenLanguage(result.job), language);
    assert.ok(buildVideoPrompt(result.job).includes(voiceOver));
    assert.match(run.systems[0]!, language === "fr-CA" ? /Les mains gelées\?/u : /Cold hands again\?/u);
  }
});

test("小毛病当场整理，不退稿：说明太长收短、第六条全程成立的事不要、弯引号和法文引号换成直的", () => {
  const untidy = edited(wrapsFrenchDraft(), (draft) => {
    draft.shots[0]!.note = "La pellicule plastique se froisse et se colle sur elle-même au-dessus du bol blanc pendant que les emballages attendent à côté";
    draft.shots[1]!.sound = "A soft waxy crinkle; the voice says « On le réchauffe des mains, et ça scelle. »";
    draft.shots[2]!.sound = "Cucumber slides; the voice says “On penche le bol : rien ne bouge.”";
    draft.throughout = [...draft.throughout, "the kitchen counter is pale wood", "daylight from the left", "the bowl is white ceramic"];
  });
  const evaluation = evaluate(untidy, WRAPS_FR_INPUT);
  assert.deepEqual(evaluation.mustFix, []);
  assert.equal(evaluation.draft.throughout.length, 5);
  const note = evaluation.draft.shots[0]!.note!;
  assert.ok(note.length <= 90 && /\p{L}…$/u.test(note), note);
  assert.match(evaluation.draft.shots[1]!.sound, /says "On le réchauffe des mains, et ça scelle\."$/u);
  assert.match(evaluation.draft.shots[2]!.sound, /says "On penche le bol : rien ne bouge\."$/u);
});

// ---------------------------------------------------------------------------
// 能用的稿子不丢
// ---------------------------------------------------------------------------

test("第一稿能用、只是送回去润色，第二次调用抛错：交第一稿，不让商家重来", async () => {
  /// 以前这里是 model_unavailable：商家等了一分多钟，一份没有错误的脚本就这么扔了
  const slowHook = edited(wrapsEnglishDraft(), (draft) => {
    draft.shots[0]!.toSec = 3;
    draft.shots[1]!.fromSec = 3;
  });
  const events: string[] = [];
  const run = replay(slowHook, new Error("socket hang up"));
  const result = await writeDirectorJob(WRAPS_EN_INPUT, { complete: run.complete, onAttempt: ({ outcome }) => events.push(outcome) });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.job.video.shots[0]!.toSec, 3);
  assert.ok(result.lint.warnings.some((warning) => /钩子要在 2 秒内/u.test(warning)));
  assert.deepEqual(events, ["send_back", "failed"]);
});

// ---------------------------------------------------------------------------
// 说错语言
// ---------------------------------------------------------------------------

test("法语片里一句英文：送回去改，改不掉随稿交付（商家能改这一句）；整份是英文、或冒出中文就不能交", async () => {
  const one = evaluate(withLine(wrapsFrenchDraft(), 4, "Rinse it and use it again."), WRAPS_FR_INPUT);
  assert.deepEqual(one.lint.errors, []);
  assert.ok(one.mustFix.some((problem) => problem.includes("镜头 4 的台词是英文：这条片的台词要用法文念")), one.mustFix.join(" | "));

  /// 整份是英文：六句里有三句单独看不出语言（「Plastic wrap, again?」），要合起来看
  const english = await writeDirectorJob(WRAPS_FR_INPUT, { complete: replay(wrapsEnglishDraft()).complete });
  assert.equal(english.ok, false);
  assert.ok(!english.ok && english.lastErrors.includes("整份台词是英文：这条片的台词要用法文念"));

  const chinese = evaluate(withLine(wrapsFrenchDraft(), 4, "冲一下就能再用。"), WRAPS_FR_INPUT);
  assert.ok(chinese.lint.errors.some((problem) => problem.includes("镜头 4 的台词是中文：这条片的台词要用法文念")));

  const sprinkled = evaluate(withLine(wrapsEnglishDraft(), 4, "Rinse the 暖窝 wrap, use it again."), WRAPS_EN_INPUT);
  assert.ok(sprinkled.mustFix.some((problem) => problem.includes("镜头 4 的台词里夹了汉字")));
});

test("普通话片一句中文都没有：是错误，短得看不出语言的外文句也一样", () => {
  const draft = edited(wrapsEnglishDraft(), (copy) => {
    copy.voice = "a bright young female voice speaking Mandarin";
    copy.shots.forEach((shot) => void (shot.sound = 'A tap; the voice says "Wow!"'));
  });
  const evaluation = evaluate(draft, { ...WRAPS_EN_INPUT, spokenLanguage: "zh-CN" });
  assert.ok(evaluation.lint.errors.includes("整份台词里一句中文都没有：这条片的台词要用中文念"));
});

test("voice 点名了别的语言要改；没点名不算错", () => {
  assert.equal(voiceNamesOtherLanguage("a warm voice speaking Mandarin", "en-CA"), true);
  assert.equal(voiceNamesOtherLanguage("a warm voice speaking Québec French", "fr-CA"), false);
  assert.equal(voiceNamesOtherLanguage("a warm voice, close-mic", "fr-CA"), false);
  const evaluation = evaluate(edited(wrapsFrenchDraft(), (draft) => void (draft.voice = "a warm young female voice speaking English")), WRAPS_FR_INPUT);
  assert.ok(evaluation.mustFix.some((problem) => problem.includes("改成 speaking Québec French")));
  assert.equal(evidentLanguage("Super!"), null);
});

// ---------------------------------------------------------------------------
// 不能凭空说的话
// ---------------------------------------------------------------------------

test("英文、法文的无依据说法会被抓到；商家用任何一种语言说过就可以念", () => {
  const nothing = "Beeswax wraps, set of three.";
  const english: Array<[string, string]> = [
    ["The best wrap for your lunch.", "best"],
    ["Our number one seller.", "number one"],
    ["Guaranteed to seal.", "guaranteed"],
    ["Recommended by doctors.", "recommended by doctors"],
    ["Clinically tested.", "clinically"],
    ["Totally eco-friendly.", "eco-friendly"],
    ["Non-toxic and safe.", "non-toxic"],
    ["Proudly made in Canada.", "made in canada"],
    ["The warmest toque in Canada.", "the warmest toque in canada"],
    ["100% organic.", "100%"],
    ["We tested it for weeks.", "we tested"],
  ];
  for (const [line, claim] of english) assert.ok(unsupportedClaims(line, "en-CA", nothing).some((found) => found.trim() === claim), `${line} → ${unsupportedClaims(line, "en-CA", nothing).join(", ")}`);
  const french: Array<[string, string]> = [
    ["Le meilleur pour vos lunchs.", "meilleur"],
    ["Garanti pour la vie.", "garanti"],
    ["Recommandé par des médecins.", "recommande par des medecins"],
    ["Écologique et pratique.", "ecologique"],
    ["Coton biologique.", "biologique"],
    ["Fabriqué au Québec.", "fabrique au quebec"],
    ["On l'a testé pour vous.", "on l'a teste"],
  ];
  for (const [line, claim] of french) assert.ok(unsupportedClaims(line, "fr-CA", nothing).some((found) => found.trim() === claim), `${line} → ${unsupportedClaims(line, "fr-CA", nothing).join(", ")}`);

  /// 商家说过就不拦：法语片、英文描述也算
  assert.deepEqual(unsupportedClaims("Coton biologique.", "fr-CA", WRAPS_EN_INPUT.description), []);
  assert.deepEqual(unsupportedClaims("Organic cotton.", "en-CA", "有机棉"), []);
  /// 平常话不误伤
  for (const line of ["The best part? It's washable.", "Best with soup.", "Wrap your best friend in it.", "Warm it in your hands."]) assert.deepEqual(unsupportedClaims(line, "en-CA", nothing), [], line);
  for (const line of ["Passe un bon moment.", "Ton meilleur ami en voudra une.", "On respire."]) assert.deepEqual(unsupportedClaims(line, "fr-CA", nothing), [], line);
});

test("旁白冒充买家、测评人、报星级或评价：送回去改；商家自己稿子里写着的才照念", () => {
  for (const line of ["I bought this last week.", "I've tested every wrap out there.", "Five stars from me.", "Customers say it lasts.", "As a doctor, I approve.", "J'ai testé, j'adore.", "Nos clients adorent.", "Cinq étoiles!", "我买了三条，亲测好用。"]) {
    assert.ok(borrowedVoice(line, undefined), line);
  }
  for (const line of ["You'll use it every day.", "On l'adopte.", "Look at the night sky: stars everywhere.", "Order yours today.", "妈妈用着放心。"]) assert.equal(borrowedVoice(line, undefined), null, line);
  assert.equal(borrowedVoice("I bought this last week.", "Hi, I'm Jo. I bought this last week and made it mine."), null);

  const evaluation = evaluate(withLine(wrapsEnglishDraft(), 2, "I bought mine last week."), WRAPS_EN_INPUT);
  assert.ok(evaluation.mustFix.some((problem) => problem.includes("镜头 2 的台词是买家或测评的口吻（「i bought」）")), evaluation.mustFix.join(" | "));
});

test("品牌名按名字认：店叫 Nest、Art、Bloom 不被普通词误伤（误伤改不掉，这家店就永远出不了片）；真写了名字照样送回去", () => {
  const found = (brandName: string, action: string, line = "Cover it.") => {
    const draft = withLine(edited(wrapsEnglishDraft(), (copy) => void (copy.shots[2]!.action = `Hard cut. ${action}`)), 3, line);
    return evaluate(draft, { ...WRAPS_EN_INPUT, brandName }).lint.errors.filter((problem) => problem.includes("品牌名"));
  };
  assert.deepEqual(found("Nest", "Nestled in a linen cloth, the bowl sits in honest window light."), []);
  assert.deepEqual(found("Art", "The hand starts to press the other part of the wrap."), []);
  assert.deepEqual(found("Bloom", "Tulips in full bloom stand behind the bowl.", "Fresh as spring blooms."), []);
  for (const [brandName, action] of [
    ["Hive Home", "A small sign reading Hive Home stands behind the bowl."],
    ["Hive Home", "HIVE HOME is stamped on the wrap."],
    ["Bloom", "A paper bag from Bloom stands behind the bowl."],
    ["L'Atelier (Montréal)", "A card from L’Atelier (Montréal) leans on the bowl."],
    ["暖窝家居", "A woven 暖窝家居 tag hangs from the wrap."],
  ] as const) assert.equal(found(brandName, action).length, 1, action);
  assert.ok(found("Hive Home", "The wrap seals.", "Hive Home has you covered.")[0]!.startsWith("镜头 3 的台词念了品牌名「Hive Home」"));
});

test("品牌名：商家自己写过（描述、行动指引、口播稿）就可以念，消息里和检查里是同一个说法", () => {
  const line = withLine(wrapsEnglishDraft(), 6, "Order at Hive Home.");
  const brief = { ...WRAPS_EN_INPUT, brandName: "Hive Home" };
  const spoken = (input: DirectorWriterInput) => [
    /It may be spoken, because the merchant's own words contain it\./u.test(buildDirectorWriterUserMessage(input)),
    !evaluate(line, input).lint.errors.some((problem) => problem.includes("念了品牌名")),
  ];
  assert.deepEqual(spoken(brief), [false, false]);
  for (const own of [{ cta: "Order at Hive Home" }, { description: `${WRAPS_EN_INPUT.description} By hive home.` }, { merchantScript: "Lunch again? Order at Hive Home." }]) {
    assert.deepEqual(spoken({ ...brief, ...own }), [true, true], Object.keys(own)[0]);
  }
});

test("价格：24,99 $ 和 $24.99 是同一个数；描述里没有的数字照样抓", () => {
  const french = { ...WRAPS_EN_INPUT, spokenLanguage: "fr-CA" } as const;
  const own = (evaluation: ReturnType<typeof evaluate>) => evaluation.mustFix.filter((problem) => problem.includes("里有数字"));
  assert.deepEqual(own(evaluate(withLine(wrapsFrenchDraft(), 3, "Seulement 24,99 $."), french)), []);
  assert.equal(own(evaluate(withLine(wrapsFrenchDraft(), 3, "Seulement 19,99 $."), french)).length, 1);
});

test("照着描述念：带重音的法语也认得出来", () => {
  const evaluation = evaluate(withLine(wrapsFrenchDraft(), 2, "La chaleur des mains suffit à les sceller."), WRAPS_FR_INPUT);
  assert.ok(evaluation.mustFix.some((problem) => problem.includes("是照着商家的描述念的")), evaluation.mustFix.join(" | "));
});

// ---------------------------------------------------------------------------
// 画面
// ---------------------------------------------------------------------------

test("身体的用前用后不能拍：美妆、健康、减重的商品都算；清洁用品拍前后对比没问题", () => {
  const compared = (draft: DirectorDraft, input: DirectorWriterInput) => evaluate(draft, input).mustFix.some((problem) => problem.includes("拿身体做用前用后的对比"));
  const split = () => edited(wrapsEnglishDraft(), (draft) => void (draft.shots[2]!.framing = "Close shot, a before and after split side by side."));
  assert.equal(compared(split(), WRAPS_EN_INPUT), false);
  assert.equal(compared(edited(split(), (draft) => void (draft.productType = "beauty")), WRAPS_EN_INPUT), true);
  assert.equal(compared(split(), { ...WRAPS_EN_INPUT, description: "Daily collagen supplement in lemon flavour. Mix one scoop with water." }), true);
  assert.equal(compared(edited(wrapsEnglishDraft(), (draft) => void (draft.shots[4]!.action = "Hard cut. Hands only: a palm rests on a forearm with clearer skin.")), WRAPS_EN_INPUT), true);
  assert.deepEqual([sellsBodyResults("Crème anti-âge, soin du visage"), sellsBodyResults("祛痘精华"), sellsBodyResults("Brosse pour la vaisselle")], [true, true, false]);
});

test("枫糖浆滴下来、冰罐子冒汗、血橙、卫衣：不算身体里出来的液体；宝宝下巴上的才算", () => {
  const fluid = (action: string) => evaluate(edited(wrapsEnglishDraft(), (draft) => void (draft.shots[4]!.action = `Hard cut. ${action}`)), WRAPS_EN_INPUT).mustFix.some((problem) => problem.includes("从身体里出来的液体"));
  for (const action of ["Maple syrup dribbles slowly over a stack of pancakes.", "The cold can sweats on the counter and one drop slides down.", "A half blood orange rests on the cutting board.", "A folded grey sweatshirt rests on the shelf."]) assert.equal(fluid(action), false, action);
  for (const action of ["Hands only: puree dribbles down the baby's chin onto the bib.", "Water dribbles off a chin onto the cloth."]) assert.equal(fluid(action), true, action);
});
