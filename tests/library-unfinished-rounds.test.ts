import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LOCALES } from "@/i18n/config";
import { getLibraryCopy } from "@/i18n/library-copy";
import { matchesLibraryFilters, readLibraryFilters } from "@/lib/library/library-view";

/**
 * 成品库 · 写好了还没开拍的脚本（2026-12-31；2027-01-02 换成带开场画面的卡片，画出来的样子见 library-wall.test.ts）：
 * 以前只摆最近的一轮，链接写死 resume=1；同时准备两件商品时，另一件的脚本和开场画面就再也回不去了。
 */
test("成品库：全部没开拍的脚本都摆出来（搜索时一样能搜到），只剩它们时不说「还没有成片」", async () => {
  const page = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /loadWaitingScripts\(userId\),/);
  assert.match(
    page,
    /const waiting = scripts\.filter\(\(script\) => matchesLibraryFilters\(\{ \.\.\.script, title: script\.prompt, source: "order", lines: \[\], liked: false \}, filters\)\);/,
  );
  assert.match(page, /const found = making\.length \+ finished\.length \+ failed\.length \+ cancelledRows\.length \+ waiting\.length;/);
  assert.match(page, /\{found === 0 && !filtered \? \(/);
  assert.doesNotMatch(page, /resume=1/);
  /// 开场画面画好了就用它，没有就是商品照片
  assert.match(page, /pictureUrl: script\.frameUrl \?\? script\.photoUrl,/);
  const service = await readFile("src/lib/services/unified-library-service.ts", "utf8");
  assert.match(service, /const rounds = await listPendingStoryboardsForUser\(userId\);/, "还能接着做的是哪些，和创作页认的是同一个条件");
});

test("筛了语言或商品，没开拍的脚本跟着筛；筛「满意」时不摆：还没有片，谈不上满意", () => {
  const script = { id: "run-1", title: "Stoneware mug from Hamilton. Holds 350 ml", source: "order" as const, lines: [], language: "fr-CA" as const, durationSec: 15, liked: false };
  const shown = (query: Record<string, string>) => matchesLibraryFilters(script, readLibraryFilters(query));
  assert.ok(shown({}) && shown({ lang: "fr-CA" }) && shown({ q: "hamilton" }) && shown({ q: "français" }));
  assert.ok(shown({ product: "Stoneware mug from Hamilton" }));
  assert.ok(!shown({ lang: "en-CA" }) && !shown({ liked: "1" }) && !shown({ q: "candle" }) && !shown({ product: "prod_candle" }));
});

test("「还留几天」按服务端真的保留期算，不是写在句子里的数", async () => {
  const page = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /keptUntil: new Date\(script\.updatedAt\.getTime\(\) \+ UNFINISHED_KEPT_MS\),/);
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).scripts;
    assert.match(copy.keptDays.other, /\{n\}/, locale);
    assert.doesNotMatch(`${copy.keptDays.other}${copy.keptDays.one ?? ""}${copy.keptToday}`, /\d/, `${locale}：句子里不写死天数`);
  }
});
