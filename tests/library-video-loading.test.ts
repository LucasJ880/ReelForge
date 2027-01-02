import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("成品库的格子：鼠标移上来才有片子，移开就收，不预先下载历史成片；手指点下去是打开，不放片", async () => {
  const tile = await readFile(new URL("../src/components/library/hover-preview-video.tsx", import.meta.url), "utf8");
  assert.equal(tile.match(/<video/g)?.length, 1);
  assert.match(tile, /\{hovered \? \(\s*<video /);
  assert.match(tile, /onPointerEnter=\{\(event\) => setHovered\(event\.pointerType === "mouse"\)\}\s*onPointerLeave=\{\(\) => setHovered\(false\)\}/);
  /// 名字和链接在外面那一格上；片子只是给看的，不出声、不进读屏、不占一次 Tab
  assert.match(tile, /<video [^>]*\bautoPlay muted loop playsInline tabIndex=\{-1\} aria-hidden/);
});
