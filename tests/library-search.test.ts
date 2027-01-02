import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { matchesSearch } from "../src/lib/library/search";

/**
 * 成品库的搜索（2027-01-01）：以前按原样比，手机上打不出重音的法语商家搜「erable」「boeuf」一条都找不到；
 * 只搜描述，卡片上写着的商品名、开头那句台词搜不到。
 */
test("重音、大小写不算数；œ、æ 按两个字母打也找得到，反过来也一样", () => {
  for (const [query, text] of [
    ["erable", "Sirop d'érable, 250 ml"],
    ["ÉRABLE", "sirop d'erable"],
    ["boeuf", "Jerky de bœuf fumé"],
    ["bœuf", "Jerky de boeuf"],
    ["creme", "Crème à mains"],
    ["garcon", "Chandail pour garçon"],
    ["noel", "Coffret de Noe\u0308l"],
  ] as const) {
    assert.ok(matchesSearch(query, [text]), `${query} → ${text}`);
  }
});

test("标点不当真：撇号只认一种，引号、连字符、句号当空格", () => {
  /// 改之前：iPhone 打出来的「’」和描述里的「'」对不上，「kids’ pyjamas」和每一句带撇号的法语都一条找不到
  for (const [query, text] of [
    ["kids’ pyjamas", "Kids' pyjamas with maple leaves"],
    ["kids' pyjamas", "Kids’ pyjamas with maple leaves"],
    ["kids pyjamas", "Kids’ pyjamas with maple leaves"],
    ["l’érable", "Sirop de l'érable"],
    ["d'erable", "Sirop d’érable, 250 ml"],
    ["“nordic”", "The Nordic mug"],
    ["soy-candle", "Our handmade soy candle"],
    ["soy candle", "Soy-candle gift box"],
    ["mug.", "Stoneware mug"],
    ["50%", "Now 50% off"],
    ["$20", "Only $20 this week"],
    ["口水巾，三条", "婴儿纱布口水巾 三条一包"],
  ] as const) {
    assert.ok(matchesSearch(query, [text]), `${query} → ${text}`);
  }
  assert.ok(!matchesSearch("kids’ pyjamas", ["Kids' apron"]));
  assert.ok(!matchesSearch("$30", ["Only $20 this week"]));
});

test("几个词都在就算找到，不用挨着，也可以分在标题和商品名里；差一个词就不算", () => {
  const card = ["三支装丝绒唇釉，哑光不拔干", "Velvet lip tint", null, "Three colours, one tube."];
  assert.ok(matchesSearch("唇釉 哑光", card));
  assert.ok(matchesSearch("  tint   colours ", card));
  assert.ok(!matchesSearch("tint candle", card));
  assert.ok(matchesSearch("", card), "什么都没搜，全都算");
  assert.ok(!matchesSearch("mug", [null, undefined]));
});

test("成品库：卡片上看得见的都搜得到，搜完说在看哪个词的结果、给回到全部的路", () => {
  const page = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  /// 2027-01-02：搜得到什么在 library-view 的 matchesLibraryFilters（逐样的判定见 library-wall.test.ts）；搜的词写在搜索框里
  assert.match(page, /const rows = wall\.rows\.filter\(\(row\) => matchesLibraryFilters\(row, filters\)\);/u);
  const shown = /data-testid="library-search">[\s\S]*?<\/p>/u.exec(page)?.[0] ?? "";
  assert.ok(shown.includes("copy.nothingFound") && shown.includes("copy.found") && shown.includes('href="/app/library"') && shown.includes("copy.showAll"));
  /// 商家打的词不再拼进句子里（词里带 $& 这类写法不会变样）：它就在搜索框里
  assert.doesNotMatch(page, /\.replace\("\{query\}"/u);
  assert.match(readFileSync("src/components/library/library-toolbar.tsx", "utf8"), /defaultValue=\{filters\.q\}/u);
});
