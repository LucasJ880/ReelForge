import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { wallPlaces } from "../src/lib/library/library-view";
import { toContentPostLibraryRow } from "../src/lib/services/unified-library-service";

/**
 * 0802 用户录屏抓到的事故链：成品库图文帖行 → 「查看成片」→
 * /app/library/post-xxx → 404；且未出图的帖子显示「生成中 0%」误导商家。
 * 这组测试守住整条链不回潮。
 */

function post(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    key: "k1",
    format: "SINGLE_IMAGE",
    status: "DRAFT",
    copyHook: "钩子",
    renderedImageUrls: [] as string[],
    updatedAt: new Date("2026-08-02"),
    plan: { id: "plan1", theme: "本周主题" },
    ...overrides,
  } as never;
}

test("🔴 未出图的图文帖是「准备中」，不是「生成中」—— 没有任务在跑", () => {
  const row = toContentPostLibraryRow(post())!;
  assert.equal(
    row.status,
    "planning",
    "显示「生成中 0%」会让商家以为卡死了，实情是等他点「生成配图」",
  );
  assert.equal(row.progress, 0);
});

test("出过图的图文帖是 ready；纯文案帖天生 ready", () => {
  assert.equal(
    toContentPostLibraryRow(post({ renderedImageUrls: ["https://cdn.example.com/a.png"], status: "READY" }))!.status,
    "ready",
  );
  assert.equal(toContentPostLibraryRow(post({ format: "TEXT" }))!.status, "ready");
});

test("图文帖的标题就是商家自己那句话：不拼中文的形态名，英语、法语的成品库里才不会冒出「（单图帖）」", () => {
  for (const format of ["TEXT", "SINGLE_IMAGE", "CAROUSEL", "VIDEO"]) {
    const row = toContentPostLibraryRow(post({ format, copyHook: "Three things to check before you buy" }))!;
    assert.equal(row.title, "Three things to check before you buy");
  }
});

test("🔴 列表页：post 行不链视频详情（那里必 404），也不链已删的本周内容；做好的图文卡直接打开配图", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src/app/(platform)/app/library/page.tsx"),
    "utf8",
  );
  /// 「本周内容」（/app/plan）2026-11-16 删了：图文帖没有详情页，成片图文卡点开就是它的配图
  assert.doesNotMatch(source, /\/app\/plan/);
  /// 2027-01-02：图文帖和以前的批量成片跟视频摆在同一面墙上；只有单条视频有自己的页面，别的点开就是文件（新标签页）
  assert.match(source, /href: row\.source === "order" \? `\/app\/library\/\$\{row\.id\}` : fileUrl \?\? row\.imageUrls\[0\] \?\? "\/app\/library",/);
  assert.match(source, /opensFile: row\.source !== "order",/);
  /// 没出完图的帖子不再列出来：能让它往下走的那一页没了，摆着只是一行点不动的字
  assert.deepEqual(wallPlaces({ source: "post", status: "planning", videoUrl: null, redoInFlight: false, restitchInFlight: false }), { making: false, finished: false, failed: false, cancelled: false });
  assert.equal(wallPlaces({ source: "post", status: "ready", videoUrl: null, redoInFlight: false, restitchInFlight: false }).finished, true);
  /// 以前做的批量成片没有详情页了（批量生产 2026-11-17 下线）：卡片直接打开成片文件，不再链已删的批次页
  assert.doesNotMatch(source, /\/app\/batches/);
  assert.match(source, /const fileUrl = row\.brandedVideoUrl \?\? row\.videoUrl;/);
});

test("🔴 详情页：post- 前缀的老链接 redirect 回成品库，不 404", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src/app/(platform)/app/library/[id]/page.tsx"),
    "utf8",
  );
  assert.match(source, /id\.startsWith\("post-"\)\s*\)?\s*redirect\("\/app\/library"\)/);
});

test("全局 404 不再引用旧代运营入口（交付单列表 /orders）", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src/app/not-found.tsx"),
    "utf8",
  );
  assert.doesNotMatch(source, /交付单列表/);
  assert.doesNotMatch(source, /href="\/orders"/);
  assert.match(source, /href="\/"/, "回 / 由角色路由决定去处");
});
