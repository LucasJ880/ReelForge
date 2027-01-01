import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { db } from "../src/lib/db";
import { __test__ as authTest } from "../src/lib/auth";
import {
  customerApiErrorSchema,
  isCustomerRecoverySemanticallyValid,
} from "../src/lib/contracts/customer-api";
import { POST as renderRetry } from "../src/app/api/briefs/[id]/render-retry/route";
import { GET as renderStatus } from "../src/app/api/briefs/[id]/render-status/route";
import { refundFailedBrief } from "../src/lib/services/quota-refund-service";
import { __test__ as videoTest } from "../src/lib/services/video-service";
import { customerErrorText } from "../src/lib/api/customer-error-text";
import { SEGMENT_REDO_NOTE_MAX } from "../src/lib/video-generation/segment-redo";
import { LOCALES } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { chargedAmount, filmInProgress, installFilmDb } from "./helpers/film-db";

/**
 * P05-D（链 T）：render-retry 的 404 / 403 / 400 必须用客户契约里的真实错误码
 * （RESOURCE_NOT_FOUND / FORBIDDEN / VALIDATION_FAILED），不再一律 INTERNAL_ERROR——
 * 客户端按 code 分流，INTERNAL_ERROR 会被当成「稍后重试」。2027-01-01 起 render-status 同样。
 *
 * 全部 patch next-auth 与 Prisma：不连库、不提交任何任务。
 */

const require = createRequire(import.meta.url);
const nextAuthRuntime = require("next-auth/next") as Record<string, unknown>;

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    originals[key] = record[key];
    record[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) record[key] = value;
  });
}

const SESSION = {
  user: { id: "customer-1", email: "owner@shop.test", role: "CUSTOMER", userType: "PERSONAL" },
  expires: "2099-01-01T00:00:00.000Z",
};

function signIn(t: TestContext, userId = SESSION.user.id) {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const session = { ...SESSION, user: { ...SESSION.user, id: userId } };
  patch(t, nextAuthRuntime, { getServerSession: async () => structuredClone(session) });
  patch(t, db.adminUser, {
    findUnique: async () => ({ role: "CUSTOMER", userType: "PERSONAL", disabledAt: null, email: SESSION.user.email }),
  });
}

function request(briefId: string, body: unknown) {
  return renderRetry(
    new NextRequest(`http://localhost/api/briefs/${briefId}/render-retry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: briefId }) },
  );
}

async function contractBody(response: Response) {
  const body = customerApiErrorSchema.parse(await response.json());
  assert.ok(
    isCustomerRecoverySemanticallyValid({ code: body.code, retryable: body.retryable, action: body.action }),
    `${body.code} 的 retryable/action 组合必须在契约允许表里`,
  );
  return body;
}

test("P05-D：brief 不存在 → 404 RESOURCE_NOT_FOUND", async (t) => {
  signIn(t);
  patch(t, db.videoBrief, { findUnique: async () => null });
  const response = await request("missing-brief", { all: true });
  assert.equal(response.status, 404);
  const body = await contractBody(response);
  assert.equal(body.code, "RESOURCE_NOT_FOUND");
  assert.equal(body.action, "contact_support");

  const status = await renderStatus(new NextRequest("http://localhost/api/briefs/missing-brief/render-status"), {
    params: Promise.resolve({ id: "missing-brief" }),
  });
  assert.equal(status.status, 404);
  assert.equal((await contractBody(status)).code, "RESOURCE_NOT_FOUND");
});

test("P05-D：别人的 brief → 403 FORBIDDEN", async (t) => {
  signIn(t);
  patch(t, db.videoBrief, {
    findUnique: async () => ({
      id: "brief-of-someone-else",
      persona: "PERSONAL",
      contentAngle: { round: { deliveryOrder: { createdById: "customer-2" } } },
    }),
  });
  const response = await request("brief-of-someone-else", { all: true });
  assert.equal(response.status, 403);
  const body = await contractBody(response);
  assert.equal(body.code, "FORBIDDEN");
});

test("P05-D：body 既没 jobId 也没 all → 400 VALIDATION_FAILED（fix_request）", async (t) => {
  signIn(t);
  patch(t, db.videoBrief, {
    findUnique: async () => ({
      id: "brief-1",
      persona: "PERSONAL",
      contentAngle: { round: { deliveryOrder: { createdById: "customer-1" } } },
    }),
  });
  const response = await request("brief-1", {});
  assert.equal(response.status, 400);
  const body = await contractBody(response);
  assert.equal(body.code, "VALIDATION_FAILED");
  assert.equal(body.action, "fix_request");
});

test("P05-D：jobId 不属于该 brief → 404 RESOURCE_NOT_FOUND", async (t) => {
  signIn(t);
  patch(t, db.videoBrief, {
    findUnique: async () => ({
      id: "brief-1",
      persona: "PERSONAL",
      contentAngle: { round: { deliveryOrder: { createdById: "customer-1" } } },
    }),
  });
  patch(t, db.videoJob, { findUnique: async () => ({ id: "job-x", videoBriefId: "other-brief", status: "FAILED" }) });
  const response = await request("brief-1", { jobId: "job-x" });
  assert.equal(response.status, 404);
  const body = await contractBody(response);
  assert.equal(body.code, "RESOURCE_NOT_FOUND");
});

test("重拍的要求写得太长 → 400，而且说得出是太长了（只有 VALIDATION_FAILED 的话，页面只会说「缺点东西」）", async (t) => {
  signIn(t);
  patch(t, db.videoBrief, {
    findUnique: async () => ({
      id: "brief-1",
      persona: "PERSONAL",
      contentAngle: { round: { deliveryOrder: { createdById: "customer-1" } } },
    }),
  });
  const response = await request("brief-1", {
    redoSegment: { segmentIndex: 0, promptOverride: "x".repeat(SEGMENT_REDO_NOTE_MAX + 1) },
  });
  assert.equal(response.status, 400);
  const payload = (await response.json()) as Record<string, unknown>;
  assert.equal(payload.code, "VALIDATION_FAILED");
  assert.equal(payload.action, "fix_request");
  assert.equal(payload.reason, "REDO_NOTE_TOO_LONG");
  for (const locale of LOCALES) {
    assert.equal(customerErrorText(payload, locale, ""), CUSTOMER_ERROR_COPY[locale].REDO_NOTE_TOO_LONG);
  }
});

test("上一次的结果查不到 → 503，不重新提交、不补扣；供应商恢复后再点，只提交一次、只补扣一次", async (t) => {
  signIn(t, "owner-1");
  patch(t, process.env, { QUOTA_ENFORCE: "true", QUOTA_REFUND_CUTOFF: "2026-10-24T20:21:31.000Z" });
  const { store } = installFilmDb(t, filmInProgress({
    job: { status: "FAILED", finishedAt: new Date(), userSafeError: "视频生成失败", errorMessage: "[provider:failed]" },
    brief: { status: "RENDER_FAILED" },
  }));
  t.after(() => {
    videoTest.__setStatusFetcherForTests(null);
    videoTest.__setSubmitterForTests(null);
  });
  assert.equal(await refundFailedBrief("brief-1"), "refunded");
  assert.equal(chargedAmount(store), 0);

  let submits = 0;
  videoTest.__setSubmitterForTests(async () => ({ jobId: `task-again-${++submits}` }));
  videoTest.__setStatusFetcherForTests(async () => { throw new Error("connect ETIMEDOUT 10.0.0.1:443"); });
  for (const body of [{ all: true }, { jobId: "job-1" }]) {
    const response = await request("brief-1", body);
    assert.equal(response.status, 503);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(payload.code, "SERVICE_UNAVAILABLE");
    assert.equal(payload.retryable, true);
    assert.equal(payload.action, "wait");
    assert.equal(payload.reason, "EARLIER_ATTEMPT_UNCHECKED");
    assert.doesNotMatch(JSON.stringify(payload), /ETIMEDOUT|10\.0\.0\.1/, "供应商的原始报错不给客户");
    for (const locale of LOCALES) assert.notEqual(customerErrorText(payload, locale, "fallback"), "fallback");
  }
  assert.equal(submits, 0);
  assert.equal(chargedAmount(store), 0, "没重新开始就一分不扣");
  assert.ok(store.videoBrief[0].quotaRefundedAt, "额度还是退回的状态");

  videoTest.__setStatusFetcherForTests(async (id) =>
    id === "task-1"
      ? { jobId: id, status: "failed", rawProviderStatus: "refunded" }
      : { jobId: id, status: "processing", rawProviderStatus: "processing" });
  assert.equal((await request("brief-1", { all: true })).status, 200);
  assert.equal((await request("brief-1", { all: true })).status, 200, "已经在做了，再点不再提交");
  assert.equal(submits, 1);
  assert.equal(chargedAmount(store), 2);
});
