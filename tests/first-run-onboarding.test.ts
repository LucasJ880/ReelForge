import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import React from "react";
import { WorkflowRail } from "../src/components/video-generation/round-overview";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { count, createPageSource, renderApp, renderCreatePage, textOf } from "./helpers/create-page";

const DIALOG_PATH = "src/components/video-generation/first-run-onboarding-dialog.tsx";
const STUDIO_PATH = "src/components/video-generation/streamlined-video-studio.tsx";
const SHELL_PATH = "src/components/platform/platform-shell.tsx";
const CREATE_PAGE_PATH = "src/app/(platform)/app/create/page.tsx";

test("首启引导弹层：共享 Dialog（Esc 关闭 = 跳过、焦点陷阱），步骤与页内流程同源、中英双语", async () => {
  const dialog = await readFile(DIALOG_PATH, "utf8");
  assert.match(dialog, /data-testid="first-run-onboarding"/);
  // 1025 · B2.8：不再手写 role="dialog" 的 div（Esc 关不掉、没有焦点陷阱）
  assert.match(dialog, /from "@\/components\/ui\/dialog"/);
  assert.doesNotMatch(dialog, /role="dialog"/);
  assert.match(dialog, /onOpenChange=\{\(next\) => \{\s*if \(!next\) onSkip\(\);/);
  // 步骤只有一个来源：platform-copy 的 create.flowSteps，标题里的步数按步骤数填
  assert.match(dialog, /create\.flowSteps/);
  assert.match(dialog, /copy\.title\.replace\("\{n\}", String\(steps\.length\)\)/);
  assert.doesNotMatch(dialog, /STEPS_ZH|STEPS_EN/);

  const zh = getPlatformCopy("zh-CN").create;
  const en = getPlatformCopy("en-US").create;
  assert.equal(zh.flowSteps.length, 5);
  assert.equal(en.flowSteps.length, zh.flowSteps.length);
  assert.equal(zh.onboarding.title.replace("{n}", String(zh.flowSteps.length)), "5 步做出第一条视频");
  assert.equal(en.onboarding.title.replace("{n}", String(en.flowSteps.length)), "5 steps to your first video");
  assert.equal(zh.onboarding.keepHints, "在页面上留着新手提示");
  assert.equal(en.onboarding.keepHints, "Keep short hints on the page");
  assert.equal(zh.onboarding.skip, "跳过");
  assert.equal(zh.onboarding.start, "去放照片");
});

/// 2027-01-01：界面拆进各自的文件，这里直接看渲染出来的字
test("创作流程步数处处一致：提示条写五步、流程条与弹窗同源、表单不另编 01–06", () => {
  for (const [locale, title] of [["zh-CN", "第一次做，照这五步来"], ["en-US", "Your first video in five steps"]] as const) {
    const titles = getPlatformCopy(locale).create.flowSteps.map((step) => step.title);
    const page = renderCreatePage(locale);
    const guide = page.slice(page.indexOf('data-testid="streamlined-first-use-guide"'));
    assert.ok(textOf(guide).includes(title), locale);
    assert.deepEqual([...guide.matchAll(/<\/span>([^<]+)<\/li>/gu)].map((match) => match[1]), titles, `${locale} 提示条`);
    const rail = renderApp(locale, React.createElement(WorkflowRail, { current: 3, working: false, locale }));
    for (const step of titles) assert.ok(rail.includes(`<span>${step}</span>`), `${locale} 流程条：${step}`);
    assert.equal(count(rail, "<li"), titles.length);
  }
  const source = createPageSource();
  assert.doesNotMatch(source, /step="0\d"/, "表单里的几项属于五步流程的前两步，不再另编序号");
  for (const step of getPlatformCopy("zh-CN").create.flowSteps) {
    assert.doesNotMatch(step.title + step.body, /Image 2/);
  }
});

/// 2027-01-01：不再第一次打开就自动弹（iPhone SE 上它比屏幕还高，按钮在屏幕外，人卡在第一步）。
/// 新人看得到的介绍只剩页面上那条五步提示；弹层留给「重开新手指引」
test("弹层只在 guide=open 时打开；缺省不弹，页面上保留可隐藏的五步引导", async () => {
  const studio = await readFile(STUDIO_PATH, "utf8");
  assert.match(studio, /const \[onboardingOpen, setOnboardingOpen\] = useState\(forceOnboarding\);/);
  assert.equal(studio.match(/setOnboardingOpen\(true\)/g), null, "没有别的地方会自己弹出来");
  assert.doesNotMatch(createPageSource(), /ONBOARDING_STORAGE_KEY/);
  assert.ok(renderCreatePage("zh-CN").includes('data-testid="streamlined-first-use-guide"'));
});

/// 共享弹窗自己限高、能滚；按钮那一条贴在弹窗下沿。小屏上的样子另在真浏览器里看过（375×553、320×454）
test("弹层不会比手机屏幕高：内容在里面滚，「开始创作」一直看得见", async () => {
  const [dialog, shared] = await Promise.all([readFile(DIALOG_PATH, "utf8"), readFile("src/components/ui/dialog.tsx", "utf8")]);
  assert.match(shared, /max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(shared, /overflow-y-auto/);
  assert.match(dialog, /className="sticky -bottom-6 [^"]*bg-popover/);
  assert.match(dialog, /initialFocus=\{start\}/);
});

test("create 页透传 guide 参数；顶栏问号进使用指南，指南的上手篇重开新手指引", async () => {
  const [page, shell, guide] = await Promise.all([
    readFile(CREATE_PAGE_PATH, "utf8"),
    readFile(SHELL_PATH, "utf8"),
    readFile("src/lib/guide/guide-articles.ts", "utf8"),
  ]);
  assert.match(page, /guide/);
  assert.match(page, /forceOnboarding/);
  /// 2026-10-28：顶栏问号直达使用指南；「10 分钟做出第一条视频」的主行动带 guide=open 重开页内新手指引
  assert.match(shell, /href="\/app\/guide"[\s\S]{0,80}data-testid="topbar-help"/);
  assert.match(guide, /slug: "quick-start",[\s\S]{0,120}href: "\/app\/create\?guide=open"/);
});
