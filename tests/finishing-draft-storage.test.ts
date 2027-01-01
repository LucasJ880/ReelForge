import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CREATE_DRAFT_STORAGE_PREFIX,
  DEFAULT_CREATE_OPTIONS,
  clearCreateDraft,
  loadCreateDraft,
  saveCreateDraft,
  type CreateOptions,
} from "../src/lib/create/create-draft";

/**
 * 「更多设置」里收尾的那几项（右上角 Logo、片尾落款、字幕）跨刷新保留（2026-11-18 线上真机：故事板等出图时页面刷新了一次，
 * 故事板和描述都恢复了，勾好的右上角 Logo 却回到了没勾——差一点出了一条不带 Logo 的片）。
 *
 * 2027-01-01：原来单独一份、只活在当前标签页里的收尾草稿并进了创作页的整份草稿（create-draft.ts），
 * 守的还是同样三件事：跟着它那份描述一起回来、存储坏了不抛错、第一次渲染的缺省值不盖掉已存的。
 */
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const FINISHING: CreateOptions = {
  ...DEFAULT_CREATE_OPTIONS,
  cornerLogo: true,
  signoffEnabled: true,
  signoffBrand: "梦馨家纺",
  signoffCta: "源头工厂直供",
  captionPosition: "top",
  exportSrt: false,
};

test("收尾设置跟描述在同一份草稿里：一起回来（勾好的右上角 Logo 刷新后还在），换一条片或清除后不回来", () => {
  const storage = memoryStorage();
  saveCreateDraft(storage, "u", { origin: "blank", roundId: null, prompt: " 婴儿纱布口水巾 ", photos: [], unfinishedPhotos: 0, options: FINISHING });
  assert.deepEqual(loadCreateDraft(storage, "u")?.options, FINISHING);
  saveCreateDraft(storage, "u", { origin: "blank", roundId: null, prompt: "毛毯", photos: [], unfinishedPhotos: 0, options: DEFAULT_CREATE_OPTIONS });
  const next = loadCreateDraft(storage, "u");
  assert.equal(next?.prompt, "毛毯");
  assert.equal(next?.options.cornerLogo, false);
  assert.equal(next?.options.signoffBrand, "");
  clearCreateDraft(storage, "u");
  assert.equal(loadCreateDraft(storage, "u"), null);
});

test("存储损坏或形状不对时退回缺省值而不是抛错", () => {
  const storage = memoryStorage();
  const key = `${CREATE_DRAFT_STORAGE_PREFIX}u`;
  storage.setItem(key, "{not json");
  assert.equal(loadCreateDraft(storage, "u"), null);
  /// 品牌名坏了：只丢这一项，勾好的 Logo 和描述都还在（原来是整份不要）
  storage.setItem(key, JSON.stringify({ origin: "blank", savedAt: Date.now(), prompt: "x", photos: [], options: { ...FINISHING, signoffBrand: 7 } }));
  assert.deepEqual(loadCreateDraft(storage, "u")?.options, { ...FINISHING, signoffBrand: "" });
});

test("创作页接线：接回同一轮时收尾设置留着；没动过手不存，缺省值不盖掉已存的；拿去出片后清掉", async () => {
  const [studio, form] = await Promise.all([
    readFile("src/components/video-generation/streamlined-video-studio.tsx", "utf8"),
    readFile("src/components/video-generation/use-create-form.ts", "utf8"),
  ]);
  assert.match(studio, /const same = formHolds\(resumable\);/);
  assert.match(studio, /\.\.\.\(same \? options : initial\.options\),/);
  assert.match(form, /useEffect\(\(\) => \{\s+if \(!touched\) return;\s+saveCreateDraft\(deviceStorage\(\), userId,/);
  /// 出片：服务端收下了才清（没收下，草稿还在）
  const submit = studio.slice(studio.indexOf("async function submitFilm("), studio.indexOf("async function discardRound()"));
  assert.match(submit, /if \(!payload\.ok\) \{[\s\S]*?return false;\s+\}\s+forgetRound\(storyboardRunId\);\s+form\.forget\(\);/);
  assert.match(form, /function forget\(\) \{\s+setTouched\(false\);[\s\S]*?clearCreateDraft\(deviceStorage\(\), userId\);/);
});
