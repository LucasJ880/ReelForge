/**
 * 片子有了结果就说一声（2026-12-31，creation-ux 2 / reliability-ops 2 的网页那一半）：
 * 做好了和没做成都说；关掉页面期间的结果，下次打开时说；同一个结果不说第二遍。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LOCALES } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { announcementMessage, readSeenMarks, saveSeenMarks, unseenOutcomes, type SeenMarks } from "@/lib/exchange/ready-announcement";

const at = (minute: number) => `2026-12-31T12:${String(minute).padStart(2, "0")}:00.000Z`;
const ready = (minute: number, id = "film-a") => ({ id, title: "Lavender soy candle, poured in Halifax.", at: at(minute) });
const failed = (minute: number, id = "film-b") => ({ id, title: "Handmade ceramic mug. Holds 350 ml.", at: at(minute) });

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    storage: () => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) }),
  };
}

/** 打开页面那一刻做的事：读记号 → 说没说过的 → 前移记号。和 useReadyAnnouncement 里的顺序一样。 */
function visit(storage: Parameters<typeof readSeenMarks>[0], account: string, pulse: Parameters<typeof unseenOutcomes>[0], firstSeen: string, pathname = "/app/create") {
  const marks: SeenMarks = readSeenMarks(storage, account) ?? { ready: firstSeen, failed: firstSeen };
  const news = unseenOutcomes(pulse, marks, pathname);
  saveSeenMarks(storage, account, news.reduce((next, item) => ({ ...next, [item.outcome]: item.at }), marks));
  return news.filter((item) => !item.silent).map((item) => `${item.outcome}:${item.href}`);
}

test("关掉页面再回来：期间做好的、没做成的都说，同一个结果只说一次", () => {
  const { storage } = memoryStorage();
  assert.deepEqual(visit(storage, "u1", { latestReady: null, latestFailed: null }, at(0)), [], "提交之后、离开之前");
  const back = { latestReady: ready(20), latestFailed: failed(25) };
  assert.deepEqual(visit(storage, "u1", back, at(40)), ["ready:/app/library/film-a", "failed:/app/library/film-b"]);
  assert.deepEqual(visit(storage, "u1", back, at(41)), [], "刷新页面不再弹第二次");
  /// 同一条片重拍又出了新结果：是新的事，照样说
  assert.deepEqual(visit(storage, "u1", { ...back, latestReady: ready(50) }, at(51)), ["ready:/app/library/film-a"]);
});

test("做好的和没做成的各记各的：刚做好一条，不会把更早那条没做成的盖过去", () => {
  const news = unseenOutcomes({ latestReady: ready(30), latestFailed: failed(10) }, { ready: at(5), failed: at(5) }, "/app/create");
  assert.deepEqual(news.map((item) => item.outcome), ["ready", "failed"]);
  assert.equal(unseenOutcomes({ latestReady: ready(30), latestFailed: failed(10) }, { ready: at(5), failed: at(10) }, "/app/create").length, 1);
});

test("这台设备第一次打开：不翻旧账", () => {
  const { storage } = memoryStorage();
  assert.deepEqual(visit(storage, "u1", { latestReady: ready(1), latestFailed: failed(2) }, at(30)), []);
});

test("正看着这条片的页面：不弹提示，但记成说过了", () => {
  const { storage } = memoryStorage();
  visit(storage, "u1", { latestReady: null, latestFailed: null }, at(0));
  const pulse = { latestReady: ready(20), latestFailed: null };
  assert.deepEqual(visit(storage, "u1", pulse, at(20), "/app/library/film-a"), []);
  assert.deepEqual(visit(storage, "u1", pulse, at(21), "/app/create"), [], "离开这页之后也不再补一条");
});

test("换账号登录不串；存的东西读不懂、浏览器不让存，当没记过，不报错", () => {
  const { storage, data } = memoryStorage();
  saveSeenMarks(storage, "u1", { ready: at(1), failed: at(2) });
  assert.deepEqual(readSeenMarks(storage, "u1"), { ready: at(1), failed: at(2) });
  assert.equal(readSeenMarks(storage, "u2"), null);
  for (const key of data.keys()) data.set(key, "{oops");
  assert.equal(readSeenMarks(storage, "u1"), null);
  for (const value of ["null", "3", '{"ready":1,"failed":2}', '{"ready":"x"}']) {
    for (const key of data.keys()) data.set(key, value);
    assert.equal(readSeenMarks(storage, "u1"), null, value);
  }
  const blocked = () => {
    throw new DOMException("denied", "SecurityError");
  };
  assert.equal(readSeenMarks(blocked, "u1"), null);
  assert.doesNotThrow(() => saveSeenMarks(blocked, "u1", { ready: at(1), failed: at(1) }));
});

test("提示里的标题不从词中间断；做好了和没做成各有一句话、一个去处", () => {
  const [news] = unseenOutcomes({ latestReady: { ...ready(9), title: "Our handmade soy candle gift box for the holidays with three scents" }, latestFailed: null }, { ready: at(1), failed: at(1) }, "/app");
  assert.match(news!.title, /^Our handmade soy candle[ \p{L}]*…$/u);
  assert.match("Our handmade soy candle gift box for the holidays ", new RegExp(`^${news!.title.replace("…", "")}\\s`, "u"), "断在词的边界");
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).shell.readyAnnouncement;
    for (const outcome of ["ready", "failed"] as const) {
      assert.ok(copy[outcome].toast.includes("{title}"), `${locale} ${outcome}`);
      assert.ok(copy[outcome].action && copy[outcome].tabTitle);
    }
    assert.notEqual(copy.ready.toast, copy.failed.toast);
  }
});

test("做好的和没做成的同时有：并成一条提示，两句都看得见，按钮去成品库；只有一条就去那一条", () => {
  const seen = { ready: at(1), failed: at(1) };
  const both = unseenOutcomes({ latestReady: ready(20), latestFailed: failed(25) }, seen, "/app/create");
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).shell.readyAnnouncement;
    const message = announcementMessage(both, copy);
    assert.equal(message?.text, copy.ready.toast.replace("{title}", "Lavender soy candle"));
    assert.equal(message?.more, copy.failed.toast.replace("{title}", "Handmade ceramic mug"));
    assert.deepEqual([message?.action, message?.href], [copy.openLibrary, "/app/library"]);

    const one = announcementMessage(both.slice(1), copy);
    assert.deepEqual([one?.outcome, one?.more, one?.action, one?.href], ["failed", undefined, copy.failed.action, "/app/library/film-b"]);
    /// 正看着做好的那一条：只说另一条
    const silent = unseenOutcomes({ latestReady: ready(20), latestFailed: failed(25) }, seen, "/app/library/film-a");
    assert.equal(announcementMessage(silent, copy)?.href, "/app/library/film-b");
    assert.equal(announcementMessage([], copy), null);
  }
});

test("接线：脉搏两种结果都带、按账号区分；壳层听的是同一份", () => {
  const readings = readFileSync("src/lib/services/exchange-readings.ts", "utf8");
  for (const field of ["account", "latestReady", "latestFailed"]) assert.match(readings, new RegExp(`\\b${field}\\b`, "u"), field);
  const hook = readFileSync("src/components/exchange/use-ready-announcement.ts", "utf8");
  assert.match(hook, /document\.visibilityState !== "visible"/u, "后台标签页里弹的提示没人看得见，不算说过");
  /// 真机上踩过：打开页面那一刻提示容器还没开始听，当场弹的提示直接丢了，记号却已经前移——等于没说
  assert.match(hook, /window\.setTimeout\(\(\) => announce\.current\(\), 0\)/u);
  assert.match(readFileSync("src/components/platform/platform-shell.tsx", "utf8"), /useReadyAnnouncement\(\{/u);
  /// 守着这条片的页面先看到结果：马上让脉搏补读，趁人还在这页记成说过了，换页才不会再弹一次
  assert.match(readFileSync("src/components/library/page-follower.tsx", "utf8"), /return \(\) => \{[\s\S]*?if \(watching\) requestPulseRefresh\(\);\s*\};/u);
});
