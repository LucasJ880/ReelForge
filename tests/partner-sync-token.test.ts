import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";

import { GET as sweepStuckTasks } from "../src/app/api/cron/sweep-stuck-tasks/route";
import { POST as completeStitch } from "../src/app/api/internal/stitch/complete/route";
import { POST as ingestPerformance } from "../src/app/api/performance/route";
import { GET as listVideos } from "../src/app/api/videos/route";
import { machineAuthFailure } from "../src/lib/machine-auth";

/**
 * 合作方凭证只开它自己的两条接口；我们自己的 CRON_SECRET 不再需要交给外部系统。
 */

const CRON = "cron-secret-for-tests";
const PARTNER = "partner-token-for-tests";

function withEnv(t: TestContext, values: Record<"CRON_SECRET" | "PARTNER_SYNC_TOKEN", string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    t.after(() => void (before === undefined ? delete process.env[name] : (process.env[name] = before)));
  }
}

const request = (path: string, token?: string, method = "GET") =>
  new NextRequest(`https://aivora.test${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });
const status = (path: string, token?: string) => machineAuthFailure(request(path, token))?.status ?? 200;

test("合作方凭证能开拉成片、回灌指标两条，换钥匙期间 CRON_SECRET 也照开", (t) => {
  withEnv(t, { CRON_SECRET: CRON, PARTNER_SYNC_TOKEN: PARTNER });
  for (const path of ["/api/videos?status=completed&limit=10", "/api/performance"]) {
    assert.equal(status(path, PARTNER), 200);
    assert.equal(status(path, CRON), 200);
    assert.equal(status(path, `${PARTNER}x`), 401);
    assert.equal(status(path), 401);
  }
});

test("合作方凭证开不了定时任务、合成回报和健康详情", async (t) => {
  withEnv(t, { CRON_SECRET: CRON, PARTNER_SYNC_TOKEN: PARTNER });
  for (const path of ["/api/cron/poll-videos", "/api/internal/stitch/claim", "/api/health/media", "/api/videosx", "/api/videos/x"]) {
    assert.equal(status(path, PARTNER), 401, path);
  }
  assert.equal((await sweepStuckTasks(request("/api/cron/sweep-stuck-tasks", PARTNER))).status, 401);
  assert.equal((await completeStitch(request("/api/internal/stitch/complete", PARTNER, "POST"))).status, 401);
});

test("没配、配得太短：和以前一样只认 CRON_SECRET", (t) => {
  for (const token of [undefined, "", "short-token"]) {
    withEnv(t, { CRON_SECRET: CRON, PARTNER_SYNC_TOKEN: token });
    assert.equal(status("/api/videos", CRON), 200);
    assert.equal(status("/api/videos", token || "anything"), 401);
  }
  withEnv(t, { CRON_SECRET: undefined, PARTNER_SYNC_TOKEN: undefined });
  assert.equal(status("/api/videos", "anything"), 503);
  withEnv(t, { CRON_SECRET: undefined, PARTNER_SYNC_TOKEN: PARTNER });
  assert.equal(status("/api/videos", PARTNER), 200);
  assert.equal(status("/api/cron/poll-videos", PARTNER), 503, "scheduled jobs stay closed without their own key");
});

test("两条接口真的走这道门：凭证不对 401，对了才轮到校验参数", async (t) => {
  withEnv(t, { CRON_SECRET: CRON, PARTNER_SYNC_TOKEN: PARTNER });
  assert.equal((await listVideos(request("/api/videos?limit=abc", "wrong"))).status, 401);
  assert.equal((await listVideos(request("/api/videos?limit=abc", PARTNER))).status, 400);
  assert.equal((await ingestPerformance(request("/api/performance", "wrong", "POST"))).status, 401);
  assert.equal((await ingestPerformance(request("/api/performance", PARTNER, "POST"))).status, 400);
});
