import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { safeReturnPath } from "../src/lib/safe-return-path";

const ROOT = process.cwd();

test("RF-009 login owns a persistent branded transition surface", async () => {
  await access(path.join(ROOT, "src/components/auth/auth-transition-screen.tsx"));
  const [login, transition] = await Promise.all([
    readFile(path.join(ROOT, "src/app/(auth)/login/page.tsx"), "utf8"),
    readFile(path.join(ROOT, "src/components/auth/auth-transition-screen.tsx"), "utf8"),
  ]);

  assert.match(login, /<AuthTransitionScreen/);
  assert.match(login, /router\.replace\(from\)/);
  assert.doesNotMatch(login, /router\.push\(from\);\s*router\.refresh\(\);/);
  assert.doesNotMatch(login, /router\.prefetch\(/);
  assert.match(transition, /data-auth-transition="active"/);
  assert.match(transition, /fixed inset-0/);
  assert.match(transition, /motion-reduce:animate-none/);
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
