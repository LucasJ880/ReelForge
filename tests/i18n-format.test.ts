import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listOf, plural, quoted, sentences } from "../src/i18n/format";

/** 日期与时刻不在这里：页面上的都走 LocalTime（components/exchange/local-time.tsx）。 */
describe("数量、引号、并列按语言写", () => {
  const videos = {
    "en-US": { one: "{n} video", other: "{n} videos" },
    "fr-CA": { one: "{n} vidéo", other: "{n} vidéos" },
    "zh-CN": { other: "{n} 条视频" },
  } as const;

  it("英语只有 1 是单数，法语 0 和 1 都是单数", () => {
    assert.equal(plural("en-US", 0, videos["en-US"]), "0 videos");
    assert.equal(plural("en-US", 1, videos["en-US"]), "1 video");
    assert.equal(plural("fr-CA", 0, videos["fr-CA"]), "0 vidéo");
    assert.equal(plural("fr-CA", 1, videos["fr-CA"]), "1 vidéo");
    assert.equal(plural("fr-CA", 2, videos["fr-CA"]), "2 vidéos");
    assert.equal(plural("zh-CN", 1, videos["zh-CN"]), "1 条视频");
  });

  it("大数字按各自的习惯分组", () => {
    assert.equal(plural("en-US", 1200, videos["en-US"]), "1,200 videos");
    /// 千位中间的不断行空格，ICU 版本不同宽窄不同，比较前先抹平
    assert.equal(plural("fr-CA", 1200, videos["fr-CA"]).replace(/[\u00a0\u202f]/gu, " "), "1 200 vidéos");
  });

  it("几句话接成一段：英法中间空一格，中文不空；没有的那一句略过", () => {
    assert.equal(sentences("en-US", "Watch it first.", "You can remake it."), "Watch it first. You can remake it.");
    assert.equal(sentences("fr-CA", "Regardez-la.", null, "Vous pouvez la refaire."), "Regardez-la. Vous pouvez la refaire.");
    assert.equal(sentences("zh-CN", "先看一遍。", "能重拍。"), "先看一遍。能重拍。");
    assert.equal(sentences("zh-CN", "先看一遍。", false), "先看一遍。");
  });

  it("引号", () => {
    assert.equal(quoted("en-US", "Soft"), "“Soft”");
    assert.equal(quoted("fr-CA", "Doux"), "«\u00a0Doux\u00a0»");
    assert.equal(quoted("zh-CN", "柔软"), "「柔软」");
    /// 商品名自己带着 «»：里面那一对换成 “ ”，不写成两层一样的引号
    assert.equal(quoted("fr-CA", "Tasse «\u00a0Mouton\u00a0» en grès"), "«\u00a0Tasse “Mouton” en grès\u00a0»");
    assert.equal(quoted("fr-CA", "Tasse «Mouton» en grès"), "«\u00a0Tasse “Mouton” en grès\u00a0»");
  });

  it("并列", () => {
    assert.match(listOf("en-US", ["a", "b", "c"]), /^a, b,? and c$/u);
    assert.equal(listOf("fr-CA", ["a", "b", "c"]), "a, b et c");
  });
});
