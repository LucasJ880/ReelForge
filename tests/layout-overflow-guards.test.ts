import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

test("auth gate: picture only when the window is wide and tall, form column bounded, no wall that can overflow", async () => {
  const source = await readFile(
    path.join(ROOT, "src/app/(auth)/layout.tsx"),
    "utf8",
  );
  // 登录门与首页同一张窗边木桌：窄的、矮的窗口不摆，填长表单时留在原地；右侧表单限宽，不再有三格样片墙。
  assert.match(source, /<div className="show-gate sticky top-0 hidden self-start gate:block">\s*<section className="show-hero"/);
  assert.match(source, /<div className="x-sheet w-full max-w-md space-y-6">/);
  const globals = await readFile(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(globals, /@custom-variant gate \(@media \(min-width: 1024px\) and \(min-height: 560px\)\);/);
  assert.doesNotMatch(source, /x-wall|listActiveStyleTemplates/);
});

test("brand page stacks on phones and never scrolls sideways", async () => {
  const source = await readFile(
    path.join(ROOT, "src/components/brand/your-brand.tsx"),
    "utf8",
  );
  assert.match(source, /grid items-start gap-8 lg:grid-cols-\[minmax\(0,34rem\)_auto\]/);
  assert.match(source, /min-w-0/);
  assert.doesNotMatch(source, /overflow-x-auto/);
});
