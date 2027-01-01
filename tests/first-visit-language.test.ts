import assert from "node:assert/strict";
import test from "node:test";
import { LOCALES, localeFromAcceptLanguage, type Locale } from "../src/i18n/config";

/**
 * 第一次打开按浏览器语言（2027-01-01 复核时发现这条规则没有测试）：按浏览器自己排的先后挑第一个我们有的，
 * 地区后缀不看；明说不要的（q=0）不给；一个都没有就交给缺省语言。法语上线之前，法语浏览器看到的是它的第二选择。
 */
test("第一次打开用哪种语言", () => {
  const cases: Array<[header: string | null, beforeFrench: Locale | null, all: Locale | null]> = [
    ["en-CA,en;q=0.9", "en-US", "en-US"],
    ["fr-CA,fr;q=0.9,en;q=0.8", "en-US", "fr-CA"],
    ["fr", null, "fr-CA"],
    ["zh-TW,zh;q=0.9,en;q=0.8", "zh-CN", "zh-CN"],
    ["de,en;q=0.5,zh;q=0.8", "zh-CN", "zh-CN"],
    ["en;q=0.3, FR-ca ; q=0.7", "en-US", "fr-CA"],
    ["zh;q=0,en", "en-US", "en-US"],
    ["zh;q=0,de", null, null],
    ["de-DE,de;q=0.9", null, null],
    ["*", null, null],
    ["", null, null],
    [null, null, null],
  ];
  for (const [header, beforeFrench, all] of cases) {
    assert.equal(localeFromAcceptLanguage(header, ["en-US", "zh-CN"]), beforeFrench, `${header} · 英中`);
    assert.equal(localeFromAcceptLanguage(header, LOCALES), all, `${header} · 英法中`);
  }
});
