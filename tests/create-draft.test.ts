/**
 * 创作页留在这台设备上的东西：刷新、后退、关掉标签页、登录过期之后，写的字、传好的照片和选项都要回来；只回给同一个人。
 * 草稿每个入口一份（几个标签页各写各的）；挑的开场画面和「画面上加什么」跟着脚本存；上一条片的选择是下一条的起点。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CREATE_OPTIONS,
  clearCreateDraft,
  finishingOf,
  loadCreateDraft,
  loadLastChoices,
  loadScriptChoices,
  saveCreateDraft,
  saveLastChoices,
  saveScriptChoices,
  type CreateDraftContent,
  type CreateOptions,
} from "../src/lib/create/create-draft";
import { UNFINISHED_KEPT_MS } from "../src/lib/create/unfinished-kept";
import { deviceStorage } from "../src/lib/create/device-storage";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const CONTENT: CreateDraftContent = {
  prompt: "Muslin baby bibs, three in a pack.",
  photos: [{ id: "asset-1", url: "https://blob.example.com/bib.jpg", mimeType: "image/jpeg", width: 1200, height: 1600 }],
  unfinishedPhotos: 2,
  /// 每一项都和缺省值不一样：漏存哪一项，下面第一条测试就会红
  options: {
    durationSec: 30,
    aspectRatio: "1:1",
    styleTemplateId: "tpl_pain_solution",
    spokenLanguage: "fr-CA",
    openingAngle: "pain",
    platform: "douyin",
    aiLabel: true,
    voiceoverScript: "Trois bavoirs, un seul lavage.",
    captionsEnabled: false,
    captionStyle: "plain",
    captionPosition: "top",
    exportSrt: false,
    cornerLogo: true,
    signoffEnabled: true,
    signoffBrand: "Norda",
    signoffCta: "See more on our page",
    signoffLogo: true,
  },
};
const NOW = 1_800_000_000_000;
/** 存着草稿的那一格（每个账号一格） */
const draftsKey = (storage: ReturnType<typeof memoryStorage>) => [...storage.map.keys()].find((key) => key.includes("create-drafts"))!;

test("存下来的每一项原样回来，只回给同一个账号、同一个入口", () => {
  for (const [name, value] of Object.entries(CONTENT.options)) {
    assert.notEqual(value, DEFAULT_CREATE_OPTIONS[name as keyof CreateOptions], `${name}：要用和缺省值不同的值来测`);
  }
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "blank", CONTENT, NOW);
  assert.deepEqual(loadCreateDraft(storage, "user-1", "blank", NOW + 60_000), { ...CONTENT, savedAt: NOW });
  assert.equal(loadCreateDraft(storage, "user-2", "blank", NOW), null);
  assert.equal(loadCreateDraft(storage, "user-1", "product:cup", NOW), null, "空白页的草稿不跑到商品页去");
});

test("两个标签页各做各的：一件商品的草稿不盖掉另一件的，空白页也不把它们拉过来", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "product:planter", { ...CONTENT, prompt: "Zinnia planter" }, NOW);
  saveCreateDraft(storage, "user-1", "product:shelf", { ...CONTENT, prompt: "Alder shelf" }, NOW + 1);
  assert.equal(loadCreateDraft(storage, "user-1", "product:planter", NOW + 2)?.prompt, "Zinnia planter");
  assert.equal(loadCreateDraft(storage, "user-1", "product:shelf", NOW + 2)?.prompt, "Alder shelf");
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW + 2), null);
  clearCreateDraft(storage, "user-1", "product:shelf", NOW + 2);
  assert.equal(loadCreateDraft(storage, "user-1", "product:planter", NOW + 2)?.prompt, "Zinnia planter", "清掉一份，别的还在");
});

test("一个字没写、一张图没传就不留草稿；清空之后原来那份也去掉", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "blank", { ...CONTENT, prompt: "", photos: [], unfinishedPhotos: 0 }, NOW);
  assert.equal(storage.map.size, 0);
  saveCreateDraft(storage, "user-1", "blank", CONTENT, NOW);
  saveCreateDraft(storage, "user-1", "blank", { ...CONTENT, prompt: "   ", photos: [], unfinishedPhotos: 0 }, NOW);
  assert.equal(storage.map.size, 0);
  saveCreateDraft(storage, "user-1", "blank", CONTENT, NOW);
  clearCreateDraft(storage, "user-1", "blank", NOW);
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW), null);
});

test("贴进来的字再长也不截：草稿里一个字不少", () => {
  const storage = memoryStorage();
  const pasted = "字".repeat(9000);
  saveCreateDraft(storage, "user-1", "blank", { ...CONTENT, prompt: pasted, options: { ...CONTENT.options, voiceoverScript: pasted } }, NOW);
  const draft = loadCreateDraft(storage, "user-1", "blank", NOW);
  assert.equal(draft?.prompt.length, 9000);
  assert.equal(draft?.options.voiceoverScript.length, 9000);
});

test("照片还没传完页面就关了：文件带不回来，草稿里记着差几张；存的东西没有这一项，当作没有", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "blank", { ...CONTENT, prompt: "", photos: [], unfinishedPhotos: 3 }, NOW);
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW)?.unfinishedPhotos, 3, "只加了照片、还没写字也留着");
  storage.setItem(draftsKey(storage), JSON.stringify({ blank: { savedAt: NOW, prompt: CONTENT.prompt, photos: [] } }));
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW)?.unfinishedPhotos, 0);
});

test("放了两周以上的草稿不再接回来，下一次存的时候顺手清掉", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "blank", CONTENT, NOW);
  assert.ok(loadCreateDraft(storage, "user-1", "blank", NOW + UNFINISHED_KEPT_MS));
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW + UNFINISHED_KEPT_MS + 1), null);
  saveCreateDraft(storage, "user-1", "product:cup", CONTENT, NOW + UNFINISHED_KEPT_MS + 1);
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(draftsKey(storage))!)), ["product:cup"]);
});

test("某一项坏了只丢那一项，写的字还在；整份读不懂才当作没有", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", "blank", CONTENT, NOW);
  const key = draftsKey(storage);
  storage.setItem(key, JSON.stringify({
    blank: {
      savedAt: NOW,
      prompt: CONTENT.prompt,
      photos: [{ id: 7 }],
      options: { ...CONTENT.options, durationSec: 60, captionStyle: "neon", spokenLanguage: "klingon", signoffBrand: 7 },
    },
  }));
  const draft = loadCreateDraft(storage, "user-1", "blank", NOW);
  assert.equal(draft?.prompt, CONTENT.prompt);
  assert.deepEqual(draft?.photos, []);
  assert.deepEqual(draft?.options, { ...CONTENT.options, durationSec: 15, captionStyle: "word_by_word", spokenLanguage: null, signoffBrand: "" });
  storage.setItem(key, JSON.stringify({ blank: { savedAt: NOW, prompt: CONTENT.prompt, photos: [] } }));
  assert.deepEqual(loadCreateDraft(storage, "user-1", "blank", NOW)?.options, DEFAULT_CREATE_OPTIONS, "选项整块没有：用缺省值，字还在");
  storage.setItem(key, "{not json");
  assert.equal(loadCreateDraft(storage, "user-1", "blank", NOW), null);
});

test("挑的开场画面和画面上加什么跟着那份脚本存：离开再回来还在，别的脚本不受影响，用完就清", () => {
  const storage = memoryStorage();
  const finishing = finishingOf(CONTENT.options);
  saveScriptChoices(storage, "user-1", "run-1", { pickedOrdinal: 1, finishing }, NOW);
  saveScriptChoices(storage, "user-1", "run-2", { pickedOrdinal: null, finishing: finishingOf(DEFAULT_CREATE_OPTIONS) }, NOW);
  assert.deepEqual(loadScriptChoices(storage, "user-1", "run-1", NOW + 1), { pickedOrdinal: 1, finishing, savedAt: NOW });
  assert.equal(loadScriptChoices(storage, "user-1", "run-2", NOW + 1)?.finishing.cornerLogo, false);
  assert.equal(loadScriptChoices(storage, "user-2", "run-1", NOW + 1), null);
  assert.equal(loadScriptChoices(storage, "user-1", "run-1", NOW + UNFINISHED_KEPT_MS + 1), null, "和脚本一样只留两周");
  saveScriptChoices(storage, "user-1", "run-1", null, NOW + 1);
  assert.equal(loadScriptChoices(storage, "user-1", "run-1", NOW + 1), null);
  assert.ok(loadScriptChoices(storage, "user-1", "run-2", NOW + 1));
});

test("上一条片定下的语言、时长、画幅和画面上加什么记在这台设备上，按账号分开；读不懂的当作没有", () => {
  const storage = memoryStorage();
  assert.equal(loadLastChoices(storage, "user-1"), null);
  const last = { spokenLanguage: "fr-CA", durationSec: 30, aspectRatio: "1:1", finishing: finishingOf(CONTENT.options) } as const;
  saveLastChoices(storage, "user-1", last);
  assert.deepEqual(loadLastChoices(storage, "user-1"), last);
  assert.equal(loadLastChoices(storage, "user-2"), null);
  storage.setItem([...storage.map.keys()][0]!, JSON.stringify({ ...last, spokenLanguage: "klingon" }));
  assert.equal(loadLastChoices(storage, "user-1"), null);
});

test("存储用不了（无痕模式、写满了）时不抛错", () => {
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  assert.doesNotThrow(() => saveCreateDraft(broken, "user-1", "blank", CONTENT, NOW));
  assert.doesNotThrow(() => clearCreateDraft(broken, "user-1", "blank"));
  assert.doesNotThrow(() => saveScriptChoices(broken, "user-1", "run-1", { pickedOrdinal: 0, finishing: finishingOf(CONTENT.options) }));
  assert.doesNotThrow(() => saveLastChoices(broken, "user-1", { spokenLanguage: "fr-CA", durationSec: 15, aspectRatio: "9:16", finishing: finishingOf(CONTENT.options) }));
  assert.equal(loadCreateDraft(broken, "user-1", "blank", NOW), null);
  assert.equal(loadScriptChoices(broken, "user-1", "run-1"), null);
  assert.equal(loadLastChoices(broken, "user-1"), null);
});

test("这台设备不给存：一取就抛错、或者给的是 null，都换成只管这一次的替身，页面照常读写", (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => (before ? Object.defineProperty(globalThis, "window", before) : Reflect.deleteProperty(globalThis, "window")));
  const withStorage = (get: () => unknown) =>
    Object.defineProperty(globalThis, "window", { configurable: true, value: Object.defineProperty({}, "localStorage", { get }) });

  const real = memoryStorage();
  withStorage(() => real);
  assert.equal(deviceStorage(), real);
  for (const get of [() => null, () => { throw new DOMException("denied", "SecurityError"); }]) {
    withStorage(get);
    saveCreateDraft(deviceStorage(), "owner", "blank", CONTENT, NOW);
    assert.equal(loadCreateDraft(deviceStorage(), "owner", "blank", NOW)?.prompt, CONTENT.prompt);
    clearCreateDraft(deviceStorage(), "owner", "blank");
    assert.equal(loadCreateDraft(deviceStorage(), "owner", "blank", NOW), null);
  }
});

/// 2027-01-20 之后和 takeOldDraft 一起删
test("发布之前写到一半的草稿（旧的那一格）：接回来一次，旧的那一格不管接没接上都拿掉", () => {
  const OLD_KEY = "aivora.create-draft.v1:user-1";
  const old = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ origin: "blank", roundId: null, ...CONTENT, options: { ...CONTENT.options, exportSrt: true }, savedAt: NOW - 3_600_000, ...extra });
  const open = (raw: string, origin: string, before?: (storage: ReturnType<typeof memoryStorage>) => void) => {
    const storage = memoryStorage();
    before?.(storage);
    storage.setItem(OLD_KEY, raw);
    const draft = loadCreateDraft(storage, "user-1", origin, NOW);
    assert.equal(storage.map.has(OLD_KEY), false, `${origin}：旧的那一格拿掉`);
    return { draft, storage };
  };

  const adopted = open(old(), "blank");
  assert.equal(adopted.draft?.prompt, CONTENT.prompt);
  assert.deepEqual(adopted.draft?.photos, CONTENT.photos);
  assert.equal(adopted.draft?.options.voiceoverScript, CONTENT.options.voiceoverScript);
  assert.equal(adopted.draft?.savedAt, NOW - 3_600_000, "还是从当时算两周");
  assert.deepEqual(loadCreateDraft(adopted.storage, "user-1", "blank", NOW + 1), adopted.draft, "已经搬进新的那一格，刷新还在");
  assert.equal(loadCreateDraft(adopted.storage, "user-1", "product:cup", NOW + 1), null);

  /// 从哪个入口来的回哪个入口；机器任务之外的也可以回到空白页
  assert.equal(open(old({ origin: "product:cup" }), "product:cup").draft?.prompt, CONTENT.prompt);
  assert.equal(open(old({ origin: "product:cup" }), "blank").draft?.prompt, CONTENT.prompt);
  assert.equal(open(old({ origin: "machine:task-1" }), "machine:task-1").draft?.prompt, CONTENT.prompt);
  assert.equal(open(old({ origin: "machine:task-1" }), "blank").draft, null, "机器任务的那份不跑到空白页");
  assert.equal(open(old(), "product:cup").draft, null, "空白页的那份不跑到商品页");

  assert.equal(open(old({ roundId: "round-1" }), "blank").draft, null, "已经写成脚本的：脚本在成品库里等着，不再摆一份草稿");
  assert.equal(open(old({ savedAt: NOW - UNFINISHED_KEPT_MS - 1 }), "blank").draft, null, "过了两周的不要");
  assert.equal(open("{not json", "blank").draft, null);
  assert.equal(open(JSON.stringify({ prompt: "no date, no entrance" }), "blank").draft, null);

  /// 新的那一格里这个入口已经有一份：留新的
  const kept = open(old(), "blank", (storage) => saveCreateDraft(storage, "user-1", "blank", { ...CONTENT, prompt: "Written after the release" }, NOW - 60_000));
  assert.equal(kept.draft?.prompt, "Written after the release");
  /// 别人的旧草稿不动、也不拿
  const other = memoryStorage();
  other.setItem("aivora.create-draft.v1:user-2", old());
  assert.equal(loadCreateDraft(other, "user-1", "blank", NOW), null);
  assert.ok(other.map.has("aivora.create-draft.v1:user-2"));
});
