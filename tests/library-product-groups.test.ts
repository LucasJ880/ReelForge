import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { firstSpokenLine, libraryCardName, libraryGroupName } from "../src/lib/library/group-rows";

/**
 * 成品库里一条片叫什么（2027-01-02）。按商品分栏的那一版撤了：成片是一面按时间排的墙，
 * 找某件商品靠筛选条和「商品」页。留下的是名字：存好的商品用商品名，没存过的取描述里讲的那件事。
 */
test("存过的商品：描述怎么写都用商品名；没存过的，短名字取第一小句，墙上那一格写到第一句", () => {
  const product = { id: "p1", name: "350 ml stoneware mug" };
  const saved = { title: "Show the mug on a rainy morning.", source: "order" as const, product };
  assert.equal(libraryGroupName(saved), "350 ml stoneware mug");
  assert.equal(libraryCardName(saved), "350 ml stoneware mug");
  const candle = { title: "Our handmade soy candle, lavender and cedar, is poured in small batches. Burns 40 hours.", source: "order" as const };
  assert.equal(libraryGroupName(candle), "Our handmade soy candle");
  /// 改之前只拿开头几个字当名字：薰衣草的和香草的两件商品在墙上一模一样
  assert.equal(libraryCardName(candle), "Our handmade soy candle, lavender and cedar…");
  assert.notEqual(libraryCardName(candle), libraryCardName({ ...candle, title: candle.title.replace("lavender and cedar", "vanilla and oak") }));
  assert.equal(libraryGroupName({ title: "婴儿纱布口水巾，三条一包，三角巾款式，白色、姜黄、棕色三个颜色。多层纯棉纱布，柔软吸水。", source: "order" }), "婴儿纱布口水巾");
});

test("批量成片的名字只看商品名（标题里的序号和模板名不算）", () => {
  assert.equal(libraryGroupName({ title: "斑马帘 #12 · 价值感证明", source: "batch" }), "斑马帘");
  assert.equal(libraryCardName({ title: "斑马帘 #2 · 开箱上手", source: "batch" }), "斑马帘");
});

test("开头那句台词：从后期快照的口播稿取第一句；没开口播、没有稿子、读不懂都是 null", () => {
  const post = (script: string, enabled = true) => ({ audio: { voiceover: { enabled, script } } });
  assert.equal(firstSpokenLine(post("辅食一漏，又换衣？ 多层棉纱，柔软吸水。")), "辅食一漏，又换衣？");
  assert.equal(firstSpokenLine(post("源头工厂，进门看。面料都在这里。")), "源头工厂，进门看");
  /// 2026-12-31：以前按 18 个字截，英文只剩「Spills land on the…」，几条片的开头看着一样；现在整句放两行
  assert.equal(firstSpokenLine(post("Spills land on the bib, not the shirt. Soft cotton gauze.")), "Spills land on the bib, not the shirt");
  assert.equal(firstSpokenLine(post("吃得真开心！", false)), null);
  assert.equal(firstSpokenLine(post("   ")), null);
  assert.equal(firstSpokenLine(null), null);
  assert.equal(firstSpokenLine({ audio: {} }), null);
});

test("成品库页面：成片是一张网格，不按商品分栏、不摆「再做一条」的空格子；找某件商品靠筛选", () => {
  const page = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.doesNotMatch(page, /groupLibraryRows|library-product-group|OPEN_GROUPS|border-dashed/);
  assert.match(page, /<FinishedWall tiles=\{tiles\}/);
  assert.match(page, /products=\{productChoices\(own\.filter\(\(row\) => row\.source !== "post"\)\)\}/);
  assert.match(page, /const rows = wall\.rows\.filter\(\(row\) => matchesLibraryFilters\(row, filters\)\);/);
  const service = readFileSync("src/lib/services/unified-library-service.ts", "utf8");
  assert.match(service, /hook: firstSpokenLine\(finalVideo\?\.postProduction \?\? null\),/);
});
