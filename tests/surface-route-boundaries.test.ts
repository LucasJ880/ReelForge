import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { ERROR_PAGE_COPY } from "../src/i18n/error-page-copy";
import { LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";

const read = (path: string) => readFileSync(path, "utf8");

/**
 * Next 只在「这一层的子页面换了」时才画 loading：工作区那一份管得到页面之间的切换，
 * 管不到从成品库点进一条片子、从指南点进一篇，所以那两个目录各有一份。
 */
test("换页时有回音：登录页、工作区、成片详情、指南正文都有加载提示，用的是同一个", () => {
  for (const folder of ["(auth)", "(platform)/app", "(platform)/app/library", "(platform)/app/library/[id]", "(platform)/app/guide", "(platform)/app/guide/[slug]"]) {
    assert.match(read(`src/app/${folder}/loading.tsx`), /^export \{ \w+Loading as default \} from "@\/components\/layout\/route-loading";$/m, folder);
  }
  const loading = read("src/components/layout/route-loading.tsx");
  assert.match(loading, /role="status"/);
  assert.match(loading, /data-route-state="loading"/);
  assert.match(loading, /motion-reduce:animate-none/);
  assert.match(loading, /x-late/, "快的时候不闪");
  const words = LOCALES.map((locale) => getPlatformCopy(locale).loading);
  assert.equal(new Set(words).size, LOCALES.length);
});

/// 2027-01-02：有了 loading，长一点的正文会先藏在一段隐藏的标记里，等脚本来揭开；脚本被拦的人打开隐私政策是一张白纸
test("隐私政策和条款不带 loading：正文就在第一份网页里", () => {
  assert.equal(existsSync("src/app/(public)/loading.tsx"), false);
  assert.equal(existsSync("src/app/loading.tsx"), false);
});

/**
 * 2027-01-02：全站的出错页是同一个。工作区以前那一份的「重试」只在原地重画一遍，
 * 服务端那次失败的结果还在，点了没有变化；现在都是整页重新加载。
 */
test("出错页说清下一步：重新加载、回去、或者写信；哪一层出错都一样", () => {
  const notice = read("src/components/layout/error-notice.tsx");
  assert.match(notice, /role="alert"/);
  assert.match(notice, /data-route-state="error"/);
  assert.match(notice, /onClick=\{\(\) => window\.location\.reload\(\)\}/);
  assert.match(notice, /href=\{inWorkspace \? "\/app\/library" : "\/"\}/);
  assert.doesNotMatch(notice, /next\/link/, "站内跳转离不开 global-error：网址变了，出错页还在");
  assert.match(notice, /mailto:\$\{contact\}/);
  assert.match(notice, /useContactEmail\(\)/);
  for (const file of ["src/app/error.tsx", "src/app/(public)/error.tsx", "src/app/(auth)/error.tsx", "src/app/(platform)/app/error.tsx"]) {
    const source = read(file);
    assert.match(source, /^"use client";/, file);
    assert.match(source, /<ErrorNotice error=\{error\}/, file);
    assert.doesNotMatch(source, /\breset\b/, file);
  }
  assert.match(read("src/app/(platform)/app/error.tsx"), /<ErrorNotice error=\{error\} inWorkspace \/>/);
  for (const locale of LOCALES) {
    const copy = ERROR_PAGE_COPY[locale];
    assert.ok(copy.body.includes("{contact}") && copy.code.includes("{code}"), locale);
  }

  const layout = read("src/app/layout.tsx");
  assert.match(layout, /<ContactProvider email=\{contactEmail\(\)\}>/, "浏览器自己读不到 AIVORA_CONTACT_EMAIL");

  /// 根布局自己坏掉时它的语言、字体、样式都没有：global-error 自带外壳，从浏览器里读语言
  const global = read("src/app/global-error.tsx");
  for (const part of [/<html lang=/, /<body>/, /\.\/globals\.css/, /readPublicAddress/, /LOCALE_COOKIE/, /navigator\.languages/]) {
    assert.match(global, part);
  }
});
