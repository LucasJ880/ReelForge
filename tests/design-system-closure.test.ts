import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "../src/components/ui/button";

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const file = path.join(directory, entry);
    return statSync(file).isDirectory() ? walk(file) : [file];
  });
}

test("全站只有一套 token：没有按页面另开的配色或字号", () => {
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  const blocks = [...tokens.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/^([^\s{}][^{}]*)\{/gm)].map((match) => match[1]!.trim());
  assert.deepEqual(blocks, [":root", "@theme inline"]);
  assert.match(tokens, /color-scheme: light;/);
  assert.doesNotMatch(tokens, /color-scheme:\s*dark/);
  const retired = walk("src").filter((file) => /\.(?:css|tsx?)$/.test(file) && /\b(?:desk|gate)-theme\b/.test(readFileSync(file, "utf8")));
  assert.deepEqual(retired, []);
});

test("手机和平板的尺寸规矩只写一处：控件 44px 高，输入框字号 16px（再小 iPhone 会把整页放大）", () => {
  const rule = readFileSync("src/app/globals.css", "utf8").match(
    /@media \(max-width: 767px\), \(pointer: coarse\) \{\s*([^{]+)\{\s*--control-height: 2\.75rem;\s*\}\s*([^{]+)\{\s*--font-size-body: 1rem;\s*\}\s*\}/,
  );
  assert.ok(rule, "globals.css 里没有这条规矩");
  const selectors = (list: string) => list.split(/,\s*\n\s*/).map((item) => item.trim());
  assert.deepEqual(selectors(rule[1]!), [":root"]);
  assert.deepEqual(selectors(rule[2]!), ["input", "textarea", "select"]);
  const ownRules = walk("src").filter((file) => /\.tsx?$/.test(file) && /\[--(?:control-height|font-size-body):/.test(readFileSync(file, "utf8")));
  assert.deepEqual(ownRules, []);
});

test("键盘焦点看得见：outline-none 会把后面的 focus-visible:outline-2 一起关掉，两个不能写在一起", () => {
  const silent = walk("src")
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) => [...readFileSync(file, "utf8").matchAll(/"[^"\n]*"/g)].some(([text]) => / outline-none /.test(text) && / focus-visible:outline-2 /.test(text)));
  assert.deepEqual(silent, []);
  /// 提示条里的按钮：组件自带的焦点圈是一圈黑影，深色条上看不见
  assert.match(readFileSync("src/components/ui/sonner.tsx", "utf8"), /actionButton: "focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-ring/);
});

/// 2027-01-02：清理时删了 --shadow-panel 这个值，弹窗、菜单和开关上的 shadow-panel 就成了空名字，没有任何报错
test("组件里写的样式名都真的有样式", async () => {
  const entry = path.resolve("src/app/globals.css");
  const { css } = await postcss([tailwind({ optimize: false })]).process(readFileSync(entry, "utf8"), { from: entry });
  const unescape = (name: string) => name.replace(/\\([0-9a-f]+) |\\(.)/gi, (_, code: string | undefined, char: string) => (code ? String.fromCodePoint(parseInt(code, 16)) : char));
  const known = new Set([...css.matchAll(/\.((?:\\[0-9a-f]+ |\\.|[\w-])+)/gi)].map(([, name]) => unescape(name!)));
  assert.ok(known.size > 500 && known.has("min-h-(--control-height)"), `只认出 ${known.size} 个样式名`);
  const empty = walk("src")
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/"([^"\n]+)"/g)].flatMap(([, text]) => {
        const names = text!.split(/\s+/).filter(Boolean);
        /// group/名字、peer/名字 只是给别的样式认的记号，自己没有样式
        const missing = names.filter((name) => !known.has(name) && !/^(?:group|peer)\//.test(name));
        /// 一串字里至少一半是认得的样式名，才当它是 className
        return names.length > 1 && missing.length * 2 < names.length ? missing.map((name) => `${file}: ${name}`) : [];
      }),
    );
  assert.deepEqual(empty, []);
});

/// 原生的 disabled 一打开，焦点就掉到页面最上面；正在做事的按钮用 busy
test("正在做事的按钮：再点没反应，焦点还在它身上；真按不得的才用原生的 disabled", () => {
  const button = (props: React.ComponentProps<typeof Button>) => renderToStaticMarkup(React.createElement(Button, props, "Save"));
  const busy = button({ busy: true });
  assert.match(busy, /aria-disabled="true"/);
  assert.match(busy, / data-disabled=""/, "样子跟着变淡");
  assert.doesNotMatch(busy, / disabled=""/);
  assert.match(button({ disabled: true }), / disabled=""/);
  assert.doesNotMatch(button({ busy: false }), /disabled=""|aria-disabled/);
});

test("literal DOM colors stay in the single token source", () => {
  const offenders = walk("src")
    .filter((file) => /\.(?:css|tsx?)$/.test(file))
    .filter((file) => file !== "src/styles/tokens.css")
    .flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return /#[\da-f]{3,8}\b|(?:rgb|hsl|oklch)a?\(/i.test(source) ? [file] : [];
    });
  assert.deepEqual(offenders, []);
});

test("主按钮的底色不当文字色：链接和当前项是湖蓝 text-accent，普通的字是 text-foreground", () => {
  const offenders = walk("src")
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) => /(?<![\w-])(?:[\w-]+:)*text-primary(?![\w-])/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("font and motion roles are tokenized and motion is capped at 300ms", () => {
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  const layout = readFileSync("src/app/layout.tsx", "utf8");
  for (const token of ["--font-body-family", "--font-display-family", "--motion-fast", "--motion-base", "--ease-out"]) {
    assert.match(tokens, new RegExp(token));
  }
  for (const font of ["Archivo", "Noto_Sans_SC"]) assert.match(layout, new RegExp(font));
  for (const fallback of ["PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC"]) {
    assert.match(tokens, new RegExp(fallback));
  }
  const motionValues = [...tokens.matchAll(/--motion-[\w-]+:\s*(\d+)ms/g)].map((match) => Number(match[1]));
  assert.ok(motionValues.length >= 2);
  assert.ok(motionValues.every((duration) => duration <= 300));
  assert.match(readFileSync("src/app/globals.css", "utf8"), /prefers-reduced-motion:\s*reduce/);
});

test("旧玻璃世界零残留：没有品牌橙、没有毛玻璃（2027-01-02 起首页也不例外）、没有 glass/editorial 材质名", () => {
  const sources = walk("src").filter((file) => /\.(?:css|tsx?)$/.test(file));
  const offenders = sources.flatMap((file) => {
    const source = readFileSync(file, "utf8");
    const hits = [
      /ff4d00/i.test(source) ? "brand orange #ff4d00" : "",
      /backdrop-filter|backdrop-blur/.test(source) ? "backdrop blur" : "",
      /\bglass-(?:pane|well|sheen|edge|card)|editorial-(?:card|page|display)|studio-(?:theme|canvas|panel|label)\b|--ambient-/.test(source)
        ? "glass/editorial material name"
        : "",
    ].filter(Boolean);
    return hits.map((hit) => `${file}: ${hit}`);
  });
  assert.deepEqual(offenders, []);
  // 标识是画出来的名字，只有一种颜色；别处不再用大写字母另拼一个
  const logo = readFileSync("src/components/ui/logo.tsx", "utf8");
  assert.match(logo, /aria-label="Aivora"/);
  assert.match(logo, /fill="currentColor"/);
  for (const file of walk("src").filter((path) => path.endsWith(".tsx"))) {
    assert.doesNotMatch(readFileSync(file, "utf8"), />\s*AIVORA\s*</, file);
  }
});

test("客户面不用 ✨ 图标：主行动用说清动作的图标（研究禁用项）", () => {
  const offenders = walk("src")
    .filter((file) => /\.tsx$/.test(file))
    .filter((file) => /\b(?:Sparkles|WandSparkles)\b/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("状态记号是一套自绘 SVG，不用字体回退的 ▲●◐▼‖× 字符", () => {
  const tick = readFileSync("src/components/exchange/status-tick.tsx", "utf8");
  assert.match(tick, /export function TickGlyph/);
  assert.match(tick, /<svg viewBox="0 0 12 12"/);
  for (const source of [tick, readFileSync("src/components/platform/platform-shell.tsx", "utf8")]) {
    assert.doesNotMatch(source, /glyph:\s*"[▲●◐▼‖×]"/);
  }
});
