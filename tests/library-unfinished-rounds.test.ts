import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UnfinishedRounds } from "@/components/library/unfinished-rounds";
import { LOCALES } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { plural } from "@/i18n/format";
import { guideArticle } from "@/lib/guide/guide-articles";
import type { PendingStoryboardSummary } from "@/lib/video-generation/storyboard-service";

/**
 * 成品库 · 还没开拍的几轮（2026-12-31）：以前只摆最近的一轮，链接写死 resume=1；
 * 同时准备两件商品时，另一件的脚本和开场画面就再也回不去了。
 */
function round(id: string, status: PendingStoryboardSummary["status"], overrides: Partial<PendingStoryboardSummary> = {}): PendingStoryboardSummary {
  return {
    id,
    status,
    prompt: `Hand-poured soy candle ${id}. Burns for 45 hours on the kitchen table.`,
    photoUrl: `https://blob.example/${id}.jpg`,
    readyFrames: 1,
    totalFrames: 2,
    updatedAt: new Date("2026-12-31T12:00:00Z"),
    ...overrides,
  };
}

const ROUNDS = [
  round("run-pick", "AWAITING_APPROVAL", { readyFrames: 2 }),
  round("run-draw", "GENERATING"),
  round("run/odd id", "APPROVED", { photoUrl: null }),
  round("run-fail", "FAILED", { readyFrames: 0 }),
];

test("每一轮各有一行，点哪一轮就回哪一轮：照片、是哪件商品、现在什么情况", () => {
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).library.pendingStoryboard;
    /// 法语里撇号多：先把转义的撇号还原，再对文字
    const html = renderToStaticMarkup(React.createElement(UnfinishedRounds, { rounds: ROUNDS, locale })).replaceAll("&#x27;", "'");
    assert.deepEqual(
      [...html.matchAll(/href="(\/app\/create[^"]+)"/g)].map((match) => match[1]),
      ["run-pick", "run-draw", "run%2Fodd%20id", "run-fail"].map((id) => `/app/create?resume=${id}`),
    );
    assert.equal(html.match(/<img /g)?.length, 3, "没有照片的那一轮留空格，不报错");
    assert.match(html, /Hand-poured soy candle run-pick</, "标题是描述的第一句，认得出是哪件商品");
    for (const status of [copy.AWAITING_APPROVAL, copy.APPROVED, copy.FAILED]) assert.ok(html.includes(status), status);
    assert.ok(html.includes(copy.GENERATING.replace("{ready}", "1").replace("{total}", "2")));
    assert.doesNotMatch(html, /\{ready\}|\{total\}|\{n\}/);
    /// 最近的三轮直接摆着，更早的收起来：攒多了不能把成片挤下去
    const [shown, folded] = html.split("<details");
    assert.equal(shown!.match(/\/app\/create\?resume=/g)?.length, 3);
    assert.equal(folded?.match(/\/app\/create\?resume=/g)?.length, 1);
    assert.ok(folded.includes(plural(locale, 1, copy.more)));
    assert.doesNotMatch(renderToStaticMarkup(React.createElement(UnfinishedRounds, { rounds: ROUNDS.slice(0, 3), locale })), /<details/);
  }
});

test("成品库：全部没开拍的轮次都摆出来（搜索时一样能搜到），只剩它们时不说「还没有成片」", async () => {
  const page = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /listPendingStoryboardsForUser\(userId\),/);
  assert.match(page, /const rounds = unfinishedRounds\.filter\(\(round\) => matchesSearch\(query, \[round\.prompt, round\.id\]\)\);/);
  assert.match(page, /\{rounds\.length > 0 \? <UnfinishedRounds rounds=\{rounds\} locale=\{locale\} \/> : null\}/);
  assert.match(page, /const nothing = rows\.length === 0 && failures\.length === 0 && rounds\.length === 0;/);
  assert.doesNotMatch(page, /resume=1/);
});

test("「留 14 天」和服务端真的保留期是同一个数，成品库和指南都一样", async () => {
  const service = await readFile("src/lib/video-generation/storyboard-service.ts", "utf8");
  const days = /const STORYBOARD_RESUME_WINDOW_MS = (\d+) \* 24 \* 60 \* 60_000;/.exec(service)?.[1];
  assert.ok(days, "保留期换了写法：把这里和文案一起核一遍");
  for (const locale of LOCALES) {
    for (const text of [getPlatformCopy(locale).library.pendingStoryboard.hint, JSON.stringify(guideArticle("storyboard", locale))]) {
      assert.match(text, new RegExp(`\\b${days}\\b`), locale);
    }
  }
});
