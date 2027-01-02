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
