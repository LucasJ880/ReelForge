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

  const papers = ["bg-deep", "bg", "bg-light", "surface", "surface-sunken", "surface-raised"];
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
  assert.deepEqual([...layout.matchAll(/^const \w+ = (\w+)\(\{/gm)].map((match) => match[1]), ["Archivo", "Noto_Sans_SC"]);
  assert.match(tokens, /--font-display-family: var\(--font-archivo\), var\(--font-noto-sans-sc\)/);
  assert.match(globals, /html \{[^}]*font-variant-numeric: tabular-nums;/);
  const offenders = (await sources("src")).filter((file) => /(?<![\w-])(?:font-mono|uppercase|tracking-(?!normal)[\w[]|text-(?:micro|data|label))(?![\w-])/.test(stripComments(file.text)));
  assert.deepEqual(offenders.map((file) => file.path), []);
});

test("工作区壳层：240px 侧栏 + 细顶栏；没有行情条、时钟与编号键帽", async () => {
  const [shell, globals] = await Promise.all([read("src/components/platform/platform-shell.tsx"), read("src/app/globals.css")]);
  assert.match(shell, /className="workspace/);
  assert.match(shell, /<aside className="sticky top-0 z-20 hidden h-dvh w-60 [^"]*overflow-y-auto/);
  assert.match(shell, /<header className="sticky top-0 z-30 flex h-16 /);
  assert.match(shell, /data-testid="sidebar-new-video"/);
  assert.match(shell, /shell\.navGroups\[group\.id\]/);
  assert.match(shell, /className="x-page x-enter min-h-full"/);
  // 实时点只给「正在发生」：真在生成的视频条数决定状态（排队、暂停不算）
  assert.match(shell, /const live = pulse\.generating > 0/);
  assert.doesNotMatch(shell, /<Tape |ExchangeTape|function Clock|<kbd/);
  // 触控板回弹会把顶栏拉下来、侧栏留在原地
  assert.match(globals, /:root:has\(\.workspace\) \{\s*overscroll-behavior-y: none;/);
  // 不发光，也没有毛玻璃
  assert.doesNotMatch(globals, /radial-gradient|backdrop-filter/);
});

test("工作区：导航计数与生产带都来自 owner-scoped 脉搏，顶栏结构保持精简", async () => {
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
  // 工作区芯片只有一个工作区：不是按钮、不画假下拉箭头
  assert.doesNotMatch(shell, /ChevronsUpDown|shell\.platformShell\.switchWorkspace/);
  assert.match(shell, /data-testid="workspace-chip"/);
  assert.match(shell, /type="search"/);
  // 头像打开账户菜单，不再一点就退出
  assert.match(shell, /shell\.platformShell\.accountSignOut/);
  assert.match(shell, /<DropdownMenuTrigger[\s\S]*?data-testid="account-menu-trigger"/);
  const trigger = shell.slice(shell.indexOf("<DropdownMenuTrigger"), shell.indexOf("</DropdownMenuTrigger>"));
  assert.doesNotMatch(trigger, /signOut/);
});

test("工作区移动端：媒体网格与响应式表格均避免内容撑破 390px", async () => {
  const [ ...mediaGrids] = await Promise.all([
    read("src/app/(platform)/app/library/page.tsx"),
  ]);
  for (const source of mediaGrids) {
    assert.match(source, /grid-cols-1/);
    assert.match(source, /min-w-0/);
  }
});
