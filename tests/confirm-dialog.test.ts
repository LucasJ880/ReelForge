import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { Dialog } from "../src/components/ui/dialog";
import { LOCALES } from "../src/i18n/config";
import { getGrowthCopy } from "../src/i18n/growth-copy";

/**
 * 2026-11-10 界面收尾：
 *  - 三处浏览器原生确认框（归档询盘、停用追踪链接、退出故事板）换成站内 ConfirmDialog；
 *  - 桌面侧栏不再把「创作」页列三遍（按钮 + 分组标题 + 导航项）；
 */

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/u.test(name) ? [path] : [];
  });
}

test("门禁：src 里不再出现浏览器原生的 confirm / alert / prompt", () => {
  const offenders = sourceFiles("src").filter((path) =>
    /\bwindow\.(?:confirm|alert|prompt)\(|(?<![.\w])(?:confirm|alert)\(/u.test(readFileSync(path, "utf8")),
  );
  assert.deepEqual(offenders, [], "用 ConfirmDialog（src/components/ui/confirm-dialog.tsx）");
});

test("ConfirmDialog：确认与取消的字由调用方给，取消只是关掉，忙的时候关不掉", () => {
  const dialog = readFileSync("src/components/ui/confirm-dialog.tsx", "utf8");
  assert.match(dialog, /^"use client";/);
  assert.match(dialog, /<DialogClose render=\{<Button type="button" variant="outline" disabled=\{busy\} \/>\}>\{cancelLabel\}<\/DialogClose>/);
  assert.match(dialog, /variant=\{tone === "danger" \? "destructive" : "default"\}/);
  assert.match(dialog, /onOpenChange=\{\(next\) => \(busy \? undefined : onOpenChange\(next\)\)\}/);
  /// 组件自己不带任何「确定」「OK」这类默认字
  assert.doesNotMatch(dialog.replace(/\/\*\*[\s\S]*?\*\//u, ""), /确定|>OK<|Confirm</u);
});

/// 2027-01-02：双击「取消这条视频」，第二下落在刚铺开的遮罩上，确认框一闪就没了，像是没反应
test("双击打开的窗口不会被第二下关掉；单独点一下旁边照常关", () => {
  const asked: boolean[] = [];
  const press = (detail: number) => {
    let cancelled = false;
    const dialog = Dialog({ open: true, onOpenChange: (open) => void asked.push(open) });
    dialog.props.onOpenChange(false, { reason: "outside-press", event: { detail }, cancel: () => void (cancelled = true) });
    return cancelled;
  };
  assert.equal(press(2), true);
  assert.deepEqual(asked, []);
  assert.equal(press(1), false);
  assert.deepEqual(asked, [false]);
});

test("询盘归档 / 追踪链接停用：标题带上是哪一条，正文说后果，按钮写动作", () => {
  for (const locale of LOCALES) {
    const copy = getGrowthCopy(locale).leads;
    assert.match(copy.archiveTitle, /\{name\}/);
    assert.match(copy.linkArchiveTitle, /\{name\}/);
    for (const text of [copy.archiveBody, copy.linkArchiveBody, copy.confirmCancel]) assert.ok(text.length > 0);
  }
  const zh = getGrowthCopy("zh-CN").leads;
  assert.match(zh.archiveBody, /记录会保留/);
  assert.match(zh.linkArchiveBody, /打不开/);
  assert.match(zh.linkArchiveBody, /点击记录会保留/);

  const board = readFileSync("src/components/leads/leads-board.tsx", "utf8");
  assert.match(board, /title=\{fillGrowth\(copy\.archiveTitle, \{ name: archiving\?\.name \?\? "" \}\)\}/);
  assert.match(board, /confirmLabel=\{copy\.archive\}/);
  assert.match(board, /if \(archiving\) void patch\(archiving\.id, \{ archived: true \}\);/);

  const links = readFileSync("src/components/leads/tracked-links-panel.tsx", "utf8");
  assert.match(links, /tone="danger"\s+busy=\{disableBusy\}/);
  assert.match(links, /confirmLabel=\{copy\.linkArchive\}/);
  /// 点图标只是打开确认框，真正停用在确认之后
  assert.match(links, /onClick=\{\(\) => \{\s+setDisabling\(link\);\s+setDisableOpen\(true\);\s+\}\}/);
});

/// 2027-01-02：这颗按钮现在叫它真做的事，「改描述，重写脚本」；丢掉脚本之前照样先问
test("改描述、重写脚本：先问，确认后才丢掉这份脚本；取消被拒时脚本还在", () => {
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /onChangeDescription=\{\(\) => setDiscard\("asking"\)\}/);
  /// 画面没画成、也重画不了时，大按钮走的也是这同一问
  assert.match(studio, /case "restart":\s+return setDiscard\("asking"\);/);
  const dialog = studio.slice(studio.indexOf("<ConfirmDialog"), studio.indexOf("</StepScript>"));
  assert.match(dialog, /open=\{discard !== "closed"\}/);
  assert.match(dialog, /busy=\{discard === "working"\}/);
  assert.match(dialog, /onConfirm=\{\(\) => void discardRound\(\)\}/);
  assert.equal(studio.match(/discardRound\(\)/g)!.length, 2, "只有确认框能放弃这一轮（加上函数本身）");
  /// 服务端真停下了才清掉页面上的这一轮；没停成就说一声，脚本和画面都还在
  const discard = studio.slice(studio.indexOf("async function discardRound()"), studio.indexOf("function leaveRound"));
  assert.match(discard, /await cancelRound\(run\.id\);\s+closeRound\(run\.id\);\s+round\.clear\(\);\s+form\.continueAsBlank\(\);/);
  assert.match(discard, /\} catch \(error\) \{\s+setNotice\(noticeFromError\(error, locale, copy\.discardFailed\)\);/);
});

test("字号只有一份五档：说明 13、正文 15、小标题 17、区块标题 21、页面标题 30", () => {
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  /// 写成 rem：在浏览器里把字调大的人，字真的会变大
  const sizes = [...tokens.matchAll(/--font-size-([a-z]+): ([\d.]+)rem;/gu)].map((match) => [match[1], Number(match[2]) * 16]);
  assert.deepEqual(sizes, [["meta", 13], ["body", 15], ["subhead", 17], ["title", 21], ["section", 30]]);
});
