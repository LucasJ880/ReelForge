import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("适配器 id 只有 shuyu / mock：不启用 fal / 阿里(D-2 / D-8)，runway 与直连 Seedance 的适配器已删", async () => {
  const source = await readFile(
    "src/lib/video-generation/providers/types.ts",
    "utf8",
  );
  /// 2026-11-16 Runway 适配器、2026-11-17 直连 Seedance 适配器（byteplus）已删；fal / 阿里仍不启用
  assert.match(source, /readonly id: "shuyu" \| "mock";/);
  assert.doesNotMatch(source, /alibaba_wan|"fal"|"runway"|"byteplus"/);
});
