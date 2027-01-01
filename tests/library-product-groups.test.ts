import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { firstSpokenLine, groupLibraryRows, libraryGroupName, quoteSpokenLine } from "../src/lib/library/group-rows";

/**
 * 成品库按商品分栏（2026-11-17）：之前是一张平铺的大网格，同一件商品的几条片标题一模一样，
 * 一条测试描述重复了 16 张卡。现在每件商品一栏，栏里的片用开头那句台词区分。
 */
const row = (id: string, title: string, at: string, extra: Partial<{ source: "order" | "batch" | "post"; isShowcase: boolean; product: { id: string; name: string } | null }> = {}) => ({
  id, title, source: "order" as const, isShowcase: false, updatedAt: new Date(at), ...extra,
});

test("同一件商品的几条片归到一栏，栏按最近做过的在前，栏里按时间倒序", () => {
  const groups = groupLibraryRows([
    row("a", "婴儿纱布口水巾，三条一包，三角巾款式，白色、姜黄、棕色三个颜色。多层纯棉纱布，柔软吸水。", "2026-11-17T10:00:00Z"),
    row("b", "梦馨家纺源头工厂探厂解说：带大家从工厂大门走进去", "2026-11-17T12:00:00Z"),
    row("c", "婴儿纱布口水巾，三条一包，三角巾款式，白色、姜黄、棕色三个颜色。多层纯棉纱布，柔软吸水。", "2026-11-17T11:00:00Z"),
    row("d", "婴儿纱布口水巾，三条一包，三角巾款式，白色、姜黄、棕色三个颜色。多层纯棉纱布，柔软吸水。", "2026-11-16T09:00:00Z"),
  ]);
  assert.deepEqual(groups.map((group) => [group.name, group.rows.map((item) => item.id)]), [
    ["梦馨家纺源头工厂探厂解说", ["b"]],
    ["婴儿纱布口水巾", ["c", "a", "d"]],
  ]);
  assert.equal(groups[1]!.latest.toISOString(), "2026-11-17T11:00:00.000Z");
});

test("批量成片按商品名归栏（标题里的序号和模板名不算）；样片单独成栏并放最后", () => {
  const groups = groupLibraryRows([
    row("s", "样片 · 电动卷帘", "2026-11-17T13:00:00Z", { isShowcase: true }),
    row("b1", "斑马帘 #1 · 价值感证明", "2026-10-26T10:00:00Z", { source: "batch" }),
    row("b2", "斑马帘 #2 · 开箱上手", "2026-10-26T10:05:00Z", { source: "batch" }),
    row("o", "斑马帘", "2026-11-01T10:00:00Z"),
  ]);
  assert.equal(libraryGroupName({ title: "斑马帘 #12 · 价值感证明", source: "batch" }), "斑马帘");
  assert.deepEqual(groups.map((group) => [group.name, group.isShowcase, group.rows.length]), [
    ["斑马帘", false, 3],
    ["样片 · 电动卷帘", true, 1],
  ]);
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

test("成品库页面：按商品分栏渲染，最前面三栏默认展开，带着 highlight 进来的那一栏也展开；每栏最后一格是「再做一条」", () => {
  const page = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /const productGroups = groupLibraryRows\(readyVideoRows\);/);
  assert.match(page, /const OPEN_GROUPS = 3;/);
  assert.match(page, /const open = groupIndex < OPEN_GROUPS \|\| group\.rows\.some\(\(row\) => row\.id === highlight\);/);
  assert.match(page, /data-testid="library-product-group"/);
  assert.match(page, /row\.hook \? quoteSpokenLine\(row\.hook\)/);
  assert.match(page, /href=\{`\/app\/create\?retry=\$\{encodeURIComponent\(retryId\)\}`\}/);
  /// 不再是平铺的大网格
  assert.doesNotMatch(page, /grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4/);
  const service = readFileSync("src/lib/services/unified-library-service.ts", "utf8");
  assert.match(service, /hook: firstSpokenLine\(finalVideo\?\.postProduction \?\? null\),/);
});

test("不同的商品不因为开头几个词一样就并成一栏；名字撞了就写长一点", () => {
  const groups = groupLibraryRows([
    row("lavender", "Our handmade soy candle, lavender and cedar, is poured in small batches. Burns 40 hours.", "2026-12-31T12:00:00Z"),
    row("vanilla", "Our handmade soy candle, vanilla and oak, is poured in small batches. Burns 40 hours.", "2026-12-31T11:00:00Z"),
    row("box", "Our handmade soy candle gift box holds three scents and a box of matches.", "2026-12-31T10:00:00Z"),
    row("box2", "Our handmade soy candle gift box holds three scents and a box of matches. This time open it slowly.", "2026-12-31T09:00:00Z"),
    row("fr1", "Bougie de soja artisanale à la lavande, coulée à la main à Montréal.", "2026-12-31T08:00:00Z"),
    row("fr2", "Bougie de soja artisanale à la vanille, coulée à la main à Montréal.", "2026-12-31T07:00:00Z"),
  ]);
  /// 改之前只拿开头 22 个字当键：这六条会挤进两栏
  assert.deepEqual(groups.map((group) => group.rows.map((item) => item.id)), [["lavender"], ["vanilla"], ["box", "box2"], ["fr1"], ["fr2"]]);
  assert.equal(new Set(groups.map((group) => group.name)).size, groups.length, groups.map((group) => group.name).join(" | "));
  assert.equal(groups[0]!.name, "Our handmade soy candle, lavender and cedar…");
});

test("存过的商品：描述怎么写都归到这件商品下面，栏名用商品名", () => {
  const product = { id: "p1", name: "350 ml stoneware mug" };
  const groups = groupLibraryRows([
    row("a", "Show the mug on a rainy morning.", "2026-12-31T12:00:00Z", { product }),
    row("b", "A friend unwraps it at the kitchen table.", "2026-12-31T11:00:00Z", { product }),
    row("c", "A friend unwraps it at the kitchen table.", "2026-12-31T10:00:00Z"),
  ]);
  assert.deepEqual(groups.map((group) => [group.name, group.rows.map((item) => item.id)]), [
    ["350 ml stoneware mug", ["a", "b"]],
    ["A friend unwraps it at the kitchen table", ["c"]],
  ]);
});

test("台词的引号跟着台词的语言走，和界面语言无关", () => {
  assert.equal(quoteSpokenLine("辅食一漏，又换衣？"), "「辅食一漏，又换衣？」");
  assert.equal(quoteSpokenLine("Mornings feel rushed?"), "“Mornings feel rushed?”");
  /// 2027-01-01：法语引号里面的两个空格是不换行的，引号不会单独掉到下一行
  assert.equal(quoteSpokenLine("Une longue journée ?"), "«\u00a0Une longue journée ?\u00a0»");
});
