/**
 * 成品库那面墙（2027-01-02 重排）：搜什么筛什么都在网址里、一行落在哪一栏、成片按月归、没做成的看过了也还在。
 * 纯函数直接算；几个零件看打开页面那一刻的 HTML。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type React from "react";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { FailedList, FailedNotice, type FailedRow } from "../src/components/library/failed-list";
import { FinishedWall, type WallTile } from "../src/components/library/finished-wall";
import { MakingList, ScriptList } from "../src/components/library/in-progress";
import { LOCALES, type Locale } from "../src/i18n/config";
import { plural } from "../src/i18n/format";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { getLibraryCopy } from "../src/i18n/library-copy";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import {
  WALL_PAGE,
  dayStamp,
  groupByMonth,
  isFiltered,
  libraryHref,
  makingState,
  matchesLibraryFilters,
  monthKey,
  productChoices,
  readLibraryFilters,
  wallPlaces,
  type SearchableRow,
} from "../src/lib/library/library-view";
import { readSeenFailures, saveSeenFailures } from "../src/lib/library/seen-failures";

/// 「再试」「全部看过了」要用到路由：给一个什么都不做的
const router = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<React.ContextType<typeof AppRouterContext>>;

const render = (locale: Locale, children: ReactNode) =>
  renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, createElement(I18nProvider, { initialLocale: locale } as ComponentProps<typeof I18nProvider>, children)),
  ).replaceAll("&#x27;", "'");

const NONE = readLibraryFilters({});

test("搜的词、商品、语言、只看满意的、摆出来几条都写在网址里；读回来是同一份", () => {
  assert.deepEqual(NONE, { q: "", product: null, language: null, liked: false, shown: WALL_PAGE });
  assert.equal(isFiltered(NONE), false);
  assert.equal(libraryHref(NONE), "/app/library");
  const filters = readLibraryFilters({ q: "  bougie lavande ", product: "prod_1", lang: "fr-CA", liked: "1", shown: "72" });
  assert.deepEqual(filters, { q: "bougie lavande", product: "prod_1", language: "fr-CA", liked: true, shown: 72 });
  assert.equal(isFiltered(filters), true);
  const href = libraryHref(filters, { shown: 96 });
  assert.equal(href, "/app/library?q=bougie+lavande&product=prod_1&lang=fr-CA&liked=1&shown=96");
  assert.deepEqual(readLibraryFilters(Object.fromEntries(new URL(href, "http://x").searchParams)), { ...filters, shown: 96 });
  /// 换了筛选条件，「摆出来几条」从头算：不然换个商品还带着上一面墙的长度
  assert.equal(libraryHref(filters, { language: null }), "/app/library?q=bougie+lavande&product=prod_1&liked=1");
  /// 乱写的值当没写；旧记录里的 en-US 认成加拿大英语
  assert.deepEqual(readLibraryFilters({ lang: "xx", shown: "-5", liked: "yes", q: ["a", "b"] }), NONE);
  assert.equal(readLibraryFilters({ lang: "en-US" }).language, "en-CA");
});

const row = (over: Partial<SearchableRow> = {}): SearchableRow => ({
  id: "order-1",
  title: "Our handmade soy candle, lavender and cedar. Poured in Vancouver.",
  source: "order",
  product: null,
  lines: ["Long day?", "Light this. Breathe in."],
  language: "en-CA",
  durationSec: 15,
  liked: false,
  ...over,
});

test("搜得到：商品名、描述、片里说的每一句、语言（三种界面语言里的叫法）、片长", () => {
  const candle = row({ product: { id: "prod_candle", name: "Soy candle 250 g" } });
  const french = row({ id: "order-2", language: "fr-CA", lines: ["Longue journée?"], durationSec: 30 });
  const found = (q: string, target = candle) => matchesLibraryFilters(target, { ...NONE, q });
  for (const q of ["soy 250", "vancouver", "breathe", "english", "anglais", "英语", "15s", "15 s", "15 秒", "order-1"]) assert.ok(found(q), q);
  for (const q of ["french", "30s", "mug"]) assert.ok(!found(q), q);
  for (const q of ["french", "français", "francais", "法语", "30s", "30 secondes", "journee"]) assert.ok(found(q, french), q);
  /// 「找某件商品的法语版」：几个词一起搜
  assert.ok(found("candle french", french) && !found("candle french", candle));
});

test("筛选：存好的商品认编号（商品页的链接带的就是它），没存过的认名字；语言、满意的各筛各的", () => {
  const saved = row({ product: { id: "prod_candle", name: "Soy candle" } });
  const unsaved = row({ id: "order-3", title: "Stoneware mug, 350 ml" });
  assert.ok(matchesLibraryFilters(saved, { ...NONE, product: "prod_candle" }));
  assert.ok(!matchesLibraryFilters(unsaved, { ...NONE, product: "prod_candle" }));
  assert.ok(matchesLibraryFilters(unsaved, { ...NONE, product: "Stoneware mug, 350 ml" }));
  /// 开头几个词一样的两件商品不并成一件：名字写到第一句，筛选条里是两项
  const [lavender, vanilla] = ["lavender and cedar", "vanilla and oak"].map((scent, index) =>
    row({ id: `candle-${index}`, title: `Our handmade soy candle, ${scent}, is poured in small batches. Burns 40 hours.` }),
  );
  assert.deepEqual(productChoices([lavender, vanilla]).map((choice) => choice.count), [1, 1]);
  assert.ok(!matchesLibraryFilters(vanilla, { ...NONE, product: productChoices([lavender])[0].key }));
  assert.ok(!matchesLibraryFilters(saved, { ...NONE, language: "fr-CA" }));
  assert.ok(!matchesLibraryFilters(saved, { ...NONE, liked: true }));
  assert.ok(matchesLibraryFilters({ ...saved, liked: true }, { ...NONE, liked: true, language: "en-CA" }));
  assert.deepEqual(productChoices([unsaved, saved, { ...saved, id: "order-9" }]), [
    { key: "Stoneware mug, 350 ml", name: "Stoneware mug, 350 ml", count: 1 },
    { key: "prod_candle", name: "Soy candle", count: 2 },
  ]);
});

test("按月归在一起，顺序不动；月初月末那几条按看的人的时区算", () => {
  const items = ["2027-01-02T10:00:00Z", "2027-01-01T03:00:00Z", "2026-12-30T10:00:00Z", "2026-12-01T10:00:00Z"].map((madeAt) => ({ madeAt }));
  assert.deepEqual(groupByMonth(items, "utc").map((group) => [group.month, group.items.length]), [["2027-01", 2], ["2026-12", 2]]);
  assert.equal(monthKey("2027-01-01T03:00:00Z", "utc"), "2027-01");
  const local = new Date("2027-01-01T03:00:00Z");
  assert.equal(monthKey("2027-01-01T03:00:00Z", "local"), `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}`);
});

test("一行落在哪一栏：在做的不算成片；正在换字幕、重拍的成片两栏都在；没做成又没片的去最后一栏", () => {
  const place = (over: Partial<Parameters<typeof wallPlaces>[0]>) => {
    const placed = { status: "ready", source: "order" as const, videoUrl: "https://v/x.mp4", redoInFlight: false, restitchInFlight: false, ...over };
    return [...Object.entries(wallPlaces(placed)).filter(([, yes]) => yes).map(([name]) => name), wallPlaces(placed).making ? makingState(placed) : "-"].join(" ");
  };
  assert.equal(place({}), "finished -");
  assert.equal(place({ status: "generating", videoUrl: null }), "making filming");
  assert.equal(place({ status: "assembling", videoUrl: null }), "making finishing");
  /// 排队、暂停：在「正在做」里，但不算在动（不挂光、不写进度）
  assert.equal(place({ status: "planning", videoUrl: null }), "making queued");
  assert.equal(place({ status: "paused", videoUrl: null }), "making queued");
  /// 旧的那一版照样能用，新的那一版正在做
  assert.equal(place({ status: "assembling", restitchInFlight: true }), "making finished changing");
  assert.equal(place({ redoInFlight: true }), "making finished again");
  /// 没做成但留着能放的片：商家不丢东西
  assert.equal(place({ status: "failed" }), "finished -");
  assert.equal(place({ status: "failed", videoUrl: null }), "failed -");
  /// 自己取消的：单独一类，不算没做成
  assert.equal(place({ status: "cancelled", videoUrl: null }), "cancelled -");
  assert.equal(place({ status: "cancelled", videoUrl: null, source: "batch" }), "-");
  assert.equal(place({ source: "post", status: "ready", videoUrl: null }), "finished -");
  assert.equal(place({ source: "post", status: "planning", videoUrl: null }), "-");
});

test("下载的文件名里是商家自己那边的日期，不是服务端的（UTC）", () => {
  /// 多伦多晚上九点做的片：UTC 已经是第二天
  const evening = "2027-01-02T02:05:00Z";
  assert.equal(dayStamp(evening, "utc"), "2027-01-02");
  const local = new Date(evening);
  assert.equal(dayStamp(evening, "local"), `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`);
  /// 成品库那一格和那条片自己的页面：同一个名字（libraryGroupName）、同一种接法
  const wall = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  const film = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(wall, /filmFileName\(\{ title: libraryGroupName\(row\), brandName: row\.signoff\?\.brandName, durationSec: row\.durationSec \?\? 0, language: row\.language \}\)/);
  assert.match(film, /const name = libraryGroupName\(item\);/);
  assert.match(film, /filmFileName\(\{ title: name, brandName: item\.signoff\?\.brandName, durationSec: item\.durationSec, language: item\.speech\.language \}\)/);
  assert.match(readFileSync("src/components/library/finished-wall.tsx", "utf8"), /const fileName = `\$\{tile\.fileStem\}-\$\{dayStamp\(tile\.madeAt, zone\)\}`;/);
  assert.match(readFileSync("src/components/library/use-file-name.ts", "utf8"), /return `\$\{stem\}-\$\{dayStamp\(madeAt, zone\)\}`;/);
});

test("「看过了」记在这台设备上、按账号分开；存不上就当没看过，不丢东西", () => {
  const box = new Map<string, string>();
  const storage = () => ({ getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value) });
  assert.equal(readSeenFailures(storage, "user-a"), "");
  saveSeenFailures(storage, "user-a", ["f1", "f2", "f1"]);
  assert.equal(readSeenFailures(storage, "user-a"), "f1,f2");
  assert.equal(readSeenFailures(storage, "user-b"), "", "换个账号登录不串");
  saveSeenFailures(storage, "user-a", Array.from({ length: 260 }, (_, index) => `f${index}`));
  assert.equal(readSeenFailures(storage, "user-a").split(",").length, 200);
  assert.ok(readSeenFailures(storage, "user-a").endsWith("f259"), "留下的是最近的");
  const broken = () => {
    throw new Error("storage is off");
  };
  assert.doesNotThrow(() => saveSeenFailures(broken, "user-a", ["f1"]));
  assert.equal(readSeenFailures(broken, "user-a"), "");
});

test("正在做：开场画面、到哪一步、做了多久；排着队的不挂光、不写进度；刚提交的那一条描一圈", () => {
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).making;
    const html = render(
      locale,
      createElement(MakingList, {
        locale,
        highlight: "film-b",
        items: [
          { id: "film-a", name: "Stoneware mug", pictureUrl: "https://blob.example/frame.jpg", state: "filming", progress: 43, elapsedMinutes: 5 },
          { id: "film-b", name: "Soy candle", pictureUrl: null, state: "queued", progress: 0, elapsedMinutes: null },
          { id: "film-c", name: "Linen apron", pictureUrl: null, state: "changing", progress: 0, elapsedMinutes: null },
        ],
      }),
    );
    const [first, second, third] = html.split(/<li(?=[ >])/).slice(1);
    assert.ok(first.includes('href="/app/library/film-a"') && first.includes(`${copy.open} · Stoneware mug`), "整张点进去，按钮的名字带着是哪一条");
    assert.ok(first.includes(copy.filming) && first.includes(copy.usual) && first.includes("x-beam") && first.includes('role="progressbar"'));
    assert.match(first, /<img [^>]*frame\.jpg/);
    assert.ok(second.includes(copy.queued) && second.includes('data-highlighted="true"'));
    assert.doesNotMatch(second, /x-beam|progressbar|<img /);
    assert.ok(third.includes(copy.changing) && third.includes(copy.usualFinishing) && !third.includes('role="progressbar"'));
    assert.doesNotMatch(html, /\{n\}/);
  }
});

test("没开拍的脚本：一张纸上一份一行，点哪一份回哪一份，写着还留几天，旁边能移除；多出两份以上才收起来", () => {
  const now = new Date("2027-01-02T12:00:00Z");
  const script = (id: string, days: number, status: "GENERATING" | "AWAITING_APPROVAL" | "APPROVED" | "FAILED" = "AWAITING_APPROVAL") => ({
    id,
    name: `Candle ${id}`,
    pictureUrl: id === "run/odd id" ? null : `https://blob.example/${id}.jpg`,
    status,
    readyFrames: 1,
    totalFrames: 2,
    /// 同一件商品备了英语和法语两份；正在画的那一份脚本还没存下来，语言说不出
    language: status === "GENERATING" ? null : id === "run-old" ? ("fr-CA" as const) : ("en-CA" as const),
    durationSec: id === "run-old" ? 30 : 15,
    keptUntil: new Date(now.getTime() + days * 86_400_000 + 3_600_000),
  });
  const items = [script("run-pick", 13), script("run-draw", 1, "GENERATING"), script("run/odd id", 0, "APPROVED"), script("run-fail", 5, "FAILED"), script("run-old", 2)];
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).scripts;
    const states = getPlatformCopy(locale).library.pendingStoryboard;
    const html = render(locale, createElement(ScriptList, { items, locale, now }));
    assert.deepEqual(
      [...html.matchAll(/href="(\/app\/create[^"]+)"/g)].map((match) => match[1]),
      ["run-pick", "run-draw", "run%2Fodd%20id", "run-fail", "run-old"].map((id) => `/app/create?resume=${id}`),
    );
    assert.equal(html.match(/<img /g)?.length, 4, "没有画面的那一份留一块底，不报错");
    assert.equal(html.match(/x-panel/g)?.length, 1, "一张纸，不是一份一张卡片");
    /// 不要这一份了：每一行一颗带着名字的小按钮，在链接外面（链接里套按钮读屏和键盘都会乱）
    assert.equal(html.match(new RegExp(`<button[^>]*aria-label="${copy.remove.action} · Candle `, "g"))?.length, 5);
    assert.doesNotMatch(html, /<a [^>]*>(?:(?!<\/a>)[\s\S])*<button/);
    for (const text of [states.AWAITING_APPROVAL, states.APPROVED, states.FAILED, states.GENERATING.replace("{ready}", "1").replace("{total}", "2")]) assert.ok(html.includes(text), text);
    for (const text of [plural(locale, 13, copy.keptDays), plural(locale, 1, copy.keptDays), copy.keptToday]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /\{ready\}|\{total\}|\{n\}/);
    /// 每一行写着语言、多长、还留几天，这一行不截（手机上以前只看得到「开场画面画…」）
    const { languages } = getLibraryCopy(locale);
    const seconds = (n: number) => getPlatformCopy(locale).library.seconds.replace("{n}", String(n));
    assert.deepEqual(
      [...html.matchAll(/<span class="([^"]*)" data-testid="script-facts">([^<]*)<\/span>/g)].map((match) => match[2]),
      [
        `${languages["en-CA"].name} · ${seconds(15)} · ${plural(locale, 13, copy.keptDays)}`,
        `${seconds(15)} · ${plural(locale, 1, copy.keptDays)}`,
        `${languages["en-CA"].name} · ${seconds(15)} · ${copy.keptToday}`,
        `${languages["en-CA"].name} · ${seconds(15)} · ${plural(locale, 5, copy.keptDays)}`,
        `${languages["fr-CA"].name} · ${seconds(30)} · ${plural(locale, 2, copy.keptDays)}`,
      ],
    );
    assert.doesNotMatch(/<span class="([^"]*)" data-testid="script-facts">/.exec(html)![1], /truncate|nowrap/);
    const [shown, folded] = html.split("<details");
    assert.equal(shown.match(/\/app\/create\?resume=/g)?.length, 3);
    assert.equal(folded?.match(/\/app\/create\?resume=/g)?.length, 2);
    assert.ok(folded.includes(plural(locale, 2, states.more)));
    /// 只多出一份就不折：为一行另开一个折叠，比直接摆出来还占地方
    const four = render(locale, createElement(ScriptList, { items: items.slice(0, 4), locale, now }));
    assert.ok(!four.includes("<details") && four.match(/\/app\/create\?resume=/g)?.length === 4);
  }
});

const tile = (over: Partial<WallTile> = {}): WallTile => ({
  id: "order-1",
  href: "/app/library/order-1",
  opensFile: false,
  name: "Stoneware mug",
  line: null,
  madeAt: "2027-01-01T15:00:00Z",
  aspectRatio: "9:16",
  videoUrl: "https://blob.example/a.mp4",
  pictureUrl: "https://blob.example/a.jpg",
  length: "15 s",
  language: "FR",
  liked: false,
  sample: false,
  changing: false,
  fileStem: "stoneware-mug-fr-15s",
  download: "https://blob.example/a.mp4?download=1",
  branded: null,
  postText: "Long day?",
  ...over,
});

test("做好了：一张网格按月分；每一格是片子、名字、哪天 · 多长 · 什么语言；片子不预先下载、不自己出声", () => {
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).finished;
    const html = render(
      locale,
      createElement(FinishedWall, {
        locale,
        copy,
        tiles: [
          tile({ liked: true }),
          tile({ id: "order-2", href: "/app/library/order-2", name: "Soy candle", line: { text: "«\u00a0Longue journée?\u00a0»", language: "fr-CA" }, madeAt: "2026-12-30T15:00:00Z", changing: true }),
          tile({ id: "batch-job-7", href: "https://blob.example/old.mp4", opensFile: true, name: "Blinds", madeAt: "2026-12-02T15:00:00Z", language: null, download: null, postText: null }),
        ],
      }),
    );
    assert.equal(html.match(/<h3/g)?.length, 2, "两个月，两行月份");
    assert.match(html, /<h3[^>]*>[^<]*2027/);
    const [first, second, third] = html.split(/<li(?=[ >])/).slice(1);
    assert.ok(first.includes('href="/app/library/order-1"') && first.includes(`aria-label="${copy.open} · Stoneware mug"`));
    assert.ok(first.includes("15 s") && first.includes("FR") && first.includes(`aria-label="${copy.likedMark}"`));
    assert.ok(first.includes(`aria-label="${copy.menu} · Stoneware mug"`), "下载和复制文案在名字旁边的菜单里，菜单的名字带着是哪一条");
    assert.match(first, /<img alt=""[^>]* src="[^"]+"/, "平时是一张封面");
    assert.doesNotMatch(html, /<video/, "片子等鼠标移上来才去取：打开成品库不下载任何一条");
    assert.ok(second.includes(copy.newVersion) && !second.includes(`aria-label="${copy.likedMark}"`));
    /// 同一件商品的几条片靠开头那句话分开：名字一行，那句话一行（标着它自己的语言）；没有口播的，名字占两行
    assert.match(second, /<p class="truncate text-body font-medium"[^>]*>Soy candle<\/p><p lang="fr-CA" class="truncate[^"]*"[^>]*>«\u00a0Longue journée\?\u00a0»<\/p>/);
    assert.match(first, /<p class="line-clamp-2 [^"]*"[^>]*>Stoneware mug<\/p>/);
    /// 以前的批量成片没有自己的页面：点开就是文件，开新标签页；没有可下载、可复制的就不摆菜单
    assert.match(third, /<a target="_blank"[^>]*href="https:\/\/blob\.example\/old\.mp4"/);
    assert.ok(!third.includes(`${copy.menu} · Blinds`));
    assert.doesNotMatch(html, /border-dashed/, "没有虚线的空格子");
  }
});

const failedRow = (over: Partial<FailedRow> = {}): FailedRow => ({
  id: "f1",
  briefId: "brief-1",
  name: "Stoneware mug",
  href: "/app/library/f1",
  happened: "The video model took too long, so we stopped this attempt.",
  credit: null,
  at: "2027-01-01T10:00:00Z",
  isNew: true,
  contactHref: null,
  changeHref: null,
  ...over,
});

test("没做成：最后一栏、合着；一条一行、一颗带着名字的按钮；不算条数只说一次；看过的另成一组，一条都不消失", () => {
  const rows = [
    failedRow(),
    failedRow({ id: "f2", name: "Kids' pyjamas", changeHref: "/app/create?retry=f2" }),
    failedRow({ id: "f3", name: "Soy candle", isNew: false }),
  ];
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).failed;
    const props = { rows, cancelled: [], account: "user-a", contactEmail: "help@example.com", retryCost: "RETRY COUNTS IF IT WORKS", contactLabel: "CONTACT", restartLabel: "START AGAIN", locale, copy };
    const html = render(locale, createElement(FailedList, { ...props, canMarkAll: true }));
    assert.match(html, /^<details id="didnt-work"(?![^>]* open)/, "合着");
    assert.match(html, new RegExp(`<summary[^>]*><h2[^>]*>${copy.title}</h2><span[^>]*>3</span>`));
    assert.equal(html.split(copy.noneCounted).length - 1, 1, "不算条数只说一次");
    /// 再试一次算不算条数：写在它说的那颗按钮底下，栏头只留「都不算条数」那一句
    assert.equal(html.split("RETRY COUNTS IF IT WORKS").length - 1, 2);
    assert.match(html, /data-testid="film-retry"[\s\S]{0,1500}?<p class="[^"]*text-meta[^"]*">RETRY COUNTS IF IT WORKS<\/p>/);
    assert.ok(html.indexOf(copy.noneCounted) < html.indexOf("RETRY COUNTS IF IT WORKS"));
    /// 平板上字那一栏不能被按钮挤没：字至少 20rem，按钮放不下就折到下一行（改之前 640–1024px 一个词一行）
    assert.equal(html.match(/<li [^>]*class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4"><div class="min-w-\[min\(100%,20rem\)\] flex-1">/g)?.length, 3);
    assert.doesNotMatch(html, /<div class="flex[^"]*shrink-0[^"]*flex-wrap items-start gap-2">/, "按钮那一组不写 shrink-0：手机上要能折行");
    assert.ok(!html.includes("CONTACT"), "不用找我们的那几条不摆联系入口");
    assert.ok(html.includes(`· Stoneware mug"`) && html.includes(`aria-label="${copy.change} · Kids' pyjamas"`), "每颗按钮的名字带着是哪一条");
    assert.equal(html.match(/data-testid="film-retry"/g)?.length, 2, "能照原脚本再试的给再试");
    assert.ok(html.includes('href="/app/create?retry=f2"'), "要先改东西的，去改");
    const seen = html.slice(html.indexOf("group/seen"));
    assert.ok(seen.includes(copy.seen) && seen.includes("Soy candle") && !seen.includes(copy.markSeen), "看过的另成一组，还在");
    assert.equal(html.match(new RegExp(`aria-label="${copy.markSeen} · `, "g"))?.length, 2);
    assert.ok(html.includes('data-testid="failures-ack"'));
    /// 搜索、筛选着的时候不给「全部看过了」：它动的是所有的
    assert.ok(!render(locale, createElement(FailedList, { ...props, canMarkAll: false })).includes('data-testid="failures-ack"'));
    /// 还有没退回来的：那一条自己说，栏头不说「都不算」
    /// 写了「请联系我们」的那一行，旁边就有联系的入口；只能去改的那一条不说「再试算不算」
    const pending = render(
      locale,
      createElement(FailedList, { ...props, canMarkAll: true, rows: [failedRow({ credit: "Still counted. Contact us.", contactHref: "mailto:help@example.com", changeHref: "/app/create?retry=f1" })] }),
    );
    assert.ok(pending.includes("Still counted. Contact us.") && !pending.includes(copy.noneCounted) && !pending.includes("RETRY COUNTS"));
    assert.match(pending, /<a href="mailto:help@example\.com"[^>]*>CONTACT<\/a>/);

    /// 自己取消的：排在这一栏最后的普通几行（名字、哪天、「已取消」、重新开始），不算进「有几条没做成」
    const cancelled = [{ id: "c1", name: "Linen apron", href: "/app/library/c1", at: "2027-01-01T09:00:00Z", restartHref: "/app/create?retry=c1" }];
    const both = render(locale, createElement(FailedList, { ...props, canMarkAll: true, cancelled }));
    assert.match(both, new RegExp(`<summary[^>]*><h2[^>]*>${copy.title}</h2><span[^>]*>3</span>`), "数的还是没做成的那三条");
    const last = both.slice(both.indexOf('data-testid="library-cancelled-rows"'));
    assert.ok(last.includes("Linen apron") && last.includes(copy.cancelled) && last.includes('href="/app/create?retry=c1"') && last.includes('aria-label="START AGAIN · Linen apron"'));
    assert.ok(both.indexOf("library-cancelled-rows") > both.indexOf("group/seen"), "在最后");
    assert.doesNotMatch(last, /<details/, "不另开一个折叠");
    /// 只有取消的、没有没做成的：这一栏照样在，名字换成合适的
    const only = render(locale, createElement(FailedList, { ...props, rows: [], canMarkAll: true, cancelled }));
    assert.match(only, new RegExp(`<summary[^>]*><h2[^>]*>${copy.titleCancelled}</h2><span[^>]*>1</span>`));
    assert.ok(!only.includes(copy.noneCounted) && !only.includes('data-testid="failures-ack"'));

    const notice = render(locale, createElement(FailedNotice, { rows, account: "user-a", locale, copy }));
    assert.ok(notice.includes(plural(locale, 2, copy.notice)) && notice.includes('href="#didnt-work"'), "只数新的");
    assert.equal(render(locale, createElement(FailedNotice, { rows: rows.slice(2), account: "user-a", locale, copy })), "", "没有新的就没有这一行");
  }
});

test("接线：「全部看过了」先问一句、记在账号上；单条的记在设备上；页面跟着脉搏重读，不丢位置", () => {
  const list = readFileSync("src/components/library/failed-list.tsx", "utf8");
  assert.match(list, /<ConfirmDialog[\s\S]*?title=\{plural\(locale, fresh\.length, copy\.markAllTitle\)\}/);
  assert.match(list, /fetch\("\/api\/exchange\/failures-ack", \{ method: "POST" \}\)/);
  assert.match(list, /requestPulseRefresh\(\);\s*refreshPage\(\);/);
  assert.match(list, /saveSeenFailures\(\(\) => window\.localStorage, account, \[\.\.\.seen, id\]\)/);
  /// 再试开始之后这一行会挪走：光标放到这一栏的栏头，不掉回页面最上面
  assert.match(list, /onStarted=\{\(\) => summary\.current\?\.focus\(\)\}/);

  const page = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /isNew: row\.endedAt >= wall\.failuresSince/);
  assert.match(page, /<PageFollower watching=\{inFlight\}/);
  assert.match(page, /replace scroll=\{false\}/, "再看一些：换网址，不跳回页面开头");
  assert.doesNotMatch(page, /readings=|QuoteStat|groupLibraryRows|border-dashed/, "没有数字格、没有按商品分栏、没有虚线格子");
  const service = readFileSync("src/lib/services/unified-library-service.ts", "utf8");
  assert.match(service, /failuresSince: needsAttentionSince\(new Date\(\), workspace\?\.failuresAckedAt\)/, "和壳层的提醒同一个起点");

  /// 怎么跟上别处的变化在 page-follower.tsx（断网那部分归壳层，它自己的测试守着）

  /// 「再看几条」按完就没了：焦点放到新露出来的第一条上
  assert.match(list, /if \(all\) list\.current\?\.querySelector<HTMLElement>\(`li:nth-child\(\$\{SHOWN \+ 1\}\) a`\)\?\.focus\(\);/);
  /// 取消了的也在墙的数据里（以前根本不读出来，离开那一页就再也找不到「用同样的照片重新开始」）
  assert.match(service, /rows: \[\.\.\.own\.rows, \.\.\.samples\]\.map\(/);
  assert.match(page, /\.filter\(\(row\) => wallPlaces\(row\)\.cancelled\)/);
  /// 移除一份脚本：先问，再用创作页同一个取消，然后重读这一页；没成就在那一行说
  const remove = readFileSync("src/components/library/remove-script-button.tsx", "utf8");
  assert.match(remove, /await cancelRound\(id\);\s*removed\.current = true;\s*refreshPage\(\);/);
  /// 这一行连同那颗 × 一起没了：焦点交给这一栏的标题，最后一份（整栏都没了）交给页面标题；没移除成，回到 × 上
  assert.match(remove, /if \(!removed\.current\) return null;\s*return last \? document\.querySelector<HTMLElement>\("\[data-page-header\] h1"\) : document\.getElementById\(SCRIPTS_HEADING_ID\);/);
  assert.match(readFileSync("src/components/exchange/page-header.tsx", "utf8"), /<h1 tabIndex=\{-1\}/, "页面标题接得住焦点");
  assert.match(remove, /returnFocus=\{landing\}/);
  assert.match(page, /<h2 id=\{SCRIPTS_HEADING_ID\} tabIndex=\{-1\}/);
  const rows = readFileSync("src/components/library/in-progress.tsx", "utf8");
  assert.match(rows, /<ScriptRows items=\{shown\} only=\{items\.length === 1\}/);
  assert.match(rows, /<RemoveScriptButton id=\{item\.id\} name=\{item\.name\} last=\{only\}/);
  assert.match(remove, /<ConfirmDialog[\s\S]*?title=\{copy\.title\}[\s\S]*?confirmLabel=\{copy\.confirm\}/);
  assert.match(remove, /\{problem \? <p role="alert"/);
  /// 空的成品库：墙上一句话和一颗主按钮，不垫一张空纸
  const empty = /data-route-state="empty">[\s\S]*?<\/div>/.exec(page)?.[0] ?? "";
  assert.ok(empty.includes("platform.empty") && /<Button render=\{<Link href="\/app\/create" \/>\}>/.test(empty) && !empty.includes("x-panel") && !page.includes("<EmptyState"));
  /// 两栏并排：两栏都有、正在做的不超过两条
  assert.match(page, /const sideBySide = making\.length > 0 && making\.length <= 2 && waiting\.length > 0;/);
  assert.match(page, /sideBySide && "pair:grid-cols-2"/);

  const toolbar = readFileSync("src/components/library/library-toolbar.tsx", "utf8");
  /// 选中的筛选：全站同一个样子（描边按钮 + aria-pressed + 勾），不自己配颜色
  assert.match(toolbar, /const PILL = buttonVariants\(\{ variant: "outline" \}\);/);
  assert.match(toolbar, /aria-pressed=\{active\} role="button" className=\{PILL\}>\s*\{active \? <Check aria-hidden \/> : null\}/);
  assert.doesNotMatch(toolbar, /bg-foreground|text-background/);
  assert.match(toolbar, /event\.key !== "\/" \|\| [^;]*typingSomewhere\(event\.target\)/, "「/」到搜索框，正在打字时不抢");
  assert.match(toolbar, /defaultValue=\{filters\.q\}/, "搜索框里写着正在搜的词");
});
