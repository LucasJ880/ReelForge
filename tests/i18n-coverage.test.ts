import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import { getDictionary } from "../src/i18n/dictionaries";
import { lookup, translate } from "../src/i18n/translate";

/**
 * 界面字典（壳层、对话框、AI 生成 Logo）。少一种语言、少一个键都编译不过；这里守编译器看不出来的几件事。
 *
 * 2027-01-01：原来还有一段按 src/i18n/__fixtures__/copy-audit.ts 的清单扫页面源码里的内部词，清单里唯一带禁词的
 * 那个文件早就删了，这一段什么也没查，随清单一起删掉。页面上的内部词由 b2-copy-hygiene、plain-language-copy 查。
 */

function flatKeys(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === "string" ? [`${prefix}${key}`] : flatKeys(child as object, `${prefix}${key}.`),
  );
}

const KEYS = flatKeys(getDictionary("en-US")).sort();

test("三种语言的键一样多，每一条都有字；英文、法文里没有中文", () => {
  for (const locale of LOCALES) {
    const dict = getDictionary(locale);
    assert.deepEqual(flatKeys(dict).sort(), KEYS, locale);
    for (const key of KEYS) {
      assert.ok(lookup(dict, key).trim(), `${locale} ${key}`);
      if (locale !== "zh-CN") assert.doesNotMatch(lookup(dict, key), /[㐀-鿿！-｠]/, `${locale} ${key}`);
    }
  }
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join("src", "i18n") ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [readFileSync(path, "utf8")] : [];
  });
}

test("字典里没有没人用的键：页面不再用的字当场删掉，不留着给人翻译", () => {
  const code = sources("src").join("\n");
  /// 两种写法都算用到：整个键写出来，或按前缀拼（t(`logo.style.${key}`)）；页面标题直接读 shell.platformNav
  const used = (key: string) =>
    code.includes(`"${key}"`) || code.includes(`\`${key.slice(0, key.lastIndexOf(".") + 1)}\${`);
  assert.deepEqual(KEYS.filter((key) => !key.startsWith("shell.platformNav.") && !used(key)), []);
});

test("占位符按名字换；没有的键原样显示，开发时一眼看得到", () => {
  assert.equal(translate(getDictionary("zh-CN"), "logo.candidate", { n: 2 }), "候选 Logo 2");
  assert.equal(lookup(getDictionary("zh-CN"), "non.existent.key"), "non.existent.key");
});

test("字典里没有工程术语（环境变量名、合成工具、存储名、阶段编号）", () => {
  const internal = /\bFFmpeg\b|\bENABLE_[A-Z_]+\b|\bBLOB_READ_WRITE_TOKEN\b|\bPhase\s*\d+\b|Vercel\s*Blob/i;
  for (const locale of LOCALES) {
    for (const key of KEYS) assert.doesNotMatch(lookup(getDictionary(locale), key), internal, `${locale} ${key}`);
  }
});
