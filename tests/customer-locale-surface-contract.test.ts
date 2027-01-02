import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const shell = readFileSync(
  "src/components/platform/platform-shell.tsx",
  "utf8",
);

test("390px /app shell exposes the same locale switcher as desktop", () => {
  /// 语言只在账号菜单里换，电脑和手机是同一份菜单（手机顶上不再另摆一颗地球）
  assert.equal((shell.match(/<LanguageSwitcher/g) ?? []).length, 0);
  assert.equal((shell.match(/<AccountMenu placement="(sidebar|head)"/g) ?? []).length, 2, "the phone head and the sidebar open the same menu");
  const accountMenu = readFileSync("src/components/platform/account-menu.tsx", "utf8");
  assert.match(accountMenu, /<DropdownMenuRadioGroup value=\{locale\} onValueChange=\{setLocale\}>/, "account menu must switch language on desktop and mobile");
  assert.match(accountMenu, /PUBLISHED_LOCALES\.map/);
});

