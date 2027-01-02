import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { CapabilityIndicator } from "../src/components/capabilities/capability-indicator";
import { LOCALES } from "../src/i18n/config";
import {
  CAPABILITY_KEYS,
  resolveCapabilities,
  type CapabilityKey,
  type CapabilityRecord,
  type PublicCapabilities,
} from "../src/lib/capabilities/registry";
import { customerApiErrorSchema } from "../src/lib/contracts/customer-api";
import { middleware } from "../src/middleware";
import { createPageSource, renderCreatePage } from "./helpers/create-page";

/**
 * C4 · 界面只在指定几处把能力状态诚实地摆出来：口播稿起草、本周内容页头、
 * 创作页的质检说明、壳层状态栏 + /app/status。另有 GET /api/capabilities 的鉴权边界。
 */

const read = (file: string) => readFileSync(file, "utf8");
const NOW = new Date("2026-10-25T12:00:00.000Z");
const ALL = Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, true])) as Record<CapabilityKey, boolean>;

function view(records: Array<Partial<CapabilityRecord> & { key: CapabilityKey }>, configured = ALL): PublicCapabilities {
  return resolveCapabilities({
    records: records.map((record) => ({
      status: "available",
      reason: "ok",
      source: "probe",
      checkedAt: NOW.toISOString(),
      failingSince: null,
      ...record,
    })),
    configured,
    now: NOW,
  });
}

/** 1025 真机现状：OpenAI 没额度（文本 quota）；其余正常；邮件没配。（当时还有 TTS 没权限，配音线路 2026-11-16 已删。） */
const PRODUCTION_1025 = view(
  [{ key: "text", status: "unavailable", reason: "quota", failingSince: NOW.toISOString() }],
  { ...ALL, email: false },
);
const ALL_GOOD = view([]);

/* ── GET /api/capabilities ─────────────────────────────────────────── */

test("API：路由只做鉴权 + 调 service；拒绝在前，不碰任何服务", () => {
  const route = read("src/app/api/capabilities/route.ts");
  const guard = route.indexOf("const guard = await requireAuth()");
  const deny = route.indexOf("if (!guard.ok) return guard.response");
  const call = route.indexOf("await getCapabilitiesFor(guard.session.user.role)");
  assert.ok(guard > 0 && deny > guard && call > deny, "鉴权 → 拒绝 → service");
  assert.match(route, /export async function GET\(\)/);
  assert.doesNotMatch(route, /@\/lib\/db|prisma|fetch\(/, "路由里不写业务、不直连库");
});

test("API DYNAMIC：未登录请求被中间件拦成统一的 AUTH_REQUIRED", async () => {
  const previousSecret = process.env.AUTH_SECRET;
  const previousUrl = process.env.NEXTAUTH_URL;
  process.env.AUTH_SECRET = "c4-capabilities-secret";
  process.env.NEXTAUTH_URL = "https://contract.reelforge.example";
  try {
    const response = await middleware(new NextRequest("https://contract.reelforge.example/api/capabilities", { method: "GET" }));
    assert.equal(response.status, 401);
    assert.equal(customerApiErrorSchema.parse(await response.json()).code, "AUTH_REQUIRED");
  } finally {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
    if (previousUrl === undefined) delete process.env.NEXTAUTH_URL;
    else process.env.NEXTAUTH_URL = previousUrl;
  }
});

/* ── 创作页接线 ────────────────────────────────────────────────────── */

test("创作页：服务端读好能力状态传给创作台；实拍图库线路卡与它的派发接口已删（2026-11-16）", () => {
  const page = read("src/app/(platform)/app/create/page.tsx");
  assert.match(page, /getCapabilities\(\)/);
  assert.match(page, /capabilities=\{capabilities\}/);
  assert.doesNotMatch(page, /broll/i);
  const studio = read("src/components/video-generation/create-studio.tsx");
  assert.doesNotMatch(studio, /BrollQuickCard|brollGate|brollAvailable|ProductLinkPrefill/);
  for (const gone of [
    "src/components/video-generation/broll-quick-card.tsx",
    "src/app/api/broll/dispatch/route.ts",
    "src/app/api/broll/cancel/route.ts",
  ]) {
    assert.equal(existsSync(gone), false, gone);
  }
});

/* ── 口播稿起草 ────────────────────────────────────────────────────── */

/* ── 创作页的能力说明 ──────────────────────────────────────────────── */

/// 2027-01-01：只有导演线路之后，写作暂停就是写不了脚本（没有「按模板规划」这条退路了），大按钮上面如实写一行
test("创作页：写作暂停时写明现在写不了脚本；正常时不摆这一行，也没有「质检暂停」的说明", () => {
  const notice = /data-testid="create-capability-notice">([^<]+)</;
  const paused = view([{ key: "text", status: "unavailable", reason: "quota", checkedAt: NOW.toISOString() }]);
  assert.match(renderCreatePage("zh-CN", { capabilities: paused }).match(notice)![1]!, /现在写不了脚本.*恢复后就能用/);
  assert.match(renderCreatePage("en-US", { capabilities: paused }).match(notice)![1]!, /Script writing is paused right now\./);
  for (const locale of LOCALES) {
    assert.doesNotMatch(renderCreatePage(locale, { capabilities: view([]) }), notice, locale);
  }
  assert.doesNotMatch(createPageSource(), /frameQa|画面质检|frame checks are paused|按模板规划/);
});

/* ── 本周内容页头 ──────────────────────────────────────────────────── */

/* ── 壳层状态栏 + 状态页 ───────────────────────────────────────────── */

test("壳层：侧栏底部（手机上在顶上那一行）挂服务提示，首屏用服务端值、只读一份；layout 传入按角色取的那一份", () => {
  const shell = read("src/components/platform/platform-shell.tsx");
  assert.match(shell, /const capabilities = useCapabilities\(initialCapabilities\);/);
  assert.equal((shell.match(/<CapabilityIndicator capabilities=\{capabilities\} locale=\{locale\} \/>/g) ?? []).length, 2);
  const sidebar = shell.slice(shell.indexOf("<aside"), shell.indexOf("</aside>"));
  assert.match(sidebar, /CapabilityIndicator/, "提示在侧栏里");
  const layout = read("src/app/(platform)/app/layout.tsx");
  assert.match(layout, /getCapabilitiesFor\(session\.user\.role\),/);
  assert.match(layout, /initialCapabilities=\{capabilities\}/);

  const paused = renderToStaticMarkup(React.createElement(CapabilityIndicator, { capabilities: PRODUCTION_1025, locale: "zh-CN" }));
  assert.match(paused, /部分 AI 功能暂停/);
  assert.match(paused, /href="\/app\/status"/);
  assert.match(paused, /tabular-nums[^>]*>3</, "暂停 3 项：写作、看图、配图（同一个账户）");
  assert.equal(renderToStaticMarkup(React.createElement(CapabilityIndicator, { capabilities: ALL_GOOD, locale: "zh-CN" })), "");
  const unstable = renderToStaticMarkup(
    React.createElement(CapabilityIndicator, {
      capabilities: view([{ key: "video", status: "degraded", reason: "contract_drift" }]),
      locale: "en-US",
    }),
  );
  assert.match(unstable, /AI features having trouble/);
});
