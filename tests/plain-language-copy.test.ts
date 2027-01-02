import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { LOCALES, type Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { DEFAULT_CREATE_OPTIONS } from "@/lib/create/create-draft";
import { readingFormula } from "@/lib/exchange/readings-registry";
import { PHOTO, renderCreatePage, textOf } from "./helpers/create-page";

test("品牌页不再承诺已经停用的片尾品牌卡会用在每条视频上", async () => {
  const copy = getPlatformCopy("zh-CN");
  /// 2026-11-17：副标题只说现在能做的事（右上角 Logo、片尾落款），不提已经停用的片尾品牌卡
  assert.match(copy.brands.subtitle, /右上角 Logo.*片尾落款/);
  assert.doesNotMatch(copy.brands.subtitle, /停用|片尾品牌卡/);
  assert.doesNotMatch(copy.brands.subtitle, /让单条与批量生产保持同一套品牌表达/);
  const manager = await readFile("src/components/brand/brand-package-manager.tsx", "utf8");
  assert.doesNotMatch(manager, /每条视频都能直接套用/);
  const policy = await readFile("src/lib/brand/brand-end-card-policy.ts", "utf8");
  assert.match(policy, /export const BRAND_END_CARD_ENTRY_ENABLED = false;/, "入口放回时，把品牌页的说明一起改回来");
});

test("再做一条 / 重新生成带回的商品图，不说成「从产品图工作台载入」", () => {
  const initial = { prompt: "婴儿纱布口水巾，三条一包。", photos: [PHOTO], options: DEFAULT_CREATE_OPTIONS };
  /// 2027-01-01：直接看渲染出来的那句话；英文一张和几张各写各的
  const notice = (locale: Locale) =>
    textOf(renderCreatePage(locale, { origin: "retry:order-1:", loadedFrom: { kind: "film" }, initial }));
  assert.match(notice("zh-CN"), /那条视频的 1 张商品图和描述都带过来了，改一改就能再做一条。/);
  assert.match(notice("en-US"), /We brought in 1 photo and the description from that video\./);
  for (const locale of LOCALES) assert.doesNotMatch(notice(locale), /产品图工作台|image studio/i);
});

test("代码索引不收各会话的 worktree 副本", async () => {
  const script = await readFile("scripts/build-codemap.ts", "utf8");
  assert.match(script, /"\.claude\/worktrees",/);
  const summary = await readFile("ai-context/file-summary-map.json", "utf8");
  assert.ok(!summary.includes(".claude/worktrees/"), "索引里不该有 worktree 路径（重建：npm run codemap:build）");
  assert.ok(summary.length < 5_000_000, `索引不该再涨到几十 MB，现在 ${summary.length} 字节`);
});

test("成品库第三格是真实读数（已登记发布），不再恒为「—」，说明里没有已停用的品牌封装", async () => {
  const page = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /readingName\("publishRegistered", locale\)/);
  assert.match(page, /value: publishRegistered,/);
  assert.doesNotMatch(page, /copy\.workflowDeliverHint, value: "—"/);
  const readings = await readFile("src/lib/services/exchange-readings.ts", "utf8");
  assert.match(readings, /export async function countPublishRegistered\(userId: string\)/);
  assert.match(readings, /distinct: \["videoBriefId"\]/);
  /// 2026-12-31：那一格的说明（workflowDeliverHint）连同没人读的键一起删了，口径只剩读数注册表里的这一份
  for (const locale of LOCALES) {
    assert.doesNotMatch(readingFormula("publishRegistered", locale), /品牌封装|branded/i);
  }
});

test("页面、指南、能力状态里不说「故事板」：那是内部叫法，客户看到的是脚本和开场画面", async () => {
  const ts = (await import("typescript")).default;
  const folders = ["src/components", "src/i18n", "src/app/(platform)"];
  const listed = await Promise.all(folders.map(async (folder) => (await readdir(folder, { recursive: true })).map((name) => `${folder}/${name}`)));
  const sources = listed.flat().filter((file) => /\.tsx?$/.test(file));
  assert.ok(sources.length > 100, "文件清单没读到");
  const offenders: string[] = [];
  for (const file of [...sources, "src/lib/guide/guide-articles.ts", "src/lib/capabilities/registry.ts"]) {
    const text = await readFile(file, "utf8");
    if (!/故事板|storyboards?\b|sc[ée]narimages?/i.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: import("typescript").Node): void => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) {
        /// 一个词的是标识（data-testid、网址、状态名），带空格的才是给人看的句子
        const sentence = node.text.trim();
        if (/故事板|sc[ée]narimages?/i.test(sentence) || (/\bstoryboards?\b/i.test(sentence) && /\p{L} \p{L}/u.test(sentence))) offenders.push(`${file}: ${sentence.slice(0, 80)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.deepEqual(offenders, []);
});
