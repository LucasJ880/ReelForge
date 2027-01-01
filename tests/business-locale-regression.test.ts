import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LOCALES, type Locale } from "../src/i18n/config";
import { getDictionary } from "../src/i18n/dictionaries";

/** 统一 platform page 不得硬编码旧 B 端页头。 */
const FORBIDDEN_HARDCODED = [
  "Products",
  "Creative Studio",
  "Performance",
  "Recommendations",
  "Next best action",
  "VARIANTS",
  "CONNECTIONS",
  "ANALYTICS",
  "Self-serve",
  "← Back to products",
  "Total videos",
  "No business videos yet",
];

const BUSINESS_PAGE_FILES = [
  "src/app/(platform)/app/create/page.tsx",
  "src/app/(platform)/app/library/page.tsx",
];

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 仅匹配 JSX 文本或字符串字面量，避免误伤 BusinessProductsPage 等标识符 */
function containsHardcodedPhrase(src: string, phrase: string): boolean {
  const esc = escapeRegExp(phrase);
  return (
    new RegExp(`["']${esc}["']`).test(src) ||
    new RegExp(`>\\s*${esc}\\s*<`).test(src)
  );
}

test("platform locale: 页面源码不得残留旧 B 端英文页头", () => {
  for (const file of BUSINESS_PAGE_FILES) {
    const src = stripComments(readFileSync(resolve(file), "utf8"));
    for (const phrase of FORBIDDEN_HARDCODED) {
      assert.ok(
        !containsHardcodedPhrase(src, phrase),
        `${file} 仍硬编码「${phrase}」，应改用 t("shell.*")`,
      );
    }
  }
});

test("platform locale: 导航名三种语言各一套，和手机底栏、指南里叫的是同一个名字", () => {
  const nav = (locale: Locale) => getDictionary(locale).shell.platformNav;
  /// 2027-01-01：英文从 Video library / Brands 改成 Library / Brand——手机底栏和指南里一直这么叫，一样东西只用一个名字
  assert.deepEqual([nav("en-US").library, nav("en-US").products, nav("en-US").brands], ["Library", "Products", "Brand"]);
  assert.deepEqual([nav("fr-CA").library, nav("fr-CA").products, nav("fr-CA").brands], ["Bibliothèque", "Produits", "Marque"]);
  assert.deepEqual([nav("zh-CN").library, nav("zh-CN").products, nav("zh-CN").brands], ["成品库", "商品", "品牌"]);
  /// 「本周内容」「战绩」2026-11-16、批量生产与模板库 2026-11-17 删除，导航名也随之拿掉
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(nav(locale)).sort(), ["brands", "create", "guide", "leads", "library", "products"]);
  }
});
