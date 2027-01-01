process.env.LLM_FORCE_MOCK = "true";

import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import test, { type TestContext } from "node:test";
import { NextRequest, NextResponse } from "next/server";
import { createEditLinesPatchHandler } from "../src/app/api/video-generation/storyboards/[id]/route";
import { db } from "../src/lib/db";
import {
  directorCaptionScript,
  directorOpeningFrame,
  directorScriptSpeechWords,
  directorScriptView,
  directorVideoPrompt,
  readStoredDirectorScript,
  replaceDirectorLines,
  writeDirectorScriptForStoryboard,
} from "../src/lib/video-generation/director-line";
import type { DirectorLineEdit } from "../src/lib/video-generation/director-line-policy";
import { DIRECTOR_VIDEO_PROMPT_MAX } from "../src/lib/video-generation/director-plan";
import type { DirectorDraft } from "../src/lib/video-generation/director-writer";
import {
  StoryboardRequestError,
  approveStoryboard,
  editStoryboardLines,
  storyboardRunView,
} from "../src/lib/video-generation/storyboard-service";
import { WRAPS_FR_INPUT, wrapsFrenchDraft } from "./fixtures/director-drafts-canada";

/**
 * 选定开场画面之前改台词（2026-12-31）：只动那一句引号里的字，出片提示词、念稿和字幕一起变；
 * 和选画面、另一个页面的修改撞上时，后到的那一个不生效，谁也不覆盖谁。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function storedScript(change: (draft: DirectorDraft) => void = () => undefined): Promise<Json> {
  const draft = wrapsFrenchDraft();
  change(draft);
  const written = await writeDirectorScriptForStoryboard(
    { ...WRAPS_FR_INPUT, durationSec: 15, spokenLanguage: "fr-CA", jobId: "sb-edit" },
    { complete: async () => structuredClone(draft) },
  );
  assert.ok(written.ok, written.ok ? "" : written.cause);
  return { ...written.stored, openingCandidates: 2, styleTemplateId: null };
}

const jobOf = (stored: unknown) => readStoredDirectorScript(stored)!.job;

function edited(stored: Json, edits: DirectorLineEdit[]): Json {
  const result = replaceDirectorLines(stored, edits);
  assert.ok(result.ok, JSON.stringify(result));
  return result.stored;
}

test("改一句台词：出片提示词、念稿和字幕一起变，别的一个字都不动", async () => {
  const before = await storedScript();
  const snapshot = structuredClone(before);
  const old = "On le réchauffe des mains, et ça scelle.";
  const line = "On le réchauffe un peu, et c'est scellé.";
  const after = edited(before, [{ shot: 2, line: 0, text: `  ${line} ` }]);

  assert.deepEqual(before, snapshot, "传进来的那一份不能被改掉");
  assert.equal(JSON.stringify(after), JSON.stringify(before).replace(old, line), "整份记录只差这一句");
  assert.equal(directorVideoPrompt(jobOf(after)), directorVideoPrompt(jobOf(before)).replace(old, line));
  assert.ok(directorVideoPrompt(jobOf(after)).includes(`the voice says "${line}"`));
  assert.equal(directorCaptionScript(jobOf(after)), directorCaptionScript(jobOf(before)).replace(old, line));
  assert.ok(directorScriptSpeechWords(jobOf(after)).some((word) => word.text === "scellé"), "字幕按新的词排时间");
  assert.deepEqual(directorOpeningFrame(jobOf(after)), directorOpeningFrame(jobOf(before)), "开场画面不重画");
  assert.equal(directorScriptView(readStoredDirectorScript(after)!).shots[1]!.lines[0]!.text, line);
});

test("一个镜头里有两句一样的话：改哪一句就是哪一句；第一句变长，第二句的时间跟着变短", async () => {
  const before = await storedScript((draft) => {
    draft.shots[1]!.sound = 'A soft waxy crinkle; the voice says "Ça scelle." then "Ça scelle."';
  });
  const sound = (stored: Json) => stored.job.video.shots[1].sound as string;
  assert.equal(sound(edited(before, [{ shot: 2, line: 1, text: "Ça tient." }])), 'A soft waxy crinkle; the voice says "Ça scelle." then "Ça tient."');
  const longer = edited(before, [{ shot: 2, line: 0, text: "Ça scelle tout seul." }]);
  const seconds = (stored: Json) => directorScriptView(readStoredDirectorScript(stored)!).shots[1]!.lines.map((line) => line.seconds);
  assert.ok(seconds(longer)[0]! > seconds(before)[0]! && seconds(longer)[1]! < seconds(before)[1]!);
});

test("不收的台词说得出是哪一句、为什么；有一句不行整批都不改", async () => {
  const before = await storedScript();
  const refusal = (edits: DirectorLineEdit[]) => {
    const result = replaceDirectorLines(before, edits);
    return result.ok ? null : { reason: result.reason, shot: result.shot, line: result.line };
  };
  for (const text of ['On dit "scellé".', "Deux\nlignes", "Deux\u2028lignes", "   ", "?!", "« »"]) {
    assert.deepEqual(refusal([{ shot: 2, line: 0, text }]), { reason: "LINE_TEXT_INVALID", shot: 2, line: 0 }, JSON.stringify(text));
  }
  const tooLong = "On le réchauffe doucement entre les mains pendant quelques secondes, et ça scelle.";
  assert.deepEqual(refusal([{ shot: 2, line: 0, text: tooLong }]), { reason: "LINE_TOO_LONG", shot: 2, line: 0 });
  /// 词数不多、全是长词：照样说不完
  assert.deepEqual(refusal([{ shot: 1, line: 0, text: "Personnalisation extraordinairement responsabilisante." }]), { reason: "LINE_TOO_LONG", shot: 1, line: 0 });
  assert.deepEqual(refusal([{ shot: 2, line: 1, text: "Ça scelle." }]), { reason: "NOT_FOUND", shot: 2, line: 1 });
  assert.deepEqual(refusal([{ shot: 9, line: 0, text: "Ça scelle." }]), { reason: "NOT_FOUND", shot: 9, line: 0 });
  assert.deepEqual(
    refusal([{ shot: 1, line: 0, text: "Encore du papier?" }, { shot: 2, line: 0, text: tooLong }]),
    { reason: "LINE_TOO_LONG", shot: 2, line: 0 },
    "前一句没问题也不单独收下",
  );
  /// 撇号、弯引号、法文引号、价钱里的 $ 都是正常的字
  for (const text of ["L'ensemble : 24,99 $.", "C’est « scellé », tout simplement."]) assert.equal(refusal([{ shot: 2, line: 0, text }]), null, text);
});

test("换上去会让出片提示词超过供应商上限的不收", async () => {
  const before = await storedScript();
  const longer = [{ shot: 2, line: 0, text: "On le réchauffe doucement, et ça scelle bien." }];
  assert.ok(replaceDirectorLines(before, longer).ok, "这一句本身说得完，平时是收的");
  const length = (stored: Json) => directorVideoPrompt(jobOf(stored)).length;
  /// 把画面说明撑到离上限只差几个字（首态那一段超长时会自己让位，所以撑到它让位之后还差几个字）
  const shots = before.job.video.shots as Array<{ framing: string }>;
  for (const shot of shots) {
    while (shot.framing.length < 310 && length(before) < DIRECTOR_VIDEO_PROMPT_MAX - 12) shot.framing += " Wraps.";
  }
  while (length(before) < DIRECTOR_VIDEO_PROMPT_MAX - 2 || directorVideoPrompt(jobOf(before)).includes("OPENING STATE")) {
    const target = (before.job.video.throughout as string[])[0]!;
    before.job.video.throughout[0] = `${target}x`;
  }
  assert.ok(length(before) <= DIRECTOR_VIDEO_PROMPT_MAX);
  assert.deepEqual(replaceDirectorLines(before, longer), { ok: false, reason: "LINE_TOO_LONG", shot: 2, line: 0 });
});

// ---------------------------------------------------------------------------
// 服务层：什么时候能改、撞上别的写入怎么办
// ---------------------------------------------------------------------------

function patch(t: TestContext, model: unknown, patches: Json) {
  const target = model as Json;
  const originals = Object.fromEntries(Object.keys(patches).map((key) => [key, target[key]]));
  Object.assign(target, patches);
  t.after(() => Object.assign(target, originals));
}

function frame(id: string, ordinal: number): Json {
  const url = `https://blob.example/${id}.png`;
  return {
    id, ordinal, attempt: 1, isCurrent: true, beat: "opening", prompt: "p", status: "SUCCEEDED", submissionState: "ACCEPTED",
    lastProviderStatus: "succeeded", externalTaskId: `task-${id}`, submittedAt: new Date(), createdAt: new Date(), completedAt: new Date(),
    outputUrl: url, outputAsset: { id: `asset-${id}`, url }, errorCode: null, errorMessage: null, planId: "image-plan",
  };
}

/**
 * 只有一轮故事板的库：条件更新真的按条件判（状态、是否选定、脚本是不是读到的那一份），
 * `afterRead` 让另一个页面恰好在「读完、还没写」的当口动手。
 */
function oneRun(t: TestContext, row: Json): { row: Json; afterRead: (() => void) | null; writes: number } {
  const state = { row, afterRead: null as (() => void) | null, writes: 0 };
  const updateMany = async ({ where, data }: { where: Json; data: Json }) => {
    const { id, userId, status, visualReference, approvalPolicy: _policy, ...rest } = where;
    void _policy;
    const hit =
      id === state.row.id && userId === state.row.userId
      && status.in.includes(state.row.status)
      && isDeepStrictEqual(visualReference.equals, state.row.visualReference)
      && Object.entries(rest).every(([key, value]) => (state.row[key] ?? null) === value);
    if (!hit) return { count: 0 };
    state.writes += 1;
    Object.assign(state.row, structuredClone(data));
    return { count: 1 };
  };
  const client = {
    storyboardRun: {
      updateMany,
      findFirst: async ({ where }: { where: Json }) => {
        if (where.id !== state.row.id || where.userId !== state.row.userId) return null;
        const read = structuredClone(state.row);
        const hook = state.afterRead;
        state.afterRead = null;
        hook?.();
        return read;
      },
    },
    storyboardFrame: { count: async () => 1, updateMany: async () => ({ count: 1 }) },
  };
  patch(t, db.storyboardRun, client.storyboardRun);
  patch(t, db, { $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(client) });
  return state;
}

async function waitingRun(overrides: Json = {}): Promise<Json> {
  return {
    id: "run-1", userId: "owner-1", status: "AWAITING_APPROVAL", approvalPolicy: "MANUAL", durationSec: 15, aspectRatio: "9:16",
    approvedAt: null, approvedById: null, errorCode: null, errorMessage: null, dispatchReservationKey: null, videoBriefId: null, videoJobId: null,
    planningDegradations: [], visualReference: await storedScript(), frames: [frame("f0", 0), frame("f1", 1)], ...overrides,
  };
}

const EDIT = { userId: "owner-1", runId: "run-1", lines: [{ shot: 1, line: 0, text: "Encore du papier?" }] };

async function refused(promise: Promise<unknown>, expected: { code: string; status: number; details?: Json }) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof StoryboardRequestError, String(error));
    assert.deepEqual({ code: error.code, status: error.status, details: error.details }, { details: {}, ...expected });
    return true;
  });
}

test("改台词：存下来的脚本变了，画面和状态不动；画面还在画的时候也能改", async (t) => {
  for (const status of ["AWAITING_APPROVAL", "GENERATING"]) {
    const store = oneRun(t, await waitingRun({ status }));
    const frames = structuredClone(store.row.frames);
    assert.equal(storyboardRunView(store.row as never).canEditLines, true);
    const view = await editStoryboardLines(EDIT);
    assert.equal(view.director?.shots[0]?.line, "Encore du papier?");
    assert.equal(view.status, status);
    assert.deepEqual(store.row.frames, frames);
    assert.equal(store.row.visualReference.openingCandidates, 2, "脚本旁边记的候选张数还在");
  }
});

test("不能改的时候说清楚：不存在、已取消、已选定、已交去出片；说不完的那句指得出来", async (t) => {
  const store = oneRun(t, await waitingRun());
  await refused(editStoryboardLines({ ...EDIT, userId: "someone-else" }), { code: "NOT_FOUND", status: 404 });
  await refused(
    editStoryboardLines({ ...EDIT, lines: [{ shot: 1, line: 0, text: "Encore du plastique qui colle partout, jour après jour après jour?" }] }),
    { code: "VALIDATION_FAILED", status: 400, details: { reason: "LINE_TOO_LONG", shot: 1, line: 0 } },
  );
  for (const [state, code] of [
    [{ status: "CANCELLED" }, "STORYBOARD_CANCELLED"],
    [{ status: "APPROVED", approvedAt: new Date() }, "INVALID_STATE"],
    [{ dispatchReservationKey: "request-1" }, "INVALID_STATE"],
    [{ status: "FAILED" }, "INVALID_STATE"],
  ] as const) {
    store.row = await waitingRun(state);
    assert.equal(storyboardRunView(store.row as never).canEditLines, false);
    await refused(editStoryboardLines(EDIT), { code, status: 409 });
  }
  assert.equal(store.writes, 0);
});

test("改台词撞上别的写入：后到的那一个不生效——选定之后不再变，两个页面的修改不互相盖掉", async (t) => {
  /// 这边刚读完，另一个页面选定了开场画面
  const approvedMeanwhile = oneRun(t, await waitingRun());
  approvedMeanwhile.afterRead = () => Object.assign(approvedMeanwhile.row, { status: "APPROVED", approvedAt: new Date() });
  await refused(editStoryboardLines(EDIT), { code: "STATE_CHANGED", status: 409 });
  assert.equal(approvedMeanwhile.writes, 0);

  /// 这边刚读完，另一个页面改了另一句
  const editedMeanwhile = oneRun(t, await waitingRun());
  editedMeanwhile.afterRead = () => {
    editedMeanwhile.row.visualReference = edited(editedMeanwhile.row.visualReference, [{ shot: 6, line: 0, text: "Trois formats. Commandez le vôtre." }]);
  };
  await refused(editStoryboardLines(EDIT), { code: "STATE_CHANGED", status: 409 });
  assert.match(JSON.stringify(editedMeanwhile.row.visualReference), /Trois formats\. Commandez le vôtre\./u);

  /// 反过来：选定画面的那一下读到的是旧台词，刚改的那一句不能被它写回去
  const approving = oneRun(t, await waitingRun());
  approving.afterRead = () => {
    approving.row.visualReference = edited(approving.row.visualReference, EDIT.lines);
  };
  await refused(approveStoryboard({ userId: "owner-1", runId: "run-1", frameId: "f0" }), { code: "INVALID_STATE", status: 409 });
  assert.equal(approving.row.status, "AWAITING_APPROVAL");
  /// 页面刷新后再选一次就成了，带着新台词
  const view = await approveStoryboard({ userId: "owner-1", runId: "run-1", frameId: "f0" });
  assert.equal(view.status, "APPROVED");
  assert.equal(view.director?.shots[0]?.line, "Encore du papier?");
  assert.equal(view.canEditLines, false);
});

// ---------------------------------------------------------------------------
// 接口
// ---------------------------------------------------------------------------

const call = (handler: ReturnType<typeof createEditLinesPatchHandler>, body: unknown) =>
  handler(
    new NextRequest("http://localhost/api/video-generation/storyboards/run-1", { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body) }),
    { params: Promise.resolve({ id: "run-1" }) },
  );

test("PATCH：只认 { lines }；没登录先挡住；某一句不行时把是哪一句带出去", async () => {
  const seen: unknown[] = [];
  const signedIn = { requireAuth: (async () => ({ ok: true, session: { user: { id: "owner-1" } } })) as never };
  const handler = createEditLinesPatchHandler({
    ...signedIn,
    editStoryboardLines: (async (input: unknown) => {
      seen.push(input);
      return { id: "run-1" };
    }) as never,
  });
  const ok = await call(handler, { lines: EDIT.lines });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, run: { id: "run-1" } });
  assert.deepEqual(seen, [EDIT]);

  for (const body of ["", "not json", {}, { lines: [] }, { lines: [{ shot: 0, line: 0, text: "a" }] }, { lines: [{ shot: 1, line: 0 }] }, { lines: EDIT.lines, status: "APPROVED" }]) {
    const response = await call(handler, body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal((await response.json()).code, "VALIDATION_FAILED");
  }
  assert.equal(seen.length, 1);

  const refusing = createEditLinesPatchHandler({
    ...signedIn,
    editStoryboardLines: (async () => {
      throw new StoryboardRequestError("这句在这个镜头里说不完，请短一点。", "VALIDATION_FAILED", 400, { reason: "LINE_TOO_LONG", shot: 3, line: 0 });
    }) as never,
  });
  const tooLong = await call(refusing, { lines: EDIT.lines });
  assert.equal(tooLong.status, 400);
  assert.deepEqual(await tooLong.json(), {
    ok: false, code: "VALIDATION_FAILED", reason: "LINE_TOO_LONG", shot: 3, line: 0, error: "这句在这个镜头里说不完，请短一点。",
  });

  const signedOut = createEditLinesPatchHandler({
    requireAuth: (async () => ({ ok: false, response: NextResponse.json({ ok: false }, { status: 401 }) })) as never,
    editStoryboardLines: (async () => assert.fail("没登录不能碰到服务层")) as never,
  });
  assert.equal((await call(signedOut, { lines: EDIT.lines })).status, 401);
});
