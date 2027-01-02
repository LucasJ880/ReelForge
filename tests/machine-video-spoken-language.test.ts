process.env.LLM_FORCE_MOCK = "true";

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { hashMachineVideoRequest, machineVideoCreateRequestSchema } from "../src/lib/contracts/machine-video-api";
import { detectHookAngle } from "../src/lib/create/hook-angles";
import { readSpokenLanguageNote, withSpokenLanguageNote } from "../src/lib/create/spoken-language-note";
import { db } from "../src/lib/db";
import { unifiedVideoGenerationRequestSchema } from "../src/lib/schemas/unified-input";
import {
  createMachineVideoTaskWithStore,
  readMachineVideoTaskPrefill,
  type MachineVideoTaskRecord,
  type MachineVideoTaskStore,
} from "../src/lib/services/machine-video-task-service";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import { SPOKEN_LANGUAGES } from "../src/lib/video-generation/spoken-language";
import { __test__ as storyboardTest, createStoryboardRun } from "../src/lib/video-generation/storyboard-service";
import { withOldOpeningSentence } from "./helpers/old-opening-sentence";

/**
 * 机器任务指定台词语言（2026-12-31）：任务表没有放它的列，记在描述最后一行；写脚本、派发、创作页预填各自认出来拿掉，
 * 写手和商家都看不到那一行。没指定的老任务逐字节照旧。
 */

const TASK = {
  prompt: "Emballages alimentaires réutilisables à la cire d'abeille, ensemble de trois.",
  durationSec: 15 as const,
  aspectRatio: "9:16" as const,
  assetIds: ["asset-1"],
};

function patch(t: TestContext, model: unknown, patches: Record<string, unknown>) {
  const target = model as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(patches).map((key) => [key, target[key]]));
  Object.assign(target, patches);
  t.after(() => Object.assign(target, originals));
}

test("那一行记号：写上、认出、拿掉；没有的原样返回；商家自己写的方括号不误认", () => {
  for (const language of SPOKEN_LANGUAGES) {
    const noted = withSpokenLanguageNote(TASK.prompt, language);
    assert.notEqual(noted, TASK.prompt);
    assert.deepEqual(readSpokenLanguageNote(noted), { description: TASK.prompt, spokenLanguage: language });
  }
  for (const plain of [TASK.prompt, "", "Mug.\n[spoken-language: fr-CA]\nDishwasher safe.", "Mug [spoken-language: fr-CA]"]) {
    assert.equal(withSpokenLanguageNote(plain, null), plain);
    assert.equal(withSpokenLanguageNote(plain, undefined), plain);
    assert.deepEqual(readSpokenLanguageNote(plain), { description: plain, spokenLanguage: null });
  }
  /// 描述末尾还带着「换个开头」那一句：拿掉记号之后照样认得出
  const opened = withSpokenLanguageNote(withOldOpeningSentence(TASK.prompt, "result", "en"), "fr-CA");
  assert.equal(detectHookAngle(readSpokenLanguageNote(opened).description), "result");
});

test("契约：三种语言都收，别的不收；不带时幂等哈希和以前一样，带了就是另一份内容", () => {
  const plain = machineVideoCreateRequestSchema.parse(TASK);
  const before = hashMachineVideoRequest(plain);
  assert.equal(hashMachineVideoRequest(machineVideoCreateRequestSchema.parse({ ...TASK, spokenLanguage: null })), before);
  const hashes = SPOKEN_LANGUAGES.map((spokenLanguage) => hashMachineVideoRequest(machineVideoCreateRequestSchema.parse({ ...TASK, spokenLanguage })));
  assert.equal(new Set([before, ...hashes]).size, 4);
  for (const spokenLanguage of ["fr", "de-DE", ""]) assert.equal(machineVideoCreateRequestSchema.safeParse({ ...TASK, spokenLanguage }).success, false);
});

function taskStore() {
  const tasks: MachineVideoTaskRecord[] = [];
  const store: MachineVideoTaskStore = {
    findUser: async (id) => ({ id, email: "owner@example.com", disabledAt: null }),
    findByIdempotency: async (_userId, key) => tasks.find((task) => task.idempotencyKey === key) ?? null,
    insert: async (record) => {
      const saved = { ...record, id: `c${String(tasks.length + 1).padStart(24, "0")}` };
      tasks.push(saved);
      return saved;
    },
    findOwnedImageIds: async (_userId, ids) => [...ids],
    takeWeeklySlot: async () => assert.fail("普通任务不占机器开拍的名额"),
    releaseWeeklySlot: async () => assert.fail("普通任务不占机器开拍的名额"),
  };
  return { store, tasks };
}

test("建任务 → 创作页预填：描述是干净的，语言单独给；没指定的任务照旧，语言是 null", async (t) => {
  const { store, tasks } = taskStore();
  const create = (idempotencyKey: string, extra: Record<string, unknown> = {}) =>
    createMachineVideoTaskWithStore(store, { userId: "owner-1", idempotencyKey, request: machineVideoCreateRequestSchema.parse({ ...TASK, ...extra }) });
  const chosen = await create("with-language", { spokenLanguage: "fr-CA" });
  const replay = await create("with-language", { spokenLanguage: "fr-CA" });
  assert.deepEqual([replay.replayed, replay.view.taskId], [true, chosen.view.taskId]);
  await create("without-language");
  assert.equal(tasks[1]!.prompt, TASK.prompt, "没指定：存的和以前一字不差");

  patch(t, db.machineVideoTask, { findFirst: async ({ where }: { where: { id: string } }) => tasks.find((task) => task.id === where.id) ?? null });
  patch(t, db.mediaAsset, { findMany: async () => [] });
  const [first, second] = await Promise.all(tasks.map((task) => readMachineVideoTaskPrefill("owner-1", task.id)));
  assert.deepEqual([first?.prompt, first?.spokenLanguage], [TASK.prompt, "fr-CA"]);
  assert.deepEqual([second?.prompt, second?.spokenLanguage], [TASK.prompt, null]);
});

test("派发请求体：指定了语言就用它配字幕和口播，标题里看不到那一行；没指定的逐字节照旧", () => {
  const task = { ...TASK, voiceoverScript: "Three wraps, one set.", styleTemplateId: null };
  for (const language of SPOKEN_LANGUAGES) {
    const request = buildMachineDispatchRequest({ ...task, prompt: withSpokenLanguageNote(TASK.prompt, language) });
    assert.equal(request.rawPrompt, TASK.prompt);
    assert.deepEqual([request.language, request.audio?.voiceover?.language, request.captions?.language], [language, language, language]);
    assert.equal(unifiedVideoGenerationRequestSchema.safeParse(request).success, true, language);
  }
  const plain = buildMachineDispatchRequest(task);
  assert.deepEqual([plain.rawPrompt, plain.language], [TASK.prompt, "en-US"]);
});

test("建故事板：认出任务指定的语言交给写手，存进库的描述是干净的；接口直接给的语言优先", async (t) => {
  const asked: Array<Record<string, unknown>> = [];
  storyboardTest.__setRuntimeDependenciesForTests({
    writeDirectorScript: async (input) => {
      asked.push(input as unknown as Record<string, unknown>);
      return { ok: false, cause: "stop here" };
    },
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
  patch(t, db.storyboardRun, { findUnique: async () => null });
  patch(t, db.workspaceBrandPackage, { findMany: async () => [] });
  patch(t, db.workspace, { findUnique: async () => ({ id: "ws-1", name: "Shop", businessProfile: null }) });
  patch(t, db.mediaAsset, { findMany: async () => [{ id: "asset-1", url: "https://blob.example/a.jpg", mimeType: "image/jpeg", userId: "owner-1" }] });
  const round = { userId: "owner-1", durationSec: 15, aspectRatio: "9:16" as const, sourceAssetIds: ["asset-1"], approvalPolicy: "AUTO" as const };
  for (const [index, extra] of [{}, { spokenLanguage: "en-CA" as const }].entries()) {
    await assert.rejects(createStoryboardRun({ ...round, ...extra, idempotencyKey: `key-${index}`, prompt: withSpokenLanguageNote(TASK.prompt, "fr-CA") }));
  }
  await assert.rejects(createStoryboardRun({ ...round, idempotencyKey: "plain", prompt: TASK.prompt }));
  assert.deepEqual(asked.map((input) => [input.description, input.spokenLanguage]), [[TASK.prompt, "fr-CA"], [TASK.prompt, "en-CA"], [TASK.prompt, null]]);
});
