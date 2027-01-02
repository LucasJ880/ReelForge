import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

/**
 * 2026-10-30 CEO 反馈「创意模板是白底的，看不到」：展开的选项面板由浏览器自己画，
 * 系统的深浅和页面不一致时会底色、字色各跟各的。面板不在页面里，截图拍不到，只能把样式本身锁住。
 */
const globals = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
const tokens = readFileSync(resolve(process.cwd(), "src/styles/tokens.css"), "utf8");

test("原生下拉的选项面板：底色和字色一起写死，不跟着系统的深浅走", () => {
  assert.match(tokens, /:root \{\s*color-scheme: light;/);
  assert.match(
    globals,
    /select option,\s*select optgroup\s*\{\s*background-color:\s*var\(--popover\);\s*color:\s*var\(--popover-foreground\);\s*\}/,
  );
});

test("选项面板用到的 token 在 :root 上有定义（否则回落成浏览器自己的颜色）", () => {
  const root = tokens.slice(tokens.indexOf(":root {"));
  assert.match(root, /--popover:\s*[^;]+;/);
  assert.match(root, /--popover-foreground:\s*[^;]+;/);
});
