import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("library and batch cards do not preload historical video URLs", async () => {
  const [libraryPreview] = await Promise.all([
    readFile(new URL("../src/components/library/hover-preview-video.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(libraryPreview, /preload="none"/);
  assert.doesNotMatch(libraryPreview, /preload="metadata"/);
  /// 2027-01-02：名字和链接在外面那一格上；片子只是给看的，不进读屏、不占一次 Tab
  assert.match(libraryPreview, /tabIndex=\{-1\}\s*aria-hidden/);
  assert.match(libraryPreview, /onPointerEnter=\{play\}\s*onPointerLeave=\{reset\}/);
  assert.match(libraryPreview, /\bmuted\b/);
});
