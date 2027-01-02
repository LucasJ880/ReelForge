import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { GET as readVideoRoutes } from "../src/app/api/video-generation/routes/route";
import { requireAuth, requireOperator, requireSuperAdmin, requireUserOfTypeForGeneration } from "../src/lib/api-auth";
import { __test__ as authTest } from "../src/lib/auth";
import { db } from "../src/lib/db";

/**
 * 接口守卫本身（src/lib/api-auth.ts）：四种身份 × 四个守卫，走的是线上那几个函数——会话从 next-auth 取，
 * 角色和停用状态每次去库里复核。以前这里测的是守卫旁边的一份抄本，守卫改错了它照样绿。不连数据库。
 */

const nextAuthRuntime = createRequire(import.meta.url)("next-auth/next") as Record<string, unknown>;

type Role = "SUPER_ADMIN" | "OPERATOR" | "REVIEWER" | "CUSTOMER";
interface Account {
  role: Role;
  userType?: string | null;
  disabledAt?: Date | null;
  /** 令牌里写的角色；缺省和库里一样 */
  tokenRole?: Role;
  hasWorkspace?: boolean;
}

function patch(t: TestContext, target: object, next: Record<string, unknown>): void {
  const object = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(next)) {
    const original = object[key];
    object[key] = value;
    t.after(() => { object[key] = original; });
  }
}

/** 以这个账号的身份来（null = 没登录；"gone" = 令牌还在、账号已经不在库里）。 */
function signedInAs(t: TestContext, account: Account | "gone" | null): void {
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  const token = account && account !== "gone" ? account : { role: "CUSTOMER" as const, tokenRole: undefined, userType: "PERSONAL" };
  patch(t, nextAuthRuntime, {
    getServerSession: async () =>
      account === null
        ? null
        : { user: { id: "user-1", email: "someone@example.test", role: token.tokenRole ?? token.role, userType: token.userType ?? null }, expires: "2099-01-01" },
  });
  patch(t, db.adminUser, {
    findUnique: async () =>
      account === null || account === "gone" ? null : { role: account.role, userType: account.userType ?? null, disabledAt: account.disabledAt ?? null },
  });
  patch(t, db.workspace, {
    findUnique: async () => (account && account !== "gone" && account.hasWorkspace ? { id: "workspace-1" } : null),
  });
}

const GUARDS = { requireAuth, requireOperator, requireSuperAdmin, requireUserOfTypeForGeneration };

async function answers(): Promise<Record<keyof typeof GUARDS, number>> {
  const entries = await Promise.all(
    Object.entries(GUARDS).map(async ([name, guard]) => {
      const result = await guard();
      return [name, result.ok ? 200 : result.response.status] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<keyof typeof GUARDS, number>;
}

test("没登录：四个守卫都回 401，带 AUTH_REQUIRED 和「去登录」", async (t) => {
  signedInAs(t, null);
  assert.deepEqual(await answers(), { requireAuth: 401, requireOperator: 401, requireSuperAdmin: 401, requireUserOfTypeForGeneration: 401 });
  const refused = await requireOperator();
  assert.ok(!refused.ok);
  assert.deepEqual(await refused.response.json(), { ok: false, code: "AUTH_REQUIRED", error: "未登录", retryable: false, action: "sign_in" });
});

test("商家：能用自己的接口和出片接口，进不了内部接口；历史的 BUSINESS / PERSONAL 不决定权限", async (t) => {
  for (const userType of ["BUSINESS", "PERSONAL", null]) {
    signedInAs(t, { role: "CUSTOMER", userType, hasWorkspace: true });
    assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 403, requireSuperAdmin: 403, requireUserOfTypeForGeneration: 200 }, String(userType));
  }
  const refused = await requireOperator();
  assert.ok(!refused.ok);
  assert.equal((await refused.response.json()).code, "FORBIDDEN");
});

test("商家还没有工作区：出片接口不放行", async (t) => {
  signedInAs(t, { role: "CUSTOMER", userType: "PERSONAL", hasWorkspace: false });
  assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 403, requireSuperAdmin: 403, requireUserOfTypeForGeneration: 403 });
});

test("内部三种角色：审核员进不了运营接口，运营进不了超管接口；出片接口不要求他们有工作区", async (t) => {
  signedInAs(t, { role: "REVIEWER", userType: "OPERATOR" });
  assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 403, requireSuperAdmin: 403, requireUserOfTypeForGeneration: 200 });
  signedInAs(t, { role: "OPERATOR", userType: "OPERATOR" });
  assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 200, requireSuperAdmin: 403, requireUserOfTypeForGeneration: 200 });
  signedInAs(t, { role: "SUPER_ADMIN", userType: "BUSINESS" });
  assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 200, requireSuperAdmin: 200, requireUserOfTypeForGeneration: 200 });
});

test("角色以库里的为准：令牌里写着超管、库里是商家，内部接口照样 403；反过来升了角色马上生效", async (t) => {
  signedInAs(t, { role: "CUSTOMER", tokenRole: "SUPER_ADMIN", hasWorkspace: true });
  assert.deepEqual(await answers(), { requireAuth: 200, requireOperator: 403, requireSuperAdmin: 403, requireUserOfTypeForGeneration: 200 });
  signedInAs(t, { role: "OPERATOR", tokenRole: "CUSTOMER" });
  const guard = await requireOperator();
  assert.ok(guard.ok);
  assert.equal(guard.session.user.role, "OPERATOR");
});

test("出片线路的套餐和单价（/api/video-generation/routes）：商家和审核员拿到 403，没登录 401，答复里没有供应商的任何东西", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("被拒的请求不该去问供应商"); });
  for (const [account, status] of [
    [{ role: "CUSTOMER", userType: "PERSONAL", hasWorkspace: true }, 403],
    [{ role: "REVIEWER", userType: "OPERATOR" }, 403],
    [null, 401],
  ] as const) {
    signedInAs(t, account);
    const answer = await readVideoRoutes();
    assert.equal(answer.status, status);
    assert.doesNotMatch(await answer.text(), /shuyu|plan|points|funded/iu);
  }
});

test("停用的账号、库里已经没有的账号：令牌再新也是 401", async (t) => {
  signedInAs(t, { role: "SUPER_ADMIN", disabledAt: new Date() });
  assert.deepEqual(await answers(), { requireAuth: 401, requireOperator: 401, requireSuperAdmin: 401, requireUserOfTypeForGeneration: 401 });
  signedInAs(t, "gone");
  assert.deepEqual(await answers(), { requireAuth: 401, requireOperator: 401, requireSuperAdmin: 401, requireUserOfTypeForGeneration: 401 });
});

test("数据库一时查不了：按令牌里的角色放行或拒绝，不把在线的人都踢下线", async (t) => {
  signedInAs(t, { role: "CUSTOMER", hasWorkspace: true });
  patch(t, db.adminUser, { findUnique: async () => { throw new Error("connection terminated"); } });
  const warned = t.mock.method(console, "warn", () => undefined);
  assert.equal((await requireAuth()).ok, true);
  const operator = await requireOperator();
  assert.ok(!operator.ok);
  assert.equal(operator.response.status, 403);
  assert.ok(warned.mock.callCount() >= 2);
});
