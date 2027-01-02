import assert from "node:assert/strict";
import test from "node:test";
import { decideBriefAccess } from "../src/lib/services/brief-access";

function decide(overrides: Partial<Parameters<typeof decideBriefAccess>[0]> = {}) {
  return decideBriefAccess({
    callerUserId: "user-1",
    callerRole: "CUSTOMER",
    ownerUserId: "user-1",
    ...overrides,
  });
}

test("CUSTOMER owner 可访问自己的 brief", () => {
  const result = decide();
  assert.equal(result.allowed, true);
  assert.equal(result.reason, "owner");
});

test("CUSTOMER 访问其他 workspace/owner 的 brief：forbidden", () => {
  const result = decide({ ownerUserId: "user-2" });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "forbidden");
});

test("OPERATOR/SUPER_ADMIN 显式系统角色保留受信任 bypass", () => {
  for (const callerRole of ["OPERATOR", "SUPER_ADMIN"] as const) {
    const result = decide({ callerRole, callerUserId: "staff-1", ownerUserId: "user-2" });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "internal-staff");
  }
});

test("REVIEWER 不获得 ownership bypass", () => {
  const result = decide({ callerRole: "REVIEWER", callerUserId: "reviewer-1", ownerUserId: "user-2" });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "forbidden");
});

test("brief 不存在对客户返回 not-found", () => {
  const result = decide({ ownerUserId: null });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "not-found");
});

test("缺 callerUserId 时 fail-closed", () => {
  const result = decide({ callerUserId: null });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "forbidden");
});

test("被下架的片：主人查进度、重新合成、品牌封装都当作没有这条；内部员工照常看得到", async (t) => {
  const { checkBriefAccess } = await import("../src/lib/services/brief-access");
  const { db } = await import("../src/lib/db");
  const briefs = db.videoBrief as unknown as Record<string, unknown>;
  const original = { findUnique: briefs.findUnique, findFirst: briefs.findFirst };
  t.after(() => Object.assign(briefs, original));
  const row = (takedownAt: Date | null) => ({ id: "brief-1", takedownAt, contentAngle: { round: { deliveryOrder: { createdById: "owner-1" } } } });
  const as = (id: string, role: string) => ({ user: { id, role }, expires: "2099-01-01" }) as never;

  briefs.findUnique = async () => row(null);
  assert.deepEqual(await checkBriefAccess("brief-1", as("owner-1", "CUSTOMER")), { allowed: true, reason: "owner" });
  briefs.findUnique = async () => row(new Date());
  assert.deepEqual(await checkBriefAccess("brief-1", as("owner-1", "CUSTOMER")), { allowed: false, reason: "not-found" });
  assert.deepEqual(await checkBriefAccess("brief-1", as("staff-1", "OPERATOR")), { allowed: true, reason: "internal-staff" });

  /// 品牌封装自己查片子：查询里就带着「没下架」
  const { createRequire } = await import("node:module");
  const nextAuth = createRequire(import.meta.url)("next-auth/next") as Record<string, unknown>;
  const { __test__: authTest } = await import("../src/lib/auth");
  const getServerSession = nextAuth.getServerSession;
  const users = db.adminUser as unknown as Record<string, unknown>;
  const findUser = users.findUnique;
  t.after(() => { nextAuth.getServerSession = getServerSession; users.findUnique = findUser; authTest.resetAccountStatusCache(); });
  authTest.resetAccountStatusCache();
  nextAuth.getServerSession = async () => ({ user: { id: "owner-1", email: "o@example.test", role: "CUSTOMER", userType: "PERSONAL" }, expires: "2099-01-01" });
  users.findUnique = async () => ({ role: "CUSTOMER", userType: "PERSONAL", disabledAt: null });
  const packages = db.workspaceBrandPackage as unknown as Record<string, unknown>;
  const findPackage = packages.findFirst;
  t.after(() => { packages.findFirst = findPackage; });
  packages.findFirst = async () => ({ id: "pkg-1", brandName: "Maple & Moss", logoAsset: { url: "https://blob.example.test/logo.png" }, endCardAsset: null });
  const asked: Array<Record<string, unknown>> = [];
  briefs.findFirst = async ({ where }: { where: Record<string, unknown> }) => (asked.push(where), null);
  const { POST } = await import("../src/app/api/brand-packaging/route");
  const answer = await POST(new Request("https://aivora.test/api/brand-packaging", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ briefId: "brief-1", brandPackageId: "pkg-1" }),
  }));
  assert.equal(answer.status, 404);
  assert.deepEqual(asked.map((where) => [where.id, where.takedownAt]), [["brief-1", null]]);
});
