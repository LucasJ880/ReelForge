import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { draftProblems } from "@/components/brand/brand-package-manager";

test("brand manager separates reusable global and editable workspace packs", async () => {
  await access("src/app/(platform)/app/brands/page.tsx");
  const source = await readFile(
    "src/components/brand/brand-package-manager.tsx",
    "utf8",
  );
  assert.match(source, /全局品牌包/);
  assert.match(source, /工作区品牌包/);
  assert.match(source, /LogoGeneratorDialog/);
  assert.match(source, /canEdit/);
  assert.match(source, /scope === "global"/);
});

test("「AI 生成 Logo」只摆给自己人：接口是 requireOperator，客户点了只会被拒绝", async () => {
  const page = await readFile("src/app/(platform)/app/brands/page.tsx", "utf8");
  assert.match(page, /isInternalRole\(session\.user\.role\)\s*\? db\.deliveryOrder\.findFirst\(/);
  const manager = await readFile("src/components/brand/brand-package-manager.tsx", "utf8");
  assert.match(manager, /\{logoProjectId \? \(\s*<LogoGeneratorDialog/);
  for (const step of ["generate", "select"]) {
    assert.match(await readFile(`src/app/api/projects/[id]/logo/${step}/route.ts`, "utf8"), /requireOperator\(/, step);
  }
});

test("品牌包存不了的时候说清楚是哪一栏，并把光标带过去；联系方式多出来的行不悄悄剪掉", async () => {
  const filled = { brandName: "Maple & Clay", contactLines: "514 555-0199\n\n  Montréal  \nmapleclay.ca", logoAssetId: "asset-1" };
  assert.deepEqual(draftProblems(filled), [], "空行不算一行");
  assert.deepEqual(draftProblems({ brandName: "  ", contactLines: "", logoAssetId: "" }), ["brandName", "logo"], "照表单从上到下");
  assert.deepEqual(draftProblems({ ...filled, contactLines: "a\nb\nc\nd" }), ["contactLines"]);

  const source = await readFile("src/components/brand/brand-package-manager.tsx", "utf8");
  const save = source.slice(source.indexOf("async function save()"), source.indexOf('fetch("/api/brand-packaging"'));
  assert.match(save, /const \[first\] = draftProblems\(draft\);\s*if \(first\) \{[\s\S]*reveal\(FIELD_ID\[first\], \{ focus: true[\s\S]*return;/);
  assert.match(source, /id: FIELD_ID\[field\],/);
  for (const field of ["brandName", "contactLines", "logo"]) {
    assert.match(source, new RegExp(`problemField\\("${field}"\\)`), field);
    assert.match(source, new RegExp(`\\{problemNote\\("${field}"\\)\\}`), field);
  }
});

test("brand manager uploads owned assets before saving a package", async () => {
  const source = await readFile(
    "src/components/brand/brand-package-manager.tsx",
    "utf8",
  );
  assert.match(source, /uploadFilesToAssets/);
  assert.match(source, /forceRole:\s*target === "logo" \? "logo"/);
  assert.match(source, /\/api\/brand-packaging/);
  assert.match(source, /method:\s*"PUT"/);
  assert.match(source, /logoAssetId/);
});
