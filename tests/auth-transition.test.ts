import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { safeReturnPath } from "../src/lib/safe-return-path";

const ROOT = process.cwd();

test("RF-009 login goes to the workspace in one step and stays busy until the page changes", async () => {
  const login = await readFile(path.join(ROOT, "src/app/(auth)/login/page.tsx"), "utf8");

  assert.match(login, /window\.location\.replace\(from\.includes\("#"\) \? from : `\$\{from\}\$\{window\.location\.hash\}`\)/, "the #anchor of the link she came by survives sign-in");
  assert.doesNotMatch(login, /router\.push\(from\);\s*router\.refresh\(\);/);
  assert.doesNotMatch(login, /router\.prefetch\(/);
  /// 以前盖一整屏「正在打开」；现在按钮自己转着，成功之后不复位，所以点不了第二次
  const success = login.slice(login.indexOf("window.location.replace(from") - 500, login.indexOf("window.location.replace(from"));
  assert.doesNotMatch(success.slice(success.lastIndexOf("return fail(")), /setBusy\(false\)/);
  assert.match(login, /<Button type="submit" busy=\{busy\} className="w-full">[\s\S]{0,160}motion-reduce:animate-none/);
});

test("RF-009 login fallback is the final workspace route, not a redirect hop", async () => {
  const login = await readFile(
    path.join(ROOT, "src/app/(auth)/login/page.tsx"),
    "utf8",
  );
  /// 落点搬进 safeReturnPath（登录页只认站内工作台的路径），缺省仍直接是创作页
  assert.match(login, /const from = safeReturnPath\(searchParams\.get\("from"\)\);/);
  assert.equal(safeReturnPath(null), "/app/create");
  assert.doesNotMatch(login, /searchParams\.get\("from"\) \|\| "\/"/);
});
