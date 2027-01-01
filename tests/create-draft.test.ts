/** 创作页的草稿：刷新、后退、关掉标签页、登录过期之后，写的字、传好的照片和选项都要回来；只回给同一个人。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  CREATE_DRAFT_MAX_AGE_MS,
  CREATE_DRAFT_STORAGE_PREFIX,
  DEFAULT_CREATE_OPTIONS,
  clearCreateDraft,
  draftBelongsToPage,
  loadCreateDraft,
  loadSpokenLanguageChoice,
  saveCreateDraft,
  saveSpokenLanguageChoice,
  type CreateDraftContent,
  type CreateOptions,
} from "../src/lib/create/create-draft";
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
  origin: "blank",
  roundId: "run-1",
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

test("存下来的每一项原样回来，只回给同一个账号", () => {
  for (const [name, value] of Object.entries(CONTENT.options)) {
    assert.notEqual(value, DEFAULT_CREATE_OPTIONS[name as keyof CreateOptions], `${name}：要用和缺省值不同的值来测`);
  }
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", CONTENT, NOW);
  assert.deepEqual(loadCreateDraft(storage, "user-1", NOW + 60_000), { ...CONTENT, savedAt: NOW });
  assert.equal(loadCreateDraft(storage, "user-2", NOW), null);
});

test("一个字没写、一张图没传就不留草稿；清空之后原来那份也去掉", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", { ...CONTENT, prompt: "", photos: [], unfinishedPhotos: 0 }, NOW);
  assert.equal(storage.map.size, 0);
  saveCreateDraft(storage, "user-1", CONTENT, NOW);
  saveCreateDraft(storage, "user-1", { ...CONTENT, prompt: "   ", photos: [], unfinishedPhotos: 0 }, NOW);
  assert.equal(storage.map.size, 0);
  saveCreateDraft(storage, "user-1", CONTENT, NOW);
  clearCreateDraft(storage, "user-1");
  assert.equal(loadCreateDraft(storage, "user-1", NOW), null);
});

test("照片还没传完页面就关了：文件带不回来，草稿里记着差几张；以前存的草稿没有这一项，当作没有", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", { ...CONTENT, prompt: "", photos: [], unfinishedPhotos: 3 }, NOW);
  assert.equal(loadCreateDraft(storage, "user-1", NOW)?.unfinishedPhotos, 3, "只加了照片、还没写字也留着");
  storage.setItem(CREATE_DRAFT_STORAGE_PREFIX + "user-1", JSON.stringify({ origin: "blank", savedAt: NOW, prompt: CONTENT.prompt, photos: [] }));
  assert.equal(loadCreateDraft(storage, "user-1", NOW)?.unfinishedPhotos, 0);
});

test("放了两周以上的草稿不再接回来", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "user-1", CONTENT, NOW);
  assert.ok(loadCreateDraft(storage, "user-1", NOW + CREATE_DRAFT_MAX_AGE_MS));
  assert.equal(loadCreateDraft(storage, "user-1", NOW + CREATE_DRAFT_MAX_AGE_MS + 1), null);
  assert.equal(storage.map.size, 0);
});

test("某一项坏了只丢那一项，写的字还在；整份读不懂才当作没有", () => {
  const storage = memoryStorage();
  const key = CREATE_DRAFT_STORAGE_PREFIX + "user-1";
  storage.setItem(key, JSON.stringify({
    origin: "blank",
    savedAt: NOW,
    roundId: 7,
    prompt: CONTENT.prompt,
    photos: [{ id: 7 }],
    options: { ...CONTENT.options, durationSec: 60, captionStyle: "neon", spokenLanguage: "klingon" },
  }));
  const draft = loadCreateDraft(storage, "user-1", NOW);
  assert.equal(draft?.prompt, CONTENT.prompt);
  assert.equal(draft?.roundId, null);
  assert.deepEqual(draft?.photos, []);
  assert.deepEqual(draft?.options, { ...CONTENT.options, durationSec: 15, captionStyle: "word_by_word", spokenLanguage: null });
  storage.setItem(key, JSON.stringify({ origin: "blank", savedAt: NOW, prompt: CONTENT.prompt, photos: [] }));
  assert.deepEqual(loadCreateDraft(storage, "user-1", NOW)?.options, DEFAULT_CREATE_OPTIONS, "选项整块没有：用缺省值，字还在");
  storage.setItem(key, "{not json");
  assert.equal(loadCreateDraft(storage, "user-1", NOW), null);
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
  assert.doesNotThrow(() => saveCreateDraft(broken, "user-1", CONTENT, NOW));
  assert.doesNotThrow(() => clearCreateDraft(broken, "user-1"));
  assert.doesNotThrow(() => saveSpokenLanguageChoice(broken, "user-1", "fr-CA"));
  assert.equal(loadCreateDraft(broken, "user-1", NOW), null);
  assert.equal(loadSpokenLanguageChoice(broken, "user-1"), null);
});

test("接回哪一份：空白页接最近的一份；带着素材进来的页面只接自己那一份；机器任务的不外流", () => {
  const draft = (origin: string) => ({ ...CONTENT, origin, savedAt: NOW });
  assert.equal(draftBelongsToPage(draft("blank"), "blank"), true);
  assert.equal(draftBelongsToPage(draft("product:cup"), "blank"), true);
  assert.equal(draftBelongsToPage(draft("machine:job-1"), "blank"), false);
  assert.equal(draftBelongsToPage(draft("product:cup"), "product:cup"), true);
  assert.equal(draftBelongsToPage(draft("product:cup"), "product:bib"), false);
  assert.equal(draftBelongsToPage(draft("blank"), "retry:order-1:"), false);
});

test("上次亲手选的台词语言记在这台设备上，按账号分开；认不出的当作没选过", () => {
  const storage = memoryStorage();
  assert.equal(loadSpokenLanguageChoice(storage, "user-1"), null);
  saveSpokenLanguageChoice(storage, "user-1", "fr-CA");
  assert.equal(loadSpokenLanguageChoice(storage, "user-1"), "fr-CA");
  assert.equal(loadSpokenLanguageChoice(storage, "user-2"), null);
  storage.setItem([...storage.map.keys()][0]!, "klingon");
  assert.equal(loadSpokenLanguageChoice(storage, "user-1"), null);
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
    saveCreateDraft(deviceStorage(), "owner", CONTENT, NOW);
    assert.equal(loadCreateDraft(deviceStorage(), "owner", NOW)?.prompt, CONTENT.prompt);
    clearCreateDraft(deviceStorage(), "owner");
    assert.equal(loadCreateDraft(deviceStorage(), "owner", NOW), null);
  }
});
