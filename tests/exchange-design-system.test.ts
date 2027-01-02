import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";

const read = (path: string) => readFile(path, "utf8");

const sources = async (dir: string) => {
  const files = (await readdir(dir, { recursive: true })).filter((name) => /\.tsx?$/.test(name)).map((name) => `${dir}/${name}`);
  return Promise.all(files.map(async (path) => ({ path, text: await read(path) })));
};

const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** #rrggbb 两色的对比度（WCAG 2.2） */
function contrast(one: string, two: string): number {
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  const [light, dark] = [luminance(one), luminance(two)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

test("配色：窗边的木桌（2027-01-02 起整站一个基调）。每种字色在它会出现的底上都够清楚", async () => {
  const tokens = await read("src/styles/tokens.css");
  const color = (name: string) => {
    const value = tokens.match(new RegExp(`--${name}: (#[\\da-f]{6});`))?.[1];
    assert.ok(value, `tokens.css 里没有 --${name}`);
    return value;
  };
  assert.match(tokens, /color-scheme: light;/);
  assert.equal(color("bg"), "#f5f3ee", "页面底色就是首屏照片里那面墙的颜色，换了要连照片一起看");

  const papers = ["bg-deep", "bg", "surface", "surface-sunken", "surface-raised"];
  for (const paper of papers) {
    assert.ok(contrast(color("text-primary"), color(paper)) >= 12, `正文 on ${paper}`);
    assert.ok(contrast(color("text-secondary"), color(paper)) >= 6, `次要文字 on ${paper}`);
    assert.ok(contrast(color("text-tertiary"), color(paper)) >= 4.5, `第三档文字 on ${paper}`);
    for (const signal of ["accent", "accent-strong", "success", "gold", "danger", "iris"]) {
      assert.ok(contrast(color(signal), color(paper)) >= 4.5, `${signal} on ${paper}`);
    }
  }
  assert.ok(contrast(color("text-primary"), color("surface-active")) >= 12);
  assert.ok(contrast(color("text-secondary"), color("surface-active")) >= 6);
  /// 输入框的边要看得出来在哪
  for (const paper of ["bg", "surface"]) assert.ok(contrast(color("input"), color(paper)) >= 3, `输入框的边 on ${paper}`);
  /// 实底按钮上都是白字
  for (const fill of ["primary-fill", "primary-fill-hover", "danger", "accent"]) assert.ok(contrast("#ffffff", color(fill)) >= 4.5, fill);
});

test("全站一套字体：没有等宽字体、没有全大写、没有拉开的字距；数字在根上就等宽对齐", async () => {
  const [layout, tokens, globals] = await Promise.all([read("src/app/layout.tsx"), read("src/styles/tokens.css"), read("src/app/globals.css")]);
  /// 中文用设备自带的字体：中文网页字体一页近 1 MB，排在它后面的按钮和图片要晚好几秒
  assert.deepEqual([...layout.matchAll(/^const \w+ = (\w+)\(\{/gm)].map((match) => match[1]), ["Archivo"]);
  assert.match(tokens, /--font-family: var\(--font-archivo\), "PingFang SC", "Microsoft YaHei"/);
  assert.match(globals, /html \{[^}]*font-variant-numeric: tabular-nums;/);
  const offenders = (await sources("src")).filter((file) => /(?<![\w-])(?:font-mono|uppercase|tracking-(?!normal)[\w[]|text-(?:micro|data|label))(?![\w-])/.test(stripComments(file.text)));
  assert.deepEqual(offenders.map((file) => file.path), []);
});

test("工作区壳层：240px 侧栏，没有顶栏；没有行情条、时钟与编号键帽", async () => {
  const [shell, globals] = await Promise.all([read("src/components/platform/platform-shell.tsx"), read("src/app/globals.css")]);
  assert.match(shell, /className="workspace/);
  assert.match(shell, /<aside className="sticky top-0 z-20 hidden h-dvh w-60 [^"]*overflow-y-auto/);
  assert.doesNotMatch(shell, /<header className="sticky/);
  assert.match(shell, /data-testid="sidebar-new-video"/);
  assert.match(shell, /className="x-page x-enter"/);
  // 实时点只给「正在发生」：成品库旁边有片子在做时才亮
  assert.match(shell, /\{making \? <span className="x-live" aria-hidden \/> :/);
  assert.doesNotMatch(shell, /<Tape |ExchangeTape|function Clock|<kbd/);
  // 触控板回弹时侧栏留在原地、正文下坠
  assert.match(globals, /:root:has\(\.workspace\) \{[^}]*overscroll-behavior-y: none;/);
  // 不发光，也没有毛玻璃
  assert.doesNotMatch(globals, /radial-gradient|backdrop-filter/);
});

test("工作区：导航上的记号来自 owner-scoped 脉搏；账号那一行打开菜单，不是一点就退出", async () => {
  const [layout, shell, readings] = await Promise.all([
    read("src/app/(platform)/app/layout.tsx"),
    read("src/components/platform/platform-shell.tsx"),
    read("src/lib/services/exchange-readings.ts"),
  ]);
  // 首屏脉搏与 /api/exchange/pulse 同一个函数，只读本人
  assert.match(layout, /loadPulse\(userId\)/);
  assert.match(layout, /const userId = session\.user\.id/);
  assert.doesNotMatch(layout, /failedJobs|status:\s*\{\s*in:\s*\["EXPANDING", "RUNNING", "PAUSED"\]/);
  // 生产带与批次读数随批量生产 2026-11-17 下线：脉搏不再查批次
  assert.doesNotMatch(readings, /db\.batchJob\./);
  // 只有一个工作区：没有「切换工作区」；写着店名的那一行打开的是账号菜单
  assert.doesNotMatch(shell, /shell\.platformShell\.switchWorkspace/);
  const menu = await read("src/components/platform/account-menu.tsx");
  assert.match(menu, /shell\.platformShell\.accountSignOut/);
  assert.match(menu, /<DropdownMenuTrigger[\s\S]*?data-testid=\{inSidebar \? "account-menu-trigger" : "account-menu-trigger-phone"\}/);
  const trigger = menu.slice(menu.indexOf("<DropdownMenuTrigger"), menu.indexOf("</DropdownMenuTrigger>"));
  assert.doesNotMatch(trigger, /signOut/);
});

test("工作区移动端：媒体网格与响应式表格均避免内容撑破 390px", async () => {
  /// 成品库那面墙：手机上两列，格子和名字都能缩（min-w-0 + truncate），不把页面顶出横向滚动
  const wall = await read("src/components/library/finished-wall.tsx");
  assert.match(wall, /<ul className="grid min-w-0 grid-cols-2 /);
  assert.match(wall, /<li className="group\/tile min-w-0"/);
  assert.match(wall, /<p className="line-clamp-2 min-h-\[2lh\] text-pretty text-body font-medium"/);
});
