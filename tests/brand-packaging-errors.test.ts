import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";

import { DELETE, POST, PUT } from "../src/app/api/brand-packaging/route";
import { DEFAULT_LOCALE } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY, type CustomerErrorTextCode } from "../src/i18n/error-copy";
import { __test__ as authTest } from "../src/lib/auth";
import { db } from "../src/lib/db";

/**
 * 品牌封装的失败回答：客户只看到错误码和对应的那句话，原始报错（文件路径、合成工具输出、数据库报错）只进日志。
 */

const nextAuthRuntime = createRequire(import.meta.url)("next-auth/next") as Record<string, unknown>;

function patch(t: TestContext, target: object, values: Record<string, unknown>) {
  const record = target as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
  Object.assign(record, values);
  t.after(() => void Object.assign(record, originals));
}

function signedIn(t: TestContext) {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const user = { id: "customer-1", email: "owner@shop.test", role: "CUSTOMER", userType: "BUSINESS" };
  patch(t, nextAuthRuntime, { getServerSession: async () => ({ user, expires: "2099-01-01T00:00:00.000Z" }) });
  patch(t, db.adminUser, { findUnique: async () => ({ ...user, disabledAt: null }) });
  return t.mock.method(console, "error", () => undefined);
}

const request = (method: string, body: object) =>
  new Request("https://aivora.test/api/brand-packaging", { method, body: JSON.stringify(body) });
const save = (extra: object = {}) => PUT(request("PUT", { brandName: "Shop", logoAssetId: "logo-1", ...extra }));

async function assertAnswer(response: Response, status: number, code: CustomerErrorTextCode) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { code, error: CUSTOMER_ERROR_COPY[DEFAULT_LOCALE][code] });
}

test("存品牌包：自己能处理的失败说清楚是什么，原始说法不出现", async (t) => {
  signedIn(t);
  let stored: { workspaceId: string; isGlobal: boolean; isActive: boolean } | null = null;
  patch(t, db.workspace, { findUnique: async () => ({ id: "ws-1", name: "Shop", businessProfile: null }) });
  patch(t, db.workspaceBrandPackage, { findUnique: async () => stored, updateMany: async () => ({ count: 0 }) });
  patch(t, db.mediaAsset, { findFirst: async () => null });

  await assertAnswer(await save(), 400, "ASSET_MISSING");
  await assertAnswer(await save({ id: "someone-elses" }), 400, "NOT_FOUND");
  stored = { workspaceId: "ws-global", isGlobal: true, isActive: true };
  await assertAnswer(await save({ id: "shared" }), 400, "FORBIDDEN");
  await assertAnswer(await save({ brandName: "" }), 400, "VALIDATION_FAILED");
  await assertAnswer(await save({ slogan: "表单里已经没有的一格" }), 400, "VALIDATION_FAILED");
  /// 片尾落款放不下的字，绕过页面直接发也存不进去
  await assertAnswer(await save({ logoAssetId: null, closingLine: "a".repeat(49) }), 400, "VALIDATION_FAILED");
  await assertAnswer(await DELETE(request("DELETE", { id: "someone-elses" })), 400, "NOT_FOUND");
});

test("存品牌：Logo 读不了、会动，回的是说得清的码，外加 Logo 那一格认的 reason", async (t) => {
  signedIn(t);
  patch(t, db.workspace, { findUnique: async () => ({ id: "ws-1", name: "Shop", businessProfile: null }) });
  patch(t, db.mediaAsset, { findFirst: async () => ({ id: "logo-1", url: "https://files.test/logo.png", mimeType: "image/png" }) });
  t.mock.method(globalThis, "fetch", async () => new Response("not a picture"));
  const response = await save();
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { code: "FILE_DAMAGED", reason: "LOGO_UNREADABLE", error: CUSTOMER_ERROR_COPY[DEFAULT_LOCALE].FILE_DAMAGED });
});

test("存品牌包：数据库报错只进日志", async (t) => {
  const logged = signedIn(t);
  const raw = new Error('relation "Workspace" does not exist at ep-internal-host');
  patch(t, db.workspace, { findUnique: async () => Promise.reject(raw) });
  await assertAnswer(await save(), 400, "INTERNAL_ERROR");
  assert.ok(logged.mock.calls.some((call) => (call.arguments as unknown[]).includes(raw)));
});

test("封装成片：被拒绝的请求也只回码和对应的那句话，不再是一句英文内部说明", async (t) => {
  signedIn(t);
  let found: { brandPackage?: object; brief?: object; job?: object } = {};
  patch(t, db.workspaceBrandPackage, { findFirst: async () => found.brandPackage ?? null });
  patch(t, db.videoBrief, { findFirst: async () => found.brief ?? null });
  patch(t, db.videoJob, { findFirst: async () => found.job ?? null });
  const wrap = (body: object) => POST(request("POST", body));
  const ours = { brandPackageId: "pkg-1" };
  const elsewhere = "https://elsewhere.test/file";

  await assertAnswer(await wrap({ ...ours, briefId: "brief-1" }), 404, "NOT_FOUND");
  await assertAnswer(await wrap({ clientProfileId: "sunnyshutter", briefId: "brief-1" }), 403, "FORBIDDEN");
  await assertAnswer(await wrap({ custom: { brandName: "Shop", logoUrl: elsewhere }, briefId: "brief-1" }), 400, "VALIDATION_FAILED");

  found = { brandPackage: { id: "pkg-1" } };
  for (const incomplete of [
    { ...ours, aspectRatio: "sideways" },
    { briefId: "brief-1" },
    ours,
    { ...ours, briefId: "brief-1", videoJobId: "job-1" },
    { ...ours, sourceVideoUrl: elsewhere },
  ]) {
    await assertAnswer(await wrap(incomplete), 400, "VALIDATION_FAILED");
  }
  await assertAnswer(await wrap({ ...ours, briefId: "someone-elses" }), 404, "NOT_FOUND");
  await assertAnswer(await wrap({ ...ours, videoJobId: "someone-elses" }), 404, "NOT_FOUND");

  found = {
    ...found,
    brief: { id: "brief-1", finalVideoUrl: null, finalVideo: null },
    job: { id: "job-1", status: "RENDERING", outputVideoUrl: null, templateSnapshot: null },
  };
  await assertAnswer(await wrap({ ...ours, briefId: "brief-1" }), 409, "INVALID_STATE");
  await assertAnswer(await wrap({ ...ours, videoJobId: "job-1" }), 409, "INVALID_STATE");
});

test("封装成片：取不到文件、合成失败都只回一句话", async (t) => {
  const logged = signedIn(t);
  patch(t, db.videoBrief, {
    findFirst: async () => ({ id: "brief-1", finalVideoUrl: "https://files.test/film.mp4", finalVideo: null }),
  });
  patch(t, db.workspaceBrandPackage, {
    findFirst: async () => ({
      id: "pkg-1",
      brandName: "Shop",
      slogan: null,
      cta: null,
      contactLines: [],
      website: null,
      clientProfileId: null,
      logoAsset: { url: "https://files.test/logo.png" },
      endCardAsset: null,
    }),
  });
  let answer = () => new Response("gone", { status: 404 });
  t.mock.method(globalThis, "fetch", async () => answer());
  const packageFilm = () => POST(request("POST", { briefId: "brief-1", brandPackageId: "pkg-1", includeLogo: true }));

  await assertAnswer(await packageFilm(), 422, "STORAGE_UNAVAILABLE");
  answer = () => new Response("not a film");
  await assertAnswer(await packageFilm(), 500, "INTERNAL_ERROR");
  const raw = (logged.mock.calls.at(-1)?.arguments as unknown[] | undefined)?.[1];
  assert.ok(raw instanceof Error && raw.message.length > 0, "the real reason is in the log");
});
