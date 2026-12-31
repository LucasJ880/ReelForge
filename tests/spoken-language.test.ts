import assert from "node:assert/strict";
import test from "node:test";
import { HOOK_ANGLES, HOOK_ANGLE_IDS } from "../src/lib/create/hook-angles";
import { speechUnits } from "../src/lib/video-generation/director-plan";
import {
  SPOKEN_LANGUAGES,
  SPOKEN_LANGUAGE_PROFILES,
  guessSpokenLanguage,
  normalizeSpokenLanguage,
  spokenLength,
  spokenLineFit,
  spokenUnitLimit,
} from "../src/lib/video-generation/spoken-language";

test("旧记录里的 en-US 按加拿大英语读，认不出的不乱猜", () => {
  assert.equal(normalizeSpokenLanguage("en-US"), "en-CA");
  assert.equal(normalizeSpokenLanguage(" FR "), "fr-CA");
  assert.equal(normalizeSpokenLanguage("zh-Hans"), "zh-CN");
  for (const bad of [null, undefined, 3, "", "ja-JP"]) assert.equal(normalizeSpokenLanguage(bad), null);
  for (const language of SPOKEN_LANGUAGES) assert.equal(normalizeSpokenLanguage(language), language);
});

test("英文描述里带一个中文品牌名，仍然是英文片", () => {
  assert.equal(guessSpokenLanguage("Handmade soy candle in a ceramic jar, burns for 40 hours. By 蜂巢 Hive Home.", "zh-CN"), "en-CA");
  assert.equal(guessSpokenLanguage("这款 Hydro Flask 保温杯 24 小时保冷，通勤、露营都合适", "en-US"), "zh-CN");
});

test("法语描述认得出来，没有重音符号也认得", () => {
  assert.equal(guessSpokenLanguage("Tuque en laine mérinos tricotée à la main, très chaude pour l’hiver.", "en-US"), "fr-CA");
  assert.equal(guessSpokenLanguage("Une tasse pour le bureau et la maison, avec un couvercle", "en-US"), "fr-CA");
  assert.equal(guessSpokenLanguage("Café glacé maison, prêt en 5 minutes, livré chez vous", "en-US"), "fr-CA");
  assert.equal(guessSpokenLanguage("Our crème brûlée torch, for the home cook", "fr-CA"), "en-CA");
});

test("看不出来就跟界面语言走；中文界面写英文，按英文", () => {
  assert.equal(guessSpokenLanguage("", "fr-CA"), "fr-CA");
  assert.equal(guessSpokenLanguage("", "zh-CN"), "zh-CN");
  assert.equal(guessSpokenLanguage("Candle", "fr-CA"), "fr-CA");
  assert.equal(guessSpokenLanguage("Candle", "zh-CN"), "en-CA");
});

test("每种语言的语速上限都高于从容语速", () => {
  for (const language of SPOKEN_LANGUAGES) {
    const profile = SPOKEN_LANGUAGE_PROFILES[language];
    assert.ok(profile.maxPerSec > profile.comfortablePerSec, language);
  }
});

test("词数和音节：带重音的词、撇号词、连字符都数对", () => {
  assert.equal(spokenLength("Café glacé, déjà prêt.", "fr-CA").units, 4);
  assert.equal(spokenLength("It’s hand-made in Québec", "en-CA").units, 5);
  assert.equal(spokenLength("这款杯子很好用", "zh-CN").units, 7);
  assert.equal(spokenLength("hope", "en-CA").syllables, 1);
  assert.equal(spokenLength("table", "en-CA").syllables, 2);
  assert.equal(spokenLength("waterproof", "en-CA").syllables, 3);
  assert.equal(spokenLength("robe", "fr-CA").syllables, 1);
});

test("数字按念出来的长度算，不当成一个短词", () => {
  assert.ok(spokenLength("$24.99", "en-CA").units >= 4);
  assert.ok(spokenLength("24,99 $", "fr-CA").units >= 4);
  assert.ok(spokenLength("1080", "zh-CN").units >= 3);
});

test("一句台词放不放得进这个镜头", () => {
  assert.equal(spokenLineFit("Forty hours, one candle.", "en-CA", 3), "ok");
  assert.equal(spokenLineFit("Light it tonight, it’s still going on the weekend.", "en-CA", 3), "tight");
  assert.equal(spokenLineFit("Light it tonight and it will still be going strong when the weekend comes around.", "en-CA", 3), "too_long");
  assert.equal(spokenLineFit("点一次，能烧四十个小时。", "zh-CN", 3), "ok");
  assert.equal(spokenLineFit("", "en-CA", 0), "ok");
  assert.equal(spokenLineFit("Now.", "en-CA", 0), "too_long");
  assert.equal(spokenUnitLimit("en-CA", 3), 9);
});

test("字幕按词排时间：法语一个词就是一个单位，弯撇号不把词劈开", () => {
  assert.deepEqual(speechUnits("Déjà prêt pour l’hiver."), ["Déjà", "prêt", "pour", "l’hiver"]);
  assert.deepEqual(speechUnits("Ce cafe\u0301 dure"), ["Ce", "café", "dure"]);
  assert.deepEqual(speechUnits("这款 Hydro 杯 24 小时"), ["这", "款", "Hydro", "杯", "24", "小", "时"]);
  assert.deepEqual(speechUnits("It's $24.99!"), ["It's", "24", "99"]);
});

test("接口认的开场，就是创作页摆出来的那几个", () => {
  assert.deepEqual([...HOOK_ANGLE_IDS], HOOK_ANGLES.map((angle) => angle.id));
});
