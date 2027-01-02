import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { db } from "../src/lib/db";
import { updateBusinessProfile } from "../src/lib/services/onboarding-service";
import {
  listShopBrands,
  loadShopBrand,
  orderShopBrands,
  profileBrands,
  removeShopBrand,
  saveShopBrand,
} from "../src/lib/services/workspace-brand-package-service";

/**
 * 「这家店的品牌」只有一个出口：有 Logo 的住在 WorkspaceBrandPackage，没有 Logo 的住在 Workspace.businessProfile.brands，
 * 读的人分不出来。这里用一份内存里的工作区和品牌表，把存、读、挪、移除走一遍。
 */
type PackageRow = {
  id: string;
  workspaceId: string;
  name: string;
  brandName: string;
  cta: string | null;
  slogan: string | null;
  logoAssetId: string;
  isDefault: boolean;
  isActive: boolean;
  isGlobal: boolean;
  createdAt: Date;
};

function shop(t: TestContext, profile: Record<string, unknown> | null = { industry: "home", city: "Vancouver" }) {
  const workspace = { id: "ws-1", name: "Maple & Clay Studio", businessProfile: profile };
  const packages: PackageRow[] = [];
  const withLogo = (row: PackageRow) => ({
    ...row,
    logoAsset: { id: row.logoAssetId, url: `https://files.test/${row.logoAssetId}.png`, width: 400, height: 200 },
    endCardAsset: null,
  });
  const matches = (row: PackageRow, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) =>
      key === "id" && value && typeof value === "object" ? row.id !== (value as { not: string }).not : (row as Record<string, unknown>)[key] === value,
    );
  const patch = (target: object, values: Record<string, unknown>) => {
    const record = target as Record<string, unknown>;
    const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
    Object.assign(record, values);
    t.after(() => void Object.assign(record, originals));
  };
  patch(db.workspace, {
    findUnique: async () => workspace,
    update: async ({ data }: { data: Partial<typeof workspace> }) => Object.assign(workspace, data),
  });
  patch(db.workspaceBrandPackage, {
    findMany: async ({ where }: { where: Record<string, unknown> }) =>
      packages.filter((row) => matches(row, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(withLogo),
    findUnique: async ({ where }: { where: { id: string } }) => packages.find((row) => row.id === where.id) ?? null,
    count: async ({ where }: { where: Record<string, unknown> }) => packages.filter((row) => matches(row, where)).length,
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<PackageRow> }) => {
      const hit = packages.filter((row) => matches(row, where));
      hit.forEach((row) => Object.assign(row, data));
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<PackageRow> }) =>
      withLogo(Object.assign(packages.find((row) => row.id === where.id)!, data)),
    create: async ({ data }: { data: Pick<PackageRow, "workspaceId" | "name" | "brandName" | "cta" | "logoAssetId" | "isDefault"> }) => {
      const row: PackageRow = { ...data, slogan: null, id: `pkg-${packages.length + 1}`, isActive: true, isGlobal: false, createdAt: new Date(2027, 0, packages.length + 1) };
      packages.push(row);
      return withLogo(row);
    },
  });
  patch(db.mediaAsset, {
    findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
      where.id.startsWith("logo") && where.userId === "owner-1" ? { id: where.id, url: `https://files.test/${where.id}.png`, mimeType: "image/png" } : null,
  });
  patch(db, { $transaction: async (run: (tx: typeof db) => unknown) => run(db) });
  /// Logo 本身读不读得了另有测试；这里的图一律取不到，按规则放行
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 404 }));
  t.mock.method(console, "warn", () => undefined);
  return { workspace, packages };
}

const save = (input: Partial<Parameters<typeof saveShopBrand>[0]>) => saveShopBrand({ userId: "owner-1", brandName: "Maple & Clay", ...input });

test("没有 Logo 也能存：两行字记在生意档案里，行业、城市原样留着；读出来和有 Logo 的是同一个形状", async (t) => {
  const { workspace, packages } = shop(t);
  assert.equal(await loadShopBrand("owner-1"), null, "一个都没存过");

  const saved = await save({ closingLine: "  Order at mapleandclay.ca " });
  assert.equal(packages.length, 0, "表里那一行必须有 Logo，所以不建");
  assert.deepEqual({ ...saved, id: "" }, { id: "", name: "Maple & Clay", brandName: "Maple & Clay", closingLine: "Order at mapleandclay.ca", logo: null, isDefault: true });
  assert.match(saved.id, /^profile-/u);
  assert.deepEqual([workspace.businessProfile?.industry, workspace.businessProfile?.city], ["home", "Vancouver"]);
  assert.deepEqual(await loadShopBrand("owner-1"), saved);

  /// 保存生意档案的那条路不能把品牌冲掉
  await updateBusinessProfile("owner-1", { businessName: "Maple & Clay Studio", industry: null, city: "Toronto", website: null, oneLiner: null });
  assert.equal(workspace.businessProfile?.city, "Toronto");
  assert.equal("industry" in workspace.businessProfile!, false, "清掉的那一项确实没了");
  assert.deepEqual(await loadShopBrand("owner-1"), saved);
});

test("补上 Logo：挪进品牌表，档案里那一条拿掉；再拿掉 Logo：那一行停用、不删，两行字回到档案里", async (t) => {
  const { workspace, packages } = shop(t);
  const plain = await save({ closingLine: "Order today" });
  const withLogo = await save({ id: plain.id, closingLine: "Order today", logoAssetId: "logo-1" });
  assert.equal(withLogo.id, "pkg-1");
  assert.deepEqual(withLogo.logo, { assetId: "logo-1", url: "https://files.test/logo-1.png", width: 400, height: 200 });
  assert.equal(withLogo.isDefault, true, "原来是新视频用的那个，挪过去还是");
  assert.deepEqual(profileBrands(workspace.businessProfile), []);
  assert.equal((await listShopBrands("owner-1")).length, 1);

  packages[0]!.slogan = "Made by hand";
  await save({ id: "pkg-1", brandName: "Maple & Clay Co.", logoAssetId: "logo-1" });
  assert.equal(packages[0]!.slogan, "Made by hand", "表单里不再有的那几样（口号、联系方式……）原来存着的不动");

  const again = await save({ id: "pkg-1", brandName: "Maple & Clay Co." });
  assert.equal(again.logo, null);
  assert.deepEqual({ active: packages[0]!.isActive, rows: packages.length }, { active: false, rows: 1 });
  assert.deepEqual((await listShopBrands("owner-1")).map((brand) => [brand.brandName, brand.isDefault]), [["Maple & Clay Co.", true]]);
  await assert.rejects(save({ id: "pkg-1", brandName: "Back again" }), /brand package not found/u, "停用的那一行不再接受修改");
});

test("好几个品牌：新视频只用一个，排在最前；移除之后轮到下一个", async (t) => {
  shop(t);
  const first = await save({ brandName: "Maple & Clay" });
  const second = await save({ name: "Client: Norda", brandName: "NORDA", logoAssetId: "logo-2" });
  assert.equal(second.isDefault, false, "第二个不抢");
  assert.deepEqual((await listShopBrands("owner-1")).map((brand) => brand.name), ["Maple & Clay", "Client: Norda"]);

  await save({ id: second.id, name: "Client: Norda", brandName: "NORDA", logoAssetId: "logo-2", isDefault: true });
  assert.deepEqual((await listShopBrands("owner-1")).map((brand) => [brand.name, brand.isDefault]), [["Client: Norda", true], ["Maple & Clay", false]]);
  assert.equal((await loadShopBrand("owner-1"))?.brandName, "NORDA");

  await removeShopBrand("owner-1", second.id);
  assert.deepEqual((await listShopBrands("owner-1")).map((brand) => [brand.id, brand.isDefault]), [[first.id, true]]);
  await removeShopBrand("owner-1", first.id);
  assert.equal(await loadShopBrand("owner-1"), null);
  await assert.rejects(removeShopBrand("owner-1", first.id), /brand package not found/u);
  await assert.rejects(removeShopBrand("owner-1", "pkg-of-someone-else"), /brand package not found/u);
});

test("视频放不下的不让存：空的、只有画不出来的字、超过片尾落款的字数", async (t) => {
  const { workspace, packages } = shop(t, null);
  for (const input of [{ brandName: "   " }, { brandName: "😀" }, { brandName: "M".repeat(41) }, { brandName: "枫".repeat(25) }, { closingLine: "a".repeat(49) }]) {
    await assert.rejects(save(input), /brand text does not fit the end card/u, JSON.stringify(input));
  }
  await assert.rejects(save({ logoAssetId: "someone-elses" }), /owned image logo required/u);
  assert.deepEqual([workspace.businessProfile, packages.length], [null, 0], "什么都没写进去");
  await save({ brandName: "M".repeat(40), closingLine: "a".repeat(48) });
});

test("档案里认不出来的条目当作没有；没有标记时最前面那个就是新视频用的", () => {
  const entry = { id: "profile-1", name: "A", brandName: "A", closingLine: null, isDefault: false };
  assert.deepEqual(profileBrands({ brands: [entry, { id: "pkg-9", brandName: "冒充品牌表里的" }, "乱写的", { ...entry, brandName: "" }] }), [entry]);
  for (const broken of [null, undefined, "text", [], { brands: "none" }]) assert.deepEqual(profileBrands(broken), []);
  assert.deepEqual(
    orderShopBrands([], { brands: [entry, { ...entry, id: "profile-2", name: "B" }] }).map((brand) => [brand.name, brand.isDefault]),
    [["A", true], ["B", false]],
  );
});
