/**
 * 「发布这条片」里的文案和话题（2026-12-31，creation-ux 9）：用片子的语言，只拼片里说的话和商家自己填的名字。
 * 说得比片子多，就是替商家做他没做过的承诺——所以拿不准的一律不放，不用套话补。
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFilmPost } from "@/lib/library/post-text";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

const LINES: Record<SpokenLanguage, string[]> = {
  "en-CA": ["Mornings feel rushed?", "Pick it up. It just fits.", "Solid from the first touch", "Order yours now!"],
  "fr-CA": ["Le matin est trop court?", "Allumez-la, respirez.", "Commandez la vôtre"],
  "zh-CN": ["辅食一漏，又换衣？", "多层棉纱，柔软吸水", "三条一包，今天就换上！"],
};
const NOTHING = { brandName: null, cta: null, productName: null, description: "" };
const post = (language: SpokenLanguage, over: Partial<typeof NOTHING> | Record<string, string | null> = {}) =>
  buildFilmPost({ language, lines: LINES[language], ...NOTHING, ...over });
const tagsFor = (language: SpokenLanguage, description: string) => post(language, { description })?.hashtags;

test("三种语言：开头那句单独一行，中间连成一段，收尾和品牌放最后", () => {
  assert.equal(
    post("en-CA", { brandName: "Maple & Clay Studio", cta: "See more on our profile" })?.caption,
    "Mornings feel rushed?\n\nPick it up. It just fits. Solid from the first touch.\n\nOrder yours now!\nMaple & Clay Studio · See more on our profile",
  );
  assert.equal(
    post("fr-CA", { brandName: "Atelier Lumière" })?.caption,
    "Le matin est trop court?\n\nAllumez-la, respirez.\n\nCommandez la vôtre\nAtelier Lumière",
  );
  assert.equal(post("zh-CN")?.caption, "辅食一漏，又换衣？\n\n多层棉纱，柔软吸水。\n\n三条一包，今天就换上！");
});

test("法语文案的标点照魁北克的排法，和片子上的字幕一样；英语、中文原样", () => {
  const lines = ["Prête pour l'hiver ?", "Notre promesse : 25 % de rabais.", "À 1 500 mètres, « rien ne bouge » !"];
  assert.equal(
    buildFilmPost({ ...NOTHING, language: "fr-CA", lines })?.caption,
    "Prête pour l'hiver?\n\nNotre promesse\u00a0: 25\u00a0% de rabais.\n\nÀ 1\u00a0500 mètres, «\u00a0rien ne bouge\u00a0»!",
  );
  assert.equal(buildFilmPost({ ...NOTHING, language: "en-CA", lines: ["Ready for winter ?"] })?.caption, "Ready for winter ?");
});

test("文案里的每一句都来自片子或商家填的名字，一个字不多", () => {
  for (const language of ["en-CA", "fr-CA", "zh-CN"] as const) {
    const { caption } = post(language, { brandName: "Maison 梅", cta: "En ligne" })!;
    const rest = [...LINES[language], "Maison 梅", "En ligne"].reduce((text, part) => text.replace(part, ""), caption);
    assert.match(rest, /^[\s·.。]*$/u, `多出来的字：${JSON.stringify(rest)}`);
  }
});

test("话题：品牌名、商品全名、它属于哪一类；存好的商品名最准", () => {
  assert.deepEqual(post("en-CA", { productName: "Lavender soy candle" })?.hashtags, ["#LavenderSoyCandle", "#SoyCandle"]);
  assert.deepEqual(post("en-CA", { brandName: "Maple & Clay Studio", productName: "Mug" })?.hashtags, ["#MapleClayStudio", "#Mug"]);
  /// 商家自己写的大小写不改：以前是 #IPhone16Case
  assert.deepEqual(post("en-CA", { productName: "iPhone 16 case" })?.hashtags, ["#iPhone16Case", "#Case"]);
  assert.deepEqual(post("fr-CA", { productName: "Bougie de soja artisanale" })?.hashtags, ["#BougieDeSojaArtisanale", "#BougieDeSoja"]);
  assert.deepEqual(post("zh-CN", { brandName: "梦馨家纺", productName: "婴儿纱布口水巾" })?.hashtags, ["#梦馨家纺", "#婴儿纱布口水巾"]);
});

test("存好的商品名：产地、配件、分量不当成类别；名字和片子不是同一种语言，只用全名", () => {
  const named: Array<[SpokenLanguage, string, string[]]> = [
    ["en-CA", "Hand-poured soy candle from Peterborough", ["#HandPouredSoyCandle", "#SoyCandle"]],
    ["en-CA", "Candle for the cottage", ["#CandleForTheCottage", "#Candle"]],
    ["en-CA", "Mug with lid", ["#MugWithLid", "#Mug"]],
    ["en-CA", "Candle in a tin", ["#CandleInATin", "#Candle"]],
    ["en-CA", "Soy candle 250 g", ["#SoyCandle"]],
    ["en-CA", "Soy candle 12-pack", ["#SoyCandle"]],
    ["en-CA", "Bar of soap", ["#BarOfSoap", "#Soap"]],
    ["en-CA", "3 in 1 charger", ["#3In1Charger", "#Charger"]],
    ["en-CA", "Salt and pepper shaker", ["#SaltAndPepperShaker"]],
    ["en-CA", "Salt of the Earth soap", ["#SaltOfTheEarthSoap", "#Soap"]],
    ["en-CA", "Out of the Blue", ["#OutOfTheBlue"]],
    ["en-CA", "The Everything Bag", ["#TheEverythingBag", "#EverythingBag"]],
    ["en-CA", "Mapleleaf No. 7", ["#MapleleafNo7"]],
    ["en-CA", "Chandelle de soya", ["#ChandelleDeSoya"]],
    ["fr-CA", "Chandelle de soya coulée à la main à Trois-Rivières", ["#ChandelleDeSoya"]],
    ["fr-CA", "Chandelle 250 g", ["#Chandelle"]],
    ["fr-CA", "Petite chandelle de soya", ["#PetiteChandelleDeSoya", "#ChandelleDeSoya"]],
    ["fr-CA", "Miel de la Mauricie", ["#MielDeLaMauricie"]],
    ["fr-CA", "Tasse avec couvercle", ["#TasseAvecCouvercle", "#Tasse"]],
    ["fr-CA", "Hand-poured soy candle", ["#HandPouredSoyCandle"]],
    ["zh-CN", "纱布口水巾三条装", ["#纱布口水巾"]],
    ["zh-CN", "香薰蜡烛 250克", ["#香薰蜡烛"]],
  ];
  for (const [language, productName, tags] of named) {
    assert.deepEqual(post(language, { productName })?.hashtags, tags, `${language} ${productName}`);
  }
});

test("商品名和片子连文字都不是一种：不拿它当话题；店名的标签照留", () => {
  /// 改之前：英语片的文案底下挂着 #万锦好厨具 #手工陶瓷马克杯，她每次都得手动删后一个
  assert.deepEqual(post("en-CA", { brandName: "万锦好厨具", productName: "手工陶瓷马克杯" })?.hashtags, ["#万锦好厨具"]);
  assert.deepEqual(post("fr-CA", { productName: "手工陶瓷马克杯" })?.hashtags, []);
  assert.deepEqual(post("zh-CN", { brandName: "Maple & Clay Studio", productName: "Ceramic mug" })?.hashtags, ["#MapleClayStudio"]);
  /// 中文名里夹着牌子的拉丁字母：还是中文名
  assert.deepEqual(post("zh-CN", { productName: "iPhone 手机壳" })?.hashtags, ["#iPhone手机壳"]);
});

test("没存过商品：只有认得准描述在讲哪件东西才给话题", () => {
  assert.deepEqual(tagsFor("en-CA", "Handmade ceramic mug from a small Vancouver studio. Holds 350 ml."), ["#HandmadeCeramicMug", "#CeramicMug"]);
  assert.deepEqual(tagsFor("en-CA", "Dr. Brown's bottle warmer. For tired parents."), ["#DrBrownsBottleWarmer", "#BottleWarmer"]);
  assert.deepEqual(tagsFor("fr-CA", "Tasse en céramique faite à la main, 350 ml"), ["#TasseEnCéramique"]);
  assert.deepEqual(tagsFor("fr-CA", "Notre sirop d'érable, 540 ml"), ["#SiropDérable"]);
  assert.deepEqual(tagsFor("zh-CN", "这款遮光窗帘，卧室白天也能睡"), ["#遮光窗帘"]);
  /// 一句话里商品名后面跟着动词：到动词为止
  assert.deepEqual(tagsFor("en-CA", "Our candles smell like maple and last 40 hours."), ["#Candles"]);
  assert.deepEqual(tagsFor("en-CA", "Jar of honey from Quebec, 500 g"), ["#JarOfHoney", "#Honey"]);
  assert.deepEqual(tagsFor("fr-CA", "Nos chandelles sentent l'érable."), ["#Chandelles"]);
  for (const [language, description] of [
    ["en-CA", "Make a video of my candle for Christmas"],
    ["en-CA", "Tired of candles that smoke? Ours never do."],
    ["en-CA", "We sell handmade candles in Halifax"],
    ["en-CA", "Mugs, bowls and plates handmade in Vancouver"],
    ["fr-CA", "Faites une vidéo de ma bougie"],
    /// 描述和片子不是同一种语言：不拿英文词去发法语帖子
    ["fr-CA", "Handmade ceramic mug from a small studio, dishwasher safe"],
    ["zh-CN", "帮我拍一条口水巾的视频"],
    ["zh-CN", "我们是一家卖保温杯的小店。早上出门前"],
  ] as const) assert.deepEqual(tagsFor(language, description), [], description);
});

test("片里没有台词、也没有任何名字：没有文案可给，不编一段", () => {
  assert.equal(buildFilmPost({ language: "en-CA", lines: [], ...NOTHING, description: "Handmade ceramic mug" }), null);
  assert.deepEqual(
    buildFilmPost({ language: "en-CA", lines: [], ...NOTHING, productName: "Soy candle", brandName: "Maple" }),
    { caption: "Soy candle\n\nMaple", hashtags: ["#Maple", "#SoyCandle"] },
  );
  assert.equal(buildFilmPost({ language: "en-CA", lines: ["One line only."], ...NOTHING })?.caption, "One line only.");
});
