import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("RF-036: protected platform navigation cannot prefetch after sign-out clears auth", async () => {
  const source = await readFile(
    "src/components/platform/platform-shell.tsx",
    "utf8",
  );
  /// 侧栏和手机底部那一排共用同一个 link 构造器；壳层和账号菜单里每一个 <Link> 都不预取
  assert.match(source, /<Link\s+key=\{id\}\s+href=\{item\.href\}[\s\S]{0,160}prefetch=\{false\}/);
  assert.match(source, /href="\/app\/create"\s+prefetch=\{false\}\s+data-testid="sidebar-new-video"/);
  const menu = await readFile("src/components/platform/account-menu.tsx", "utf8");
  for (const [name, file] of [["shell", source], ["account menu", menu]] as const) {
    const links = file.match(/<Link\b[^>]*>/g) ?? [];
    assert.ok(links.length > 0, name);
    for (const link of links) assert.match(link, /prefetch=\{false\}/, `${name}: protected links must never prefetch (${link.slice(0, 60)})`);
  }
});
