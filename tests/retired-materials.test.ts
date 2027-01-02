import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

/** 退役的材质类名：样式表不再定义，组件也不再挂（空类名最容易留下来没人管）。 */
const RETIRED = /(?<![\w-])(?:x-(?:frame|pane|well|hatch)|studio-[a-z-]+|create-hero-title)(?![\w-])/u;

test("退役的材质类名没有人再用", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((name) => /\.(tsx|css)$/u.test(name));
  assert.deepEqual(files.filter((name) => RETIRED.test(readFileSync(`src/${name}`, "utf8"))), []);
});

test("组件里用到的 x- 材质，样式表都有定义；定义了的都有人用", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const defined = new Set([...css.matchAll(/^\s*\.(x-[a-z]+)\b/gmu)].map((match) => match[1]!));
  const components = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => readFileSync(`src/${name}`, "utf8"))
    .join("\n");
  const used = new Set([...components.matchAll(/(?<=["'`\s])(x-[a-z]+)(?=["'`\s])/gu)].map((match) => match[1]!));
  assert.deepEqual([...used].filter((name) => !defined.has(name)), []);
  assert.deepEqual([...defined].filter((name) => !used.has(name)), []);
});
