import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatLocalTime } from "../src/components/exchange/local-time";
import { LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";

/**
 * 1025 · B1.7 时间一律按访问者时区；B1.8 壳层几何、账户菜单、工作区芯片与套餐名。
 * 日期都用本地构造函数造，测试与运行环境的时区无关。
 */

const NOW = new Date(2026, 9, 24, 15, 30, 0);

test("datetime：今天只写时分，非今天带月日，非今年带年", () => {
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 8, 51).toISOString(), "zh-CN", "datetime", NOW), "08:51");
  const yesterday = formatLocalTime(new Date(2026, 9, 23, 5, 51).toISOString(), "zh-CN", "datetime", NOW);
  assert.match(yesterday, /10月23日/);
  assert.match(yesterday, /05:51$/);
  assert.match(formatLocalTime(new Date(2025, 0, 2, 5, 0).toISOString(), "zh-CN", "datetime", NOW), /2025/);
});

/// 2027-01：时间各按当地习惯写，英语不再用 24 小时制（原来是「Oct 23 05:51」）；钟点里的空格都不换行
test("三种语言各写各的时间：5:51 a.m. / 5 h 51 / 05:51", () => {
  const at = (hour: number, day = 23) => new Date(2026, 9, day, hour, 51).toISOString();
  const nbsp = "\u00a0";
  assert.equal(formatLocalTime(at(5), "en-US", "datetime", NOW), `Oct${nbsp}23, 5:51${nbsp}a.m.`);
  assert.equal(formatLocalTime(at(14, 24), "en-US", "datetime", NOW), `2:51${nbsp}p.m.`);
  assert.equal(formatLocalTime(at(5), "fr-CA", "datetime", NOW), `23${nbsp}oct., 5${nbsp}h${nbsp}51`);
  assert.equal(formatLocalTime(at(14, 24), "fr-CA", "datetime", NOW), `14${nbsp}h${nbsp}51`);
  assert.equal(formatLocalTime(at(5), "zh-CN", "datetime", NOW), "10月23日 05:51");
  assert.equal(formatLocalTime(at(1, 24), "fr-CA", "date", NOW), "Aujourd’hui");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 15, 29, 40).toISOString(), "fr-CA", "relative", NOW), "À l’instant");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 12, 30).toISOString(), "fr-CA", "relative", NOW), "il y a 3 heures");
});

test("date：今天写「今天」，非今天写月日；relative：刚刚 / N 分钟前 / 超过 7 天退回日期", () => {
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 1, 0).toISOString(), "zh-CN", "date", NOW), "今天");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 1, 0).toISOString(), "en-US", "date", NOW), "Today");
  assert.equal(formatLocalTime(new Date(2026, 9, 20, 1, 0).toISOString(), "zh-CN", "date", NOW), "10月20日");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 15, 29, 40).toISOString(), "zh-CN", "relative", NOW), "刚刚");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 15, 25).toISOString(), "zh-CN", "relative", NOW), "5\u00a0分钟前");
  /// 数字和汉字之间空一格；没有数字的「昨天」不动
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 12, 30).toISOString(), "zh-CN", "relative", NOW), "3\u00a0小时前");
  assert.equal(formatLocalTime(new Date(2026, 9, 23, 12, 30).toISOString(), "zh-CN", "relative", NOW), "昨天");
  assert.equal(formatLocalTime(new Date(2026, 9, 24, 12, 30).toISOString(), "en-US", "relative", NOW), "3 hours ago");
  assert.equal(formatLocalTime(new Date(2026, 9, 1, 12, 30).toISOString(), "zh-CN", "relative", NOW), "10月1日");
  assert.equal(formatLocalTime("garbage", "zh-CN", "date", NOW), "--");
});

test("服务端渲染的日期都走 LocalTime（服务端只传 ISO），生产带非今天带日期", () => {
  const files = [
    "src/app/(platform)/app/library/[id]/page.tsx",
    "src/components/library/failed-list.tsx",
    "src/components/library/making-process-timeline.tsx",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /toLocaleDateString|toLocaleString\(|new Intl\.DateTimeFormat/, `${file} 不得在服务端格式化时间`);
    assert.match(source, /<LocalTime[\s\S]*?iso=\{[^}]*(?:toISOString\(\)|item\.at)\}/, file);
  }
  /// 成品库那面墙：服务端只交 ISO 串；哪个月、几号由浏览器里的那一格按看的人的时区写（服务端先按 UTC 画一遍，见 finished-wall）
  const wall = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.doesNotMatch(wall, /toLocaleDateString|toLocaleString\(|new Intl\.DateTimeFormat/);
  assert.match(wall, /madeAt: row\.madeAt\.toISOString\(\),/);
  assert.match(readFileSync("src/components/library/finished-wall.tsx", "utf8"), /useSyncExternalStore\(noChanges, \(\) => "local" as const, \(\) => "utc" as const\)/);
  const localTime = readFileSync("src/components/exchange/local-time.tsx", "utf8");
  assert.match(localTime, /useSyncExternalStore\(\s*subscribe,[\s\S]*?\(\) => null,\s*\)/, "服务端快照为占位，避免水合不一致");
});

/// 以前用键盘的人每开一页都要先按九下 Tab，才走到正文
test("第一下 Tab 就是「跳到正文」，正文接得住焦点，三种语言都有", () => {
  const shell = readFileSync("src/components/platform/platform-shell.tsx", "utf8");
  const page = shell.slice(shell.indexOf("export function PlatformShell"));
  assert.ok(page.indexOf('href="#main-content"') > 0 && page.indexOf('href="#main-content"') < page.indexOf("<aside"), "排在侧栏前面");
  assert.match(page, /<main id="main-content" tabIndex=\{-1\}/);
  for (const locale of LOCALES) assert.ok(getPlatformCopy(locale).shell.skipToContent, locale);
});

