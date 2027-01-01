import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDate, formatDateTime, listOf, plural, quoted } from "../src/i18n/format";

/** ICU 版本不同，中间的空格有的是普通空格、有的是窄的不断行空格；意思一样，比较前先抹平 */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/gu, " ");

describe("数量、引号、日期按语言写", () => {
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
    assert.equal(plain(plural("fr-CA", 1200, videos["fr-CA"])), "1 200 vidéos");
  });

  it("引号", () => {
    assert.equal(quoted("en-US", "Soft"), "“Soft”");
    assert.equal(quoted("fr-CA", "Doux"), "«\u00a0Doux\u00a0»");
    assert.equal(quoted("zh-CN", "柔软"), "「柔软」");
  });

  it("日期与时刻", () => {
    const at = "2026-11-17T19:05:00Z";
    assert.equal(formatDate("en-US", at, "America/Toronto"), "Nov 17, 2026");
    assert.equal(plain(formatDate("fr-CA", at, "America/Toronto")), "17 nov. 2026");
    assert.match(plain(formatDateTime("en-US", at, "America/Toronto")), /2:05 p\.m\./u);
    assert.match(plain(formatDateTime("fr-CA", at, "America/Toronto")), /14 h 05/u);
  });

  it("并列", () => {
    assert.match(listOf("en-US", ["a", "b", "c"]), /^a, b,? and c$/u);
    assert.equal(listOf("fr-CA", ["a", "b", "c"]), "a, b et c");
  });
});
