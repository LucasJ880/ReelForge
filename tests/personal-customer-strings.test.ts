import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { containsBannedCustomerTerm } from "../src/lib/video-generation/business-status";

const ROOT = path.resolve(__dirname, "..");
const CUSTOMER_FILES = [
  "src/app/(platform)/app/library/page.tsx",
  "src/app/(platform)/app/library/[id]/page.tsx",
  "src/components/library/video-actions.tsx",
  "src/components/library/film-problem.tsx",
  "src/components/library/film-waiting.tsx",
  "src/components/library/post-video-panel.tsx",
  "src/components/library/share-video-button.tsx",
  "src/i18n/film-page-copy.ts",
  "src/components/platform/platform-shell.tsx",
  "src/components/video-generation/create-studio.tsx",
  "src/components/video-generation/create-copy.ts",
];

function customerLiterals(source: string): string[] {
  const values = [...source.matchAll(/"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`\\]*(?:\\.[^`\\]*)*)`/g)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
    .filter((value) => value.length >= 2);
  return values.filter((value) => {
    if (/^(?:@\/|\.\.?\/|\/|https?:\/\/)/.test(value)) return false;
    if (/^[a-z]+\/[a-z0-9.+-]+$/.test(value)) return false;
    if (/^[A-Z_]+$/.test(value) || /^[a-z_][a-zA-Z0-9_]*$/.test(value)) return false;
    if (/(?:text-|bg-|border-|rounded|flex|grid|px-|py-|gap-|space-|font-|items-|justify-|hover:|sm:|md:|lg:)/.test(value)) return false;
    return true;
  });
}

test("统一客户表面不泄漏内部术语", async () => {
  const offenders: Array<{ file: string; literal: string }> = [];
  for (const file of CUSTOMER_FILES) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    for (const literal of customerLiterals(source)) {
      if (containsBannedCustomerTerm(literal)) offenders.push({ file, literal });
    }
  }
  assert.deepEqual(offenders, []);
});

test("统一成品服务做 owner 隔离、安全状态映射与 URL 过滤", async () => {
  const source = await readFile(path.join(ROOT, "src/lib/services/unified-library-service.ts"), "utf8");
  assert.match(source, /createdById:\s*userId/);
  assert.match(source, /derivePersonalStatus/);
  assert.match(source, /customerSafeFinalVideoUrl/);
  assert.doesNotMatch(source, /persona\s*===|persona:\s*"(?:BUSINESS|PERSONAL)"/);
});

test("统一成品页包含失败重试、支持提示与可行动空状态", async () => {
  const source = await readFile(path.join(ROOT, "src/app/(platform)/app/library/page.tsx"), "utf8");
  const copy = await readFile(path.join(ROOT, "src/i18n/platform-copy.ts"), "utf8");
  assert.match(source, /const failed = rows\.filter\(\(row\) => wallPlaces\(row\)\.failed\)/);
  /// 2026-12-31：失败的行用成片页同一组说法和按钮（film-page-copy.ts），不再另有一套「重新生成 / 联系支持」
  /// 2027-01-02：成品库里一条只留一颗按钮；「联系我们」和编号在那条片自己的页面上
  assert.match(await readFile(path.join(ROOT, "src/components/library/failed-list.tsx"), "utf8"), /<RetryVideoButton/);
  assert.match(await readFile(path.join(ROOT, "src/components/library/film-problem.tsx"), "utf8"), /filmContactHref\(locale, contactEmail, videoId\)/);
  assert.match(source, /platform\.empty/);
  assert.match(copy, /还没有成片/);
  assert.doesNotMatch(source, /\{\s*row\.status\s*\}/);
});

test("统一详情复用 owner-scoped service 与安全的重试按钮", async () => {
  const page = await readFile(path.join(ROOT, "src/app/(platform)/app/library/[id]/page.tsx"), "utf8");
  const actions = await readFile(path.join(ROOT, "src/components/library/video-actions.tsx"), "utf8");
  assert.match(page, /cache\(\(userId: string, id: string\) => getUnifiedLibraryItem\(userId, id\)\)/);
  assert.match(page, /const item = await loadFilm\(session\.user\.id, id\);/);
  assert.match(page, /item\.videoUrl/);
  assert.doesNotMatch(page, /\{\s*item\.status\s*\}/);
  assert.match(actions, /render-status/);
  assert.match(actions, /render-retry/);
  assert.match(actions, /all:\s*true/);
});

test("render API 保持 brief ownership 守门", async () => {
  for (const file of [
    "src/app/api/briefs/[id]/render-retry/route.ts",
    "src/app/api/briefs/[id]/render-status/route.ts",
  ]) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    assert.match(source, /checkBriefAccess/);
    assert.doesNotMatch(source, /requireOperator/);
  }
});
