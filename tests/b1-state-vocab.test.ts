import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  STATE_VOCAB,
  libraryRowState,
  stateTone,
  stateWord,
  type VocabEntity,
} from "../src/lib/exchange/state-vocab";
import { LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";

/**
 * 1025 · B1.3 状态词典：一张「实体 × 状态 → 词 + 记号」的表。
 * 定稿：排队中 / 生成中 / 已暂停 / 已成片 / 失败 / 已取消；「成交」只给询盘。
 * 2027-01-01：批量生产 2026-11-17 就下线了，批次那一栏（已完成 / 部分失败）没有页面再用，随法语一起清掉。
 */

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

test("定稿词：一条视频 6 个状态，三种语言各一个词", () => {
  const item = Object.fromEntries(Object.keys(STATE_VOCAB.item).map((state) => [state, stateWord("item", state as never, "zh-CN")]));
  assert.deepEqual(item, {
    queued: "排队中",
    generating: "正在做",
    paused: "已暂停",
    done: "做好了",
    failed: "没做成",
    cancelled: "已取消",
  });
  assert.equal(stateWord("item", "done", "en-US"), "Ready");
  assert.equal(stateWord("item", "done", "fr-CA"), "Prête");
});

test("每个状态三种语言都有词，同一样东西的几个状态不同字；英文、法文里没有汉字", () => {
  for (const locale of LOCALES) {
    for (const entity of Object.keys(STATE_VOCAB) as VocabEntity[]) {
      const words = Object.keys(STATE_VOCAB[entity]).map((state) => stateWord(entity, state as never, locale));
      assert.ok(words.every((word) => word.trim()), `${locale} ${entity}`);
      assert.equal(new Set(words).size, words.length, `${locale} ${entity} 有两个状态同一个词`);
      if (locale !== "zh-CN") for (const word of words) assert.doesNotMatch(word, /\p{Script=Han}/u);
    }
  }
});

test("「成交」只出现在询盘（lead.WON），视频侧一个都没有", () => {
  for (const entity of Object.keys(STATE_VOCAB) as VocabEntity[]) {
    for (const [state, entry] of Object.entries(STATE_VOCAB[entity] as Record<string, Record<(typeof LOCALES)[number], string>>)) {
      const isLead = entity === "lead";
      if (!isLead) {
        assert.doesNotMatch(entry["zh-CN"], /成交/, `${entity}.${state} 不得用「成交」`);
        assert.doesNotMatch(entry["en-US"], /\bFill(ed)?\b/i, `${entity}.${state} 不得用 Filled`);
      }
    }
  }
  assert.equal(stateWord("lead", "WON", "zh-CN"), "已成交");
});

test("询盘词与 growth-copy 的状态词同名同字（同一个状态不两种叫法）", () => {
  for (const locale of LOCALES) {
    const growth = getGrowthCopy(locale).statuses;
    for (const status of Object.keys(growth) as Array<keyof typeof growth>) {
      assert.equal(stateWord("lead", status, locale), growth[status], `${locale} ${status}`);
    }
  }
});

test("成品库的行 → 词位：暂停不是生成中、取消不是失败、还没提交按排队、合成中仍是生成中", () => {
  assert.equal(libraryRowState("paused"), "paused");
  assert.equal(libraryRowState("cancelled"), "cancelled");
  assert.equal(libraryRowState("planning"), "queued");
  assert.equal(libraryRowState("assembling"), "generating");
  // 记号：排队是空心圈（不再借用暂停的双竖），暂停是双竖
  assert.equal(stateTone("item", "queued"), "queued");
  assert.equal(stateTone("item", "paused"), "idle");
  assert.equal(stateTone("item", "cancelled"), "void");
});

test("platform-copy 的状态词全部来自词典", () => {
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale);
    assert.equal(copy.library.statuses.paused, stateWord("item", "paused", locale));
  }
});

test("视频侧文案里没有「已成交 / 成交带 / 近 N 天成交」", () => {
  const sources = [
    "src/i18n/platform-copy.ts",
    "src/components/platform/platform-shell.tsx",
  ].map((file) => readFileSync(file, "utf8"));
  for (const source of sources) {
    assert.doesNotMatch(source, /"[^"\n]*成交[^"\n]*"/, "成交 只留给询盘");
  }
});

test("StatusTick 只接收「实体 × 状态」，全站没有自由文本 label 或手填 tone 的调用", () => {
  const tick = readFileSync("src/components/exchange/status-tick.tsx", "utf8");
  assert.match(tick, /entity: E;\s*state: VocabState<E>;\s*locale: Locale;/);
  assert.doesNotMatch(tick, /label: React\.ReactNode/);
  // 排队记号：空心圈
  assert.match(tick, /tone === "queued" \? <circle[^>]*fill="none"/);
  const offenders = walk("src").filter((file) => /<StatusTick\b[^>]*\b(?:label|tone)=/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("不是状态的标签（生效日期 / 样例 / 样片待补）是一行普通的字，不借状态记号", () => {
  /// 2027-01-02：隐私政策和条款共用一个版式，生效日期是标题下面的一行小字，不再是标签
  const legal = readFileSync("src/app/(public)/legal-sections.tsx", "utf8");
  assert.match(legal, /<p className="text-meta text-muted-foreground">\{copy\.versionLabel\}<\/p>/);
  assert.doesNotMatch(legal, /StatusTick/);
  for (const file of ["src/app/(public)/privacy/page.tsx", "src/app/(public)/terms/page.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /<LegalPage\b/, file);
    assert.doesNotMatch(source, /StatusTick/, `${file} 不该再用状态记号`);
  }
  /// C1：登录门上墙的画面是 AI 生成的，写明白（不是模板样片，也不借状态记号）。
  /// 这句话在暂停钮旁边，和首页首屏同一个组件（2027-01-02 起是窗边的木桌，手机里放用 Aivora 做的广告）
  const gate = readFileSync("src/app/(auth)/layout.tsx", "utf8");
  assert.match(gate, /<HeroDesk alt=\{landing\.showroom\.heroAlt\} note=\{landing\.showroom\.sceneLabel\} season=\{torontoSeason\(\)\} lazy \/>/);
  assert.doesNotMatch(gate, /StatusTick/);
});
