import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getFilmPageCopy } from "../src/i18n/film-page-copy";

const ROOT = path.resolve(__dirname, "..");

test("studio/starter 共用 owner-scoped 成品库，不按历史 persona 分流", async () => {
  const service = await readFile(path.join(ROOT, "src/lib/services/unified-library-service.ts"), "utf8");
  assert.match(service, /createdById:\s*userId/);
  assert.doesNotMatch(service, /persona\s*===|persona:\s*"(?:BUSINESS|PERSONAL)"/);
});

test("统一成品列表只展示安全 URL，失败态提供重试和支持", async () => {
  const page = await readFile(path.join(ROOT, "src/app/(platform)/app/library/page.tsx"), "utf8");
  const service = await readFile(path.join(ROOT, "src/lib/services/unified-library-service.ts"), "utf8");
  assert.match(service, /customerSafeFinalVideoUrl/);
  assert.match(page, /videoUrl: row\.videoUrl,/);
  assert.match(page, /const failed = rows\.filter\(\(row\) => wallPlaces\(row\)\.failed\)/);
  /// 2026-12-31：「重新生成」其实是回创作页写一份新脚本，和详情页「再生成一次」（照原脚本）不是一回事。两处改成同一组说法
  /// 2027-01-02：成品库里一条只留一颗按钮；「联系我们」在那条片自己的页面上
  const list = await readFile(path.join(ROOT, "src/components/library/failed-list.tsx"), "utf8");
  assert.match(list, /<RetryVideoButton/);
  assert.match(await readFile(path.join(ROOT, "src/components/library/film-problem.tsx"), "utf8"), /\{copy\.contact\}/);
  const { retry, change, contact } = getFilmPageCopy("zh-CN").problem;
  assert.deepEqual([retry, change, contact], ["照原脚本再试一次", "改照片或描述，重新来", "联系我们"]);
});

test("统一详情按 session owner 查询，历史 persona 不触发跨路由重定向", async () => {
  const page = await readFile(path.join(ROOT, "src/app/(platform)/app/library/[id]/page.tsx"), "utf8");
  assert.match(page, /cache\(\(userId: string, id: string\) => getUnifiedLibraryItem\(userId, id\)\)/);
  assert.match(page, /const item = await loadFilm\(session\.user\.id, id\);/);
  assert.doesNotMatch(page, /\/personal|\/business|persona\s*===/);
});

test("成片页的按钮保留查进度与失败后重试的契约", async () => {
  const actions = await readFile(path.join(ROOT, "src/components/library/video-actions.tsx"), "utf8");
  assert.match(actions, /render-status/);
  assert.match(actions, /render-retry/);
  assert.match(actions, /all:\s*true/);
  assert.match(actions, /\{copy\.problem\.retry\}/);
  assert.match(actions, /\{copy\.checkProgress\}/);
});
