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
  assert.equal(place({ status: "cancelled", videoUrl: null }), "-");
  assert.equal(place({ source: "post", status: "ready", videoUrl: null }), "finished -");
  assert.equal(place({ source: "post", status: "planning", videoUrl: null }), "-");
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

test("没开拍的脚本：点哪一份回哪一份，写着还留几天；多于三份的收起来", () => {
  const now = new Date("2027-01-02T12:00:00Z");
  const script = (id: string, days: number, status: "GENERATING" | "AWAITING_APPROVAL" | "APPROVED" | "FAILED" = "AWAITING_APPROVAL") => ({
    id,
    name: `Candle ${id}`,
    pictureUrl: id === "run/odd id" ? null : `https://blob.example/${id}.jpg`,
    status,
    readyFrames: 1,
    totalFrames: 2,
    keptUntil: new Date(now.getTime() + days * 86_400_000 + 3_600_000),
  });
  const items = [script("run-pick", 13), script("run-draw", 1, "GENERATING"), script("run/odd id", 0, "APPROVED"), script("run-fail", 5, "FAILED")];
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale).scripts;
    const states = getPlatformCopy(locale).library.pendingStoryboard;
    const html = render(locale, createElement(ScriptList, { items, locale, now }));
    assert.deepEqual(
      [...html.matchAll(/href="(\/app\/create[^"]+)"/g)].map((match) => match[1]),
      ["run-pick", "run-draw", "run%2Fodd%20id", "run-fail"].map((id) => `/app/create?resume=${id}`),
    );
    assert.equal(html.match(/<img /g)?.length, 3, "没有画面的那一份留一块底，不报错");
    for (const text of [states.AWAITING_APPROVAL, states.APPROVED, states.FAILED, states.GENERATING.replace("{ready}", "1").replace("{total}", "2")]) assert.ok(html.includes(text), text);
    for (const text of [plural(locale, 13, copy.keptDays), plural(locale, 1, copy.keptDays), copy.keptToday]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /\{ready\}|\{total\}|\{n\}/);
    const [shown, folded] = html.split("<details");
    assert.equal(shown.match(/\/app\/create\?resume=/g)?.length, 3);
    assert.equal(folded?.match(/\/app\/create\?resume=/g)?.length, 1);
    assert.ok(folded.includes(plural(locale, 1, states.more)));
    assert.doesNotMatch(render(locale, createElement(ScriptList, { items: items.slice(0, 3), locale, now })), /<details/);
  }
});

const tile = (over: Partial<WallTile> = {}): WallTile => ({
  id: "order-1",
  href: "/app/library/order-1",
  opensFile: false,
  name: "Stoneware mug",
  madeAt: "2027-01-01T15:00:00Z",
  aspectRatio: "9:16",
  videoUrl: "https://blob.example/a.mp4",
  pictureUrl: "https://blob.example/a.jpg",
  length: "15 s",
  language: "FR",
  liked: false,
  sample: false,
  changing: false,
  download: { href: "https://blob.example/a.mp4?download=1", filename: "stoneware-mug-fr-15s-2027-01-01.mp4" },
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
          tile({ id: "order-2", href: "/app/library/order-2", name: "Soy candle", madeAt: "2026-12-30T15:00:00Z", changing: true }),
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
    const props = { rows, account: "user-a", contactEmail: "help@example.com", retryCost: "RETRY COUNTS IF IT WORKS", contactLabel: "CONTACT", locale, copy };
    const html = render(locale, createElement(FailedList, { ...props, canMarkAll: true }));
    assert.match(html, /^<details id="didnt-work"(?![^>]* open)/, "合着");
    assert.match(html, new RegExp(`<summary[^>]*><h2[^>]*>${copy.title}</h2><span[^>]*>3</span>`));
    assert.equal(html.split(copy.noneCounted).length - 1, 1, "不算条数只说一次");
    assert.equal(html.split("RETRY COUNTS IF IT WORKS").length - 1, 1, "再试一次算不算条数也只说一次，不在每一行底下重复");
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

  const follower = readFileSync("src/components/library/page-follower.tsx", "utf8");
  assert.match(follower, /window\.addEventListener\(PULSE_CHANGED_EVENT, read\)/);
  assert.match(follower, /document\.visibilityState === "visible" && \(watching \|\| Date\.now\(\) - readAt\.current > STALE_MS\)/);
  assert.match(follower, /refreshPage\(\)/);
  assert.doesNotMatch(follower, /router\.refresh\(\)|scrollTo|location\.reload/);

  const toolbar = readFileSync("src/components/library/library-toolbar.tsx", "utf8");
  assert.match(toolbar, /event\.key !== "\/" \|\| [^;]*typingSomewhere\(event\.target\)/, "「/」到搜索框，正在打字时不抢");
  assert.match(toolbar, /defaultValue=\{filters\.q\}/, "搜索框里写着正在搜的词");
});
