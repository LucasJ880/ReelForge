import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/// 文字从哪儿来：壳层读 shell.* 字典；成片页的按钮读成片页自己的文案表（2026-12-31 起，和成片页的说明放在一起写）
const SHELL_CLIENT_FILES: ReadonlyArray<[string, RegExp]> = [
  ["src/components/platform/platform-shell.tsx", /t\("shell\./],
  ["src/components/library/video-actions.tsx", /getFilmPageCopy\(locale\)/],
];

test("shell: 统一侧栏与核心表单使用 useTranslation", () => {
  for (const [file, source] of SHELL_CLIENT_FILES) {
    const src = readFileSync(resolve(file), "utf8");
    assert.match(
      src,
      /useTranslation\(\)/,
      `${file} 应使用 useTranslation 以支持语言切换`,
    );
    assert.match(src, source, `${file} 的文字要按语言从文案表取`);
  }
});

test("shell: 统一侧栏不得硬编码旧 Home / Billing 导航", () => {
  for (const file of ["src/components/platform/platform-shell.tsx"]) {
    const src = readFileSync(resolve(file), "utf8");
    assert.ok(
      !src.includes('label: "Home"'),
      `${file} 仍硬编码英文导航`,
    );
    assert.ok(
      !src.includes('label: "Billing"'),
      `${file} 仍硬编码 Billing`,
    );
  }
});
