import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { PATCH as patchLead } from "../src/app/api/leads/[id]/route";
import { PATCH as patchLink } from "../src/app/api/leads/links/[id]/route";
import { POST as cancelFilm } from "../src/app/api/library/[id]/cancel/route";
import { POST as douyinKit } from "../src/app/api/library/[id]/douyin-kit/route";
import { PATCH as patchProduct } from "../src/app/api/products/[id]/route";
import { POST as approveRound } from "../src/app/api/video-generation/storyboards/[id]/approve/route";
import { POST as cancelRound } from "../src/app/api/video-generation/storyboards/[id]/cancel/route";
import { POST as redrawFrame } from "../src/app/api/video-generation/storyboards/[id]/frames/[frameId]/regenerate/route";
import { GET as readRound, PATCH as editLines } from "../src/app/api/video-generation/storyboards/[id]/route";
import { isPathId } from "../src/lib/api/path-id";
import { loadCreateRetryPrefill } from "../src/lib/services/create-retry-prefill-service";
import { loadDouyinKitContext } from "../src/lib/services/douyin-publish-kit-service";
import { readMachineVideoTaskPrefill } from "../src/lib/services/machine-video-task-service";
import { loadProductProfilePrefill } from "../src/lib/services/product-profile-service";
import { getUnifiedLibraryItem } from "../src/lib/services/unified-library-service";
import { findStoryboardRunToResume } from "../src/lib/video-generation/storyboard-service";
import { __test__ as authTest } from "../src/lib/auth";
import { db } from "../src/lib/db";

/**
 * 路径里的 id 不像 id（零字节、乱码、超长）：接口按「没有这条」回 404，查询根本不发出去。
 * 以前这些请求一路进了数据库，报 22021，接口回 500。真的路由函数，数据库是一碰就报错的替身。
 */

const nextAuthRuntime = createRequire(import.meta.url)("next-auth/next") as Record<string, unknown>;

test("像 id 的才放行", () => {
  for (const id of ["cmb1x0y2z0000abcd1234efgh", "a5making-sb", "0c6f3f0e-7a4e-4f3b-9d5e-2b1f6f0a9c11", "Ab_9"]) assert.equal(isPathId(id), true, id);
  for (const id of ["", "\u0000", "abc\u0000", "a b", "a/b", "价格", "%00", "a".repeat(65)]) assert.equal(isPathId(id), false, JSON.stringify(id));
});

test("路径 id 是零字节或乱码：每个接口都回 404，不碰数据库", async (t: TestContext) => {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const original = nextAuthRuntime.getServerSession;
  nextAuthRuntime.getServerSession = async () => ({
    user: { id: "owner-1", email: "owner@example.test", role: "CUSTOMER", userType: "PERSONAL" },
    expires: "2099-01-01",
  });
  t.after(() => { nextAuthRuntime.getServerSession = original; });

  /// 登录复核、询盘接口找工作区要读这两张表；别的表一碰就是这条测试要抓的事
  const touched: string[] = [];
  const allowed: Record<string, unknown> = {
    adminUser: { findUnique: async () => ({ role: "CUSTOMER", userType: "PERSONAL", disabledAt: null }) },
    workspace: { findUnique: async () => ({ id: "workspace-1", ownerId: "owner-1" }), findFirst: async () => ({ id: "workspace-1", ownerId: "owner-1" }) },
  };
  const client = db as unknown as Record<string, unknown>;
  for (const model of ["adminUser", "workspace", "storyboardRun", "storyboardFrame", "productProfile", "lead", "trackedLink", "deliveryOrder", "videoBrief", "videoJob"]) {
    const real = client[model];
    client[model] = allowed[model] ?? new Proxy({}, { get: (_target, method) => async () => { touched.push(`${model}.${String(method)}`); throw new Error("22021"); } });
    t.after(() => { client[model] = real; });
  }
  t.mock.method(console, "error", () => undefined);

  const send = (method: string, body: unknown) =>
    new NextRequest("https://aivora.test/api/x", { method, ...(method === "GET" ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
  for (const id of ["\u0000", "abc\u0000def", "a".repeat(300)]) {
    const params = Promise.resolve({ id, frameId: id });
    const answers: Record<string, Response> = {
      readRound: await readRound(send("GET", null), { params }),
      editLines: await editLines(send("PATCH", { lines: [{ shot: 1, line: 1, text: "Hello there." }] }), { params }),
      approveRound: await approveRound(send("POST", {}), { params }),
      cancelRound: await cancelRound(send("POST", {}), { params }),
      redrawFrame: await redrawFrame(send("POST", {}), { params }),
      patchProduct: await patchProduct(send("PATCH", { archived: true }), { params }),
      patchLead: await patchLead(send("PATCH", { verified: true }), { params }),
      patchLink: await patchLink(send("PATCH", { archived: true }), { params }),
      cancelFilm: await cancelFilm(send("POST", {}), { params }),
      douyinKit: await douyinKit(send("POST", { action: "unregister" }), { params }),
    };
    for (const [name, answer] of Object.entries(answers)) {
      assert.equal(answer.status, 404, `${name} ${JSON.stringify(id).slice(0, 20)} → ${answer.status} ${await answer.clone().text()}`);
    }
  }
  assert.deepEqual(touched, []);
});

test("页面地址里的 id（?retry= ?product= ?resume= ?task=、成片页、抖音页）不像 id：六个读取函数都当作没有这条，不碰数据库", async (t) => {
  const touched: string[] = [];
  const client = db as unknown as Record<string, unknown>;
  for (const model of ["deliveryOrder", "productProfile", "storyboardRun", "machineVideoTask", "workspace", "adminUser"]) {
    const real = client[model];
    client[model] = new Proxy({}, { get: (_target, method) => async () => { touched.push(`${model}.${String(method)}`); throw new Error("22021"); } });
    t.after(() => { client[model] = real; });
  }
  const loaders: Record<string, (id: string) => Promise<unknown>> = {
    loadCreateRetryPrefill: (id) => loadCreateRetryPrefill(id, "owner-1"),
    loadProductProfilePrefill: (id) => loadProductProfilePrefill("owner-1", id),
    getUnifiedLibraryItem: (id) => getUnifiedLibraryItem("owner-1", id),
    loadDouyinKitContext: (id) => loadDouyinKitContext("owner-1", id),
    findStoryboardRunToResume: (id) => findStoryboardRunToResume("owner-1", id),
    readMachineVideoTaskPrefill: (id) => readMachineVideoTaskPrefill("owner-1", id),
  };
  for (const id of ["a\u0000b", "\u0000", "价格", "a".repeat(300)]) {
    for (const [name, load] of Object.entries(loaders)) assert.equal(await load(id), null, `${name} ${JSON.stringify(id).slice(0, 16)}`);
  }
  assert.deepEqual(touched, []);
});
