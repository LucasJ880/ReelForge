/**
 * 下载下来的文件名：浏览器只认存储地址的最后一段，几条片要能分得清，而且只能用字母、数字和连字符。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../src/lib/db";
import { __test__ as stitchTest } from "../src/lib/services/stitch-service";
import { filmFileName } from "../src/lib/video-generation/film-file-name";
import { approvedStoryboard } from "./helpers/film-dispatch";

function swap(model: unknown, method: string, impl: unknown): () => void {
  const target = model as Record<string, unknown>;
  const original = target[method];
  target[method] = impl;
  return () => void (target[method] = original);
}

/// 真的一份存下来的镜头脚本，只换口播语言
const storedScript = (spokenLanguage: string) => ({ ...(approvedStoryboard().visualReference as object), spokenLanguage });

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
  assert.equal(file({}), "350-ml-stoneware-mug-15s");
  assert.match(file({ language: "fr-CA", madeAt: day }), /^[a-z0-9-]+$/);
});

/// 2027-01-02：页面算出来的名字带语言和日期，可浏览器下载时只认存储地址的最后一段——那里以前只有「名字-15s」，
/// 英语版、法语版、每一次重做同名，中文商品一律 aivora-video-15s.mp4
test("哪天做的按商家那边的日子写：晚上做好的片，按 UTC 已经是第二天", () => {
  const evening = new Date("2027-01-02T03:30:00Z"); // 多伦多 1 月 1 日 22:30
  assert.equal(filmFileName({ title: "Clay mug", durationSec: 15, language: "en-CA", madeAt: evening }), "clay-mug-en-15s-2027-01-01");
  assert.equal(filmFileName({ title: "Clay mug", durationSec: 15, madeAt: new Date("2027-07-01T03:59:00Z") }), "clay-mug-15s-2027-06-30", "夏令时也对");
});

test("名字先用存好的商品名（成品库卡片上那个）；写不成字母的依次换描述、落款的品牌名，都不行才用统一的名字", () => {
  const file = (film: { productName?: string | null; title?: string | null; brandName?: string | null }) => filmFileName({ ...film, durationSec: 15 });
  assert.equal(file({ productName: "Maple Mug", title: "Our handmade stoneware mug holds 350 ml", brandName: "NORDA" }), "maple-mug-15s");
  assert.equal(file({ productName: "枫叶马克杯", title: "Our handmade stoneware mug", brandName: "NORDA" }), "our-handmade-stoneware-mug-15s");
  assert.equal(file({ productName: "枫叶马克杯", title: "手工陶杯，350 毫升", brandName: "NORDA" }), "norda-15s");
  assert.equal(file({ productName: "枫叶马克杯", title: "手工陶杯", brandName: "枫叶" }), "aivora-video-15s");
  assert.equal(file({ productName: null, title: "Clay mug" }), "clay-mug-15s");
});

test("存进存储的文件名：商品名、语言、片长、哪天做的都带上；同一件商品的英语版和法语版、隔天的重做不重名", async (t) => {
  const brief = (spokenLanguage: string, title = "我们的手工陶杯") => ({
    storyboardRun: { visualReference: storedScript(spokenLanguage), inputAssetIds: ["photo-1"] },
    contentAngle: { round: { deliveryOrder: { title, createdById: "owner-1" } } },
  });
  let row: unknown = brief("en-CA");
  let product: { name: string } | null = { name: "Maple Mug" };
  const restore = [
    swap(db.videoBrief, "findUnique", async () => row),
    swap(db.productProfile, "findFirst", async (args: { where: unknown }) => {
      assert.deepEqual(args.where, { userId: "owner-1", imageAssetIds: { has: "photo-1" } });
      return product;
    }),
  ];
  t.after(() => restore.forEach((undo) => undo()));
  const name = (madeAt: string) => stitchTest.storedFilmFileName("final-1", { brandName: "NORDA", durationSec: 15.2, madeAt: new Date(madeAt) });

  assert.equal(await name("2027-01-02T03:30:00Z"), "maple-mug-en-15s-2027-01-01");
  row = brief("fr-CA");
  assert.equal(await name("2027-01-02T03:30:00Z"), "maple-mug-fr-15s-2027-01-01");
  assert.equal(await name("2027-01-02T18:00:00Z"), "maple-mug-fr-15s-2027-01-02");
  /// 中文商品、没存过：落款的品牌名；以前一律 aivora-video-15s
  row = brief("zh-CN");
  product = null;
  assert.equal(await name("2027-01-02T18:00:00Z"), "norda-zh-15s-2027-01-02");
  /// 查不到（库断了、老片没有脚本）：照样有名字，不耽误成片
  row = { storyboardRun: null, contentAngle: { round: { deliveryOrder: { title: "Clay mug", createdById: null } } } };
  assert.equal(await name("2027-01-02T18:00:00Z"), "clay-mug-15s-2027-01-02");
  restore.push(swap(db.videoBrief, "findUnique", async () => Promise.reject(new Error("db down"))));
  assert.equal(await name("2027-01-02T18:00:00Z"), "norda-15s-2027-01-02");
});
