import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildBrandPackagingPlan } from "../src/lib/video-generation/brand-packaging";
import type { InputClassification, UnifiedVideoGenerationRequest } from "../src/types/video-generation";
import sharp from "sharp";
import { db } from "../src/lib/db";
import {
  assertWorkspaceBrandPackageMutable,
  saveShopBrand,
  workspaceBrandPackageView,
} from "../src/lib/services/workspace-brand-package-service";

test("even SunnyShutter stays clean when the user selects no brand package", () => {
  const request: UnifiedVideoGenerationRequest = {
    userType: "platform",
    rawPrompt: "Show the shutters in a bright living room",
    attachments: [],
    selectedDuration: 15,
    selectedAspectRatio: "9:16",
    selectedBrandEndingMode: "none",
    cta: null,
    platform: null,
    brandKit: { brandName: "SUNNY Shutters", logoUrl: null },
    language: "en",
  };
  const classification: InputClassification = {
    userType: "platform",
    generationMode: "text_to_video",
    videoGoal: "product_showcase",
    targetPlatform: "tiktok",
    needsCTA: false,
    needsBrandPackaging: false,
    needsUserClipInsertion: false,
    confidence: 1,
    missingFields: [],
    warnings: [],
  };
  const plan = buildBrandPackagingPlan({ request, classification, classifiedAssets: [] });
  assert.equal(plan.mode, "none");
  assert.equal(plan.renderStrategy, "no_end_card");
});

test("workspace brand package is tenant-scoped; the shop's own brands never include the ready-made ones", async () => {
  const [schema, service, assembly, packaging] = await Promise.all([
    readFile("prisma/schema.prisma", "utf8"),
    readFile("src/lib/services/workspace-brand-package-service.ts", "utf8"),
    readFile("src/lib/video-generation/assembly-executor.ts", "utf8"),
    readFile("src/lib/video-generation/brand-packaging.ts", "utf8"),
  ]);
  assert.match(schema, /model WorkspaceBrandPackage/);
  assert.match(schema, /workspaceId/);
  /// 租户范围（本人工作区 + 有权限时的全局包）收在 global-brand-access.ts。
  assert.match(service, /visibleBrandPackageScope\(userId\)/);
  /// 「这家店的品牌」只取自己工作区里启用着的，不取全局包：10-28 的「保温杯配窗帘厂 logo」就是别人的品牌被默认带上了
  assert.match(service, /where: \{ workspaceId, isActive: true, isGlobal: false \}/);
  assert.match(assembly, /applyBrandOverlayIfConfigured/);
  assert.match(packaging, /endCardStillUrl: designedEndCard\?\.url/);
});

test("brand package view exposes global scope as read-only", () => {
  const view = workspaceBrandPackageView({
    id: "global-pack",
    workspaceId: "platform-workspace",
    name: "Aivora Clean",
    brandName: "Aivora",
    slogan: null,
    cta: null,
    contactLines: [],
    website: null,
    clientProfileId: null,
    logoAssetId: "logo",
    endCardAssetId: null,
    isDefault: false,
    isActive: true,
    isGlobal: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    logoAsset: {
      id: "logo",
      userId: "platform",
      workspaceId: "platform-workspace",
      storageKey: "seed/aivora.png",
      url: "/demo/pet/aivora-logo-endcard.png",
      mimeType: "image/png",
      byteSize: 100,
      sha256: "hash",
      width: 512,
      height: 512,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    endCardAsset: null,
  } as never);
  assert.equal(view.scope, "global");
  assert.equal(view.canEdit, false);
});

test("global brand packages cannot be mutated by workspace routes", () => {
  assert.throws(
    () => assertWorkspaceBrandPackageMutable({ isGlobal: true }),
    /read-only/i,
  );
  assert.doesNotThrow(() =>
    assertWorkspaceBrandPackageMutable({ isGlobal: false }),
  );
});

test("global and workspace packages are queried together through the shared visibility scope", async () => {
  const service = await readFile(
    "src/lib/services/workspace-brand-package-service.ts",
    "utf8",
  );
  /// 2026-10-23 起全局包不再对所有人开放：范围统一由 visibleBrandPackageScope 决定。
  assert.match(service, /OR:\s*await visibleBrandPackageScope\(userId\)/);
  assert.match(service, /isGlobal:\s*"desc"/);
  const scope = await readFile("src/lib/brand/global-brand-access.ts", "utf8");
  assert.match(scope, /workspace:\s*\{\s*ownerId:\s*userId\s*\}/);
  assert.match(scope, /\{\s*isGlobal:\s*true\s*\}/);
});

test("存品牌包时就拒绝合成用不上的 Logo：坏的、会动的；没换 Logo 不再查一遍", async (t) => {
  const still = await sharp({ create: { width: 40, height: 40, channels: 4, background: "#b3261e" } }).png().toBuffer();
  const moving = await sharp(Buffer.concat([Buffer.alloc(6400, 0x20), Buffer.alloc(6400, 0xd0)]), {
    raw: { width: 40, height: 80, channels: 4, pageHeight: 40 },
  }).webp({ loop: 0, delay: [200, 200] }).toBuffer();
  const files: Record<string, Buffer> = { still, moving, broken: still.subarray(0, 120) };
  const asset = (id: string) => ({ id, userId: "owner-1", url: `https://blob.example.test/${id}`, mimeType: "image/png", width: 40, height: 40 });
  const saved: unknown[] = [];
  const patch = (target: unknown, values: Record<string, unknown>) => {
    const original = Object.fromEntries(Object.keys(values).map((key) => [key, (target as Record<string, unknown>)[key]]));
    Object.assign(target as object, values);
    t.after(() => Object.assign(target as object, original));
  };
  patch(db.workspace, { findUnique: async () => ({ id: "ws-1", name: "Shop", businessProfile: null }) });
  patch(db.workspaceBrandPackage, { findUnique: async () => ({ workspaceId: "ws-1", isGlobal: false, isActive: true, isDefault: true, logoAssetId: "broken" }) });
  patch(db.mediaAsset, { findFirst: async ({ where }: { where: { id: string } }) => asset(where.id) });
  patch(db, {
    $transaction: async () => {
      saved.push(true);
      return { id: "pkg-1", name: "n", brandName: "b", closingLine: null, logo: null, isDefault: true };
    },
  });
  const fetched: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const id = String(input).split("/").at(-1)!;
    fetched.push(id);
    return new Response(new Uint8Array(files[id]!));
  });
  t.mock.method(console, "warn", () => {});
  const save = (logoAssetId: string, id?: string) =>
    saveShopBrand({ userId: "owner-1", id, name: "Shop", brandName: "Maple & Moss", logoAssetId });

  await assert.rejects(save("broken"), /^Error: logo unreadable$/u);
  await assert.rejects(save("moving"), /^Error: logo animated$/u);
  assert.equal(saved.length, 0);
  await save("still");
  assert.equal(saved.length, 1);
  /// 这个包本来就用着这张图（以前存的）：改名字不因为它被拦下
  await save("broken", "pkg-1");
  assert.deepEqual(fetched, ["broken", "moving", "still"]);
});
