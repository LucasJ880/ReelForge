/**
 * 下载下来的文件名：浏览器只认存储地址的最后一段，几条片要能分得清，而且只能用字母、数字和连字符。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { filmFileName } from "../src/lib/video-generation/film-file-name";

const named = (title: string | null, brandName?: string) => filmFileName({ title, brandName, durationSec: 15.04 });

test("用成品库里那个短标题：去重音、不截半个词", () => {
  assert.equal(named("Kate’s maple candles, poured by hand"), "kates-maple-candles-poured-by-hand-15s");
  assert.equal(named("Cœur d’érable : sirop fait à la main"), "coeur-d-erable-sirop-fait-a-la-main-15s");
  assert.equal(
    named("Our handmade soy candle burns for forty hours and smells like the boreal forest after rain"),
    "our-handmade-soy-candle-burns-for-forty-15s",
  );
});

test("中文标题写不成字母：用落款的品牌名，没有就用统一的名字", () => {
  assert.equal(named("珊瑚绒口水巾，六层纱布", "NORDA"), "norda-15s");
  assert.equal(named("珊瑚绒口水巾，六层纱布"), "aivora-video-15s");
  assert.equal(named("夏季新款 T恤", "枫叶"), "aivora-video-15s", "只剩一个字母不算名字");
  assert.equal(named(null), "aivora-video-15s");
});

test("标题里的符号、斜杠进不了地址", () => {
  assert.match(named("../50% off?#now / 100 $ & more"), /^[a-z0-9-]+$/);
});

test("成品库下载时带上语言和哪天做的：同一件商品的十条片也分得开", () => {
  const file = (over: { language?: string; madeAt?: Date; title?: string }) =>
    filmFileName({ title: over.title ?? "350 ml stoneware mug", durationSec: 15, language: over.language, madeAt: over.madeAt });
  const day = new Date("2026-12-30T18:05:00Z");
  assert.equal(file({ language: "fr-CA", madeAt: day }), "350-ml-stoneware-mug-fr-15s-2026-12-30");
  assert.equal(file({ language: "en-CA", madeAt: day }), "350-ml-stoneware-mug-en-15s-2026-12-30");
  assert.notEqual(file({ language: "en-CA", madeAt: day }), file({ language: "en-CA", madeAt: new Date("2026-12-31T18:05:00Z") }));
  /// 名字写不成字母的（中文标题、没有落款）：也靠语言和日期分开，前面是 aivora-video，不是 aivora-film
  assert.equal(file({ title: "珊瑚绒口水巾", language: "zh-CN", madeAt: day }), "aivora-video-zh-15s-2026-12-30");
  /// 合成时存文件的那一处不给这两样：名字照旧
  assert.equal(file({}), "350-ml-stoneware-mug-15s");
  assert.match(file({ language: "fr-CA", madeAt: day }), /^[a-z0-9-]+$/);
});
