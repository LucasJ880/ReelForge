import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SwitchRow } from "../src/components/ui/switch-row";
import { LOCALES } from "../src/i18n/config";
import { getDictionary } from "../src/i18n/dictionaries";

const read = (file: string) => readFileSync(file, "utf8");

test("开关的名字只是标题那一句，下面的小字是说明", () => {
  const html = renderToStaticMarkup(
    createElement(SwitchRow, { label: "Captions", hint: "The words of the voice-over, in the picture.", checked: true, onChange: () => {} }),
  );
  const input = /<input[^>]*>/.exec(html)?.[0] ?? "";
  const textOf = (attribute: string) => {
    const id = new RegExp(`${attribute}="([^"]+)"`).exec(input)?.[1];
    return id ? new RegExp(`<span id="${id}"[^>]*>([^<]*)</span>`).exec(html)?.[1] : undefined;
  };
  assert.equal(textOf("aria-labelledby"), "Captions");
  assert.equal(textOf("aria-describedby"), "The words of the voice-over, in the picture.");

  const bare = renderToStaticMarkup(createElement(SwitchRow, { label: "End card", checked: false, onChange: () => {} }));
  assert.doesNotMatch(bare, /aria-describedby/, "没有小字就没有说明");
  const named = renderToStaticMarkup(createElement(SwitchRow, { label: "End card", "aria-labelledby": "own", checked: false, onChange: () => {} }));
  assert.match(named, /<input[^>]*aria-labelledby="own"/, "调用的人自己给的名字算数");
});

test("长弹窗里 Tab 到的那一格不躲在标题条、按钮条后面；手机上两颗按钮叠着，下面留得更多", () => {
  const popup = /<DialogPrimitive\.Popup[\s\S]*?className=\{cn\(\s*"([^"]*)"/.exec(read("src/components/ui/dialog.tsx"))?.[1] ?? "";
  assert.match(popup, /\boverflow-y-auto\b/);
  assert.match(popup, /(?<!:)\bscroll-pt-20 scroll-pb-24 max-sm:scroll-pb-40\b/);
});

test("「做好了」的提示停 10 秒、带着去看的按钮；弹窗开着时退到遮罩后面", () => {
  const hook = read("src/components/exchange/use-ready-announcement.ts");
  assert.match(hook, /duration: 10_000,\s+action: \{ label: message\.action, onClick: \(\) => onOpen\(message\.href\) \}/);
  const css = read("src/app/globals.css");
  const layer = Number(/body:has\(\[data-slot="dialog-content"\]\) \[data-sonner-toaster\] \{\s*z-index: (\d+);/.exec(css)?.[1]);
  const overlay = Number(/data-slot="dialog-overlay"\s+className=\{cn\(\s*"[^"]*\bz-(\d+)\b/.exec(read("src/components/ui/dialog.tsx"))?.[1]);
  assert.ok(layer < overlay, `提示 ${layer} 要在遮罩 ${overlay} 下面`);
  assert.match(read("src/components/ui/dialog.tsx"), /data-slot="dialog-content"/);
});

test("提示那一块：名字跟着界面语言，字体跟着页面", () => {
  const toaster = read("src/components/ui/sonner.tsx");
  assert.match(toaster, /containerAriaLabel=\{t\("common\.notifications"\)\}/);
  assert.match(toaster, /fontFamily: "inherit"/);
  for (const locale of LOCALES) assert.ok(getDictionary(locale).common.notifications, locale);
  assert.equal(getDictionary("zh-CN").common.notifications, "通知");
});
