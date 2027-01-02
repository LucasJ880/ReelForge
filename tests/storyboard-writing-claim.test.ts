process.env.LLM_FORCE_MOCK = "true";

import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { writeDirectorScriptForStoryboard } from "../src/lib/video-generation/director-line";
import {
  __test__ as storyboardTest,
  StoryboardRequestError,
  cancelStoryboardSubmission,
  createStoryboardRun,
} from "../src/lib/video-generation/storyboard-service";
import { STORYBOARD_WRITING_LEASE_MS, claimStoryboardWriting } from "../src/lib/video-generation/storyboard-writing-claim";
import { WRAPS_EN_INPUT, wrapsEnglishDraft } from "./fixtures/director-drafts-canada";

/**
 * 写脚本要一到三分钟，这几分钟里手机断一下网，页面会用同一把幂等键再交一次（2026-12-31）。
 * 这里守：同一次提交只写一份脚本、只占一次名额；两边拿到的是同一轮；写的那一边没成，等的这一边也如实说没成。
 * 还有：这几分钟里商家取消了，就真的停下——以前「取消」只清了页面，服务端照样写完、照样去画两张画面。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function patch(t: TestContext, model: unknown, patches: Row) {
  const target = model as Row;
  const originals = Object.fromEntries(Object.keys(patches).map((key) => [key, target[key]]));
  Object.assign(target, patches);
  t.after(() => Object.assign(target, originals));
}

const uniqueViolation = () => new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });

/** 计数 / 登记表和故事板表，按唯一键与条件更新真的判。`now` 是这张库的钟。 */
function store(t: TestContext) {
  const state = { now: Date.now(), buckets: new Map<string, Row>(), runs: [] as Row[], drawn: 0 };
  const at = ({ bucketKey, windowKey }: Row) => `${bucketKey}@${windowKey}`;
  patch(t, db.rateLimitBucket, {
    create: async ({ data }: { data: Row }) => {
      if (state.buckets.has(at(data))) throw uniqueViolation();
      state.buckets.set(at(data), { ...data, updatedAt: new Date(state.now) });
      return data;
    },
    upsert: async ({ where }: { where: Row }) => {
      const key = at(where.bucketKey_windowKey);
      const count = (state.buckets.get(key)?.count ?? 0) + 1;
      state.buckets.set(key, { count, updatedAt: new Date(state.now) });
      return { count };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const row = state.buckets.get(at(where));
      if (!row || (where.updatedAt && !(row.updatedAt < where.updatedAt.lt))) return { count: 0 };
      const count = typeof data.count === "number" ? data.count : row.count + (data.count.increment ?? -data.count.decrement);
      Object.assign(row, { count, updatedAt: new Date(state.now) });
      return { count: 1 };
    },
    findUnique: async ({ where }: { where: Row }) => state.buckets.get(at(where.bucketKey_windowKey)) ?? null,
    deleteMany: async ({ where }: { where: Row }) => ({ count: state.buckets.delete(at(where)) ? 1 : 0 }),
  });
  patch(t, db.storyboardRun, {
    findUnique: async ({ where }: { where: Row }) =>
      state.runs.find((run) => run.userId === where.userId_idempotencyKey.userId && run.idempotencyKey === where.userId_idempotencyKey.idempotencyKey) ?? null,
    findFirst: async ({ where }: { where: Row }) => state.runs.find((run) => run.id === where.id) ?? null,
    create: async ({ data }: { data: Row }) => {
      if (state.runs.some((run) => run.userId === data.userId && run.idempotencyKey === data.idempotencyKey)) throw uniqueViolation();
      const frames = data.frames.create.map((frame: Row, index: number) => ({ ...frame, id: `f${index}`, status: "QUEUED", submissionState: "NOT_STARTED", externalTaskId: null, outputAsset: null }));
      const run = { ...data, frames, approvedAt: null, errorCode: null };
      state.runs.push(run);
      return run;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const run = state.runs.find((candidate) => candidate.id === where.id && where.status.in.includes(candidate.status));
      if (run) Object.assign(run, data);
      return { count: run ? 1 : 0 };
    },
  });
  /// 出图不在这里测：画面留在排队里，只数去画了几次
  patch(t, db.storyboardFrame, {
    findUnique: async () => {
      state.drawn += 1;
      return null;
    },
    updateMany: async () => ({ count: 2 }),
  });
  patch(t, db, { $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db) });
  patch(t, db.mediaAsset, { findMany: async () => [{ id: "asset-1", url: "https://blob.example/a.jpg", mimeType: "image/jpeg", userId: "owner-1" }] });
  patch(t, db.workspaceBrandPackage, { findMany: async () => [] });
  patch(t, db.workspace, { findUnique: async () => ({ id: "ws-1", name: "Shop", businessProfile: null }) });
  return {
    state,
    slotsTaken: () => [...state.buckets].filter(([key]) => key.startsWith("storyboard-create:")).reduce((sum, [, row]) => sum + row.count, 0),
    writing: () => [...state.buckets.keys()].filter((key) => key.startsWith("storyboard-writing:")).length,
  };
}

const REQUEST = {
  userId: "owner-1",
  idempotencyKey: "key-1",
  prompt: WRAPS_EN_INPUT.description,
  durationSec: 15,
  aspectRatio: "9:16" as const,
  sourceAssetIds: ["asset-1"],
  userInitiated: true,
};

async function writtenScript() {
  const written = await writeDirectorScriptForStoryboard({ ...WRAPS_EN_INPUT, durationSec: 15, jobId: "sb-claim" }, { complete: async () => wrapsEnglishDraft() });
  assert.ok(written.ok);
  return written;
}

/** 写脚本卡在中间，等测试说「写完了 / 没写成」；每等一次（join 的一次等待）叫一声 `onWait`。 */
function slowWriter(t: TestContext, onWait: (waits: number) => void = () => undefined) {
  let finish!: (result: Awaited<ReturnType<typeof writeDirectorScriptForStoryboard>>) => void;
  const result = new Promise<Awaited<ReturnType<typeof writeDirectorScriptForStoryboard>>>((resolve) => { finish = resolve; });
  const calls = { writes: 0, waits: 0, finish };
  storyboardTest.__setRuntimeDependenciesForTests({
    writeDirectorScript: async () => {
      calls.writes += 1;
      return result;
    },
    wait: async () => {
      calls.waits += 1;
      onWait(calls.waits);
      await new Promise((resolve) => setImmediate(resolve));
    },
  });
  t.after(() => storyboardTest.__setRuntimeDependenciesForTests(null));
  return calls;
}

const code = (error: unknown) => (error instanceof StoryboardRequestError ? error.code : `unexpected: ${String(error)}`);
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** 第一次还在写的时候又交了一遍。没建成的那边给出错误码。 */
async function submitTwice(writer: { writes: number }, again: Partial<typeof REQUEST> = {}) {
  const first = createStoryboardRun(REQUEST).catch(code);
  await settle();
  const second = createStoryboardRun({ ...REQUEST, ...again }).catch(code);
  await settle();
  assert.equal(writer.writes, 1, "第二遍不另写一份脚本");
  return [first, second] as const;
}

beforeEach(() => {
  delete process.env.QUOTA_ENFORCE;
});

test("同一次提交交了两遍：只写一份脚本、只占一次名额，两边拿到同一轮；写完登记就清掉", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  const writer = slowWriter(t, (waits) => {
    if (waits === 3) writer.finish(script);
  });
  const [left, right] = await Promise.all(await submitTwice(writer));
  assert.ok(typeof left === "object" && typeof right === "object");
  assert.equal(left.id, right.id);
  assert.ok(writer.waits >= 3);
  assert.equal(books.slotsTaken(), 1);
  assert.equal(books.writing(), 0);
  /// 之后再交同一把键：照旧直接拿回那一轮，不登记、不再写
  assert.equal((await createStoryboardRun(REQUEST)).id, left.id);
  assert.equal(writer.writes, 1);
  /// 另一次提交（另一把键）互不相干
  await createStoryboardRun({ ...REQUEST, idempotencyKey: "key-2" });
  assert.equal(writer.writes, 2);
});

test("那一边没写成：等的这一边也说没写成，不自己再写一遍；登记清掉，商家再点一次照常重写", async (t) => {
  const books = store(t);
  const writer = slowWriter(t, (waits) => {
    if (waits === 2) writer.finish({ ok: false, cause: "model unavailable" });
  });
  assert.deepEqual(await Promise.all(await submitTwice(writer)), ["DIRECTOR_SCRIPT_FAILED", "DIRECTOR_SCRIPT_FAILED"]);
  assert.equal(writer.writes, 1);
  assert.equal(books.writing(), 0);
  assert.equal(books.slotsTaken(), 0);
  await createStoryboardRun(REQUEST).catch(code);
  assert.equal(writer.writes, 2);
});

test("同一把键交来别的内容：等到那一轮出来之后说冲突，不把别人的那一轮当成自己的", async (t) => {
  store(t);
  const script = await writtenScript();
  const writer = slowWriter(t, () => writer.finish(script));
  const [first, second] = await submitTwice(writer, { prompt: "Something else entirely, a ceramic mug." });
  assert.equal(await second, "IDEMPOTENCY_CONFLICT");
  assert.equal(typeof (await first), "object");
});

test("等太久就先放手，说「还在写」，不算失败；写的那一边照常写完", async (t) => {
  store(t);
  const script = await writtenScript();
  const writer = slowWriter(t);
  const first = createStoryboardRun(REQUEST);
  await settle();
  const late = await createStoryboardRun(REQUEST).catch((error: unknown) => error);
  assert.ok(late instanceof StoryboardRequestError);
  assert.deepEqual([late.code, late.status], ["REQUEST_IN_PROGRESS", 409]);
  assert.ok(writer.waits * 2 <= 220, "接口上限 300 秒，等的时间要留余量");
  writer.finish(script);
  assert.equal((await first).status, "GENERATING");
});

test("写到一半进程没了：租约没过不抢，过了就能接过来重写", async (t) => {
  const { state } = store(t);
  const started = new Date(state.now);
  assert.ok(await claimStoryboardWriting("owner-1", "key-1", started));
  assert.equal(await claimStoryboardWriting("owner-1", "key-1", new Date(state.now + STORYBOARD_WRITING_LEASE_MS - 1_000)), null);
  state.now += STORYBOARD_WRITING_LEASE_MS + 1_000;
  const [one, two] = await Promise.all([
    claimStoryboardWriting("owner-1", "key-1", new Date(state.now)),
    claimStoryboardWriting("owner-1", "key-1", new Date(state.now)),
  ]);
  assert.equal([one, two].filter(Boolean).length, 1, "两个一起来接，只有一个接得到");
});

test("脚本还在写就取消：写完之后一张画面都不画，这一轮记成已取消；等在旁边的那一边也当场知道", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  const writer = slowWriter(t);
  const [first, second] = await submitTwice(writer);
  assert.equal(await cancelStoryboardSubmission("someone-else", "key-1"), false, "别人的键停不了我的");
  assert.equal(await cancelStoryboardSubmission("owner-1", "key-1"), true);
  assert.equal(await second, "STORYBOARD_CANCELLED");
  writer.finish(script);
  const view = await first;
  assert.ok(typeof view === "object");
  assert.deepEqual([view.status, view.canCancel, books.state.drawn, books.writing()], ["CANCELLED", false, 0, 0]);
  /// 脚本留着；幂等键让出来了，同样的内容可以马上重新来一轮
  assert.equal(books.state.runs[0]!.visualReference.kind, "director_script");
  assert.notEqual(books.state.runs[0]!.idempotencyKey, "key-1");
  assert.equal((await createStoryboardRun(REQUEST)).status, "GENERATING");
  assert.equal(books.state.drawn, 1);
});

test("取消晚了一步：那一轮刚建好就直接取消它；没有这次提交就说什么也没停", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  slowWriter(t).finish(script);
  assert.equal((await createStoryboardRun(REQUEST)).status, "GENERATING");
  assert.equal(await cancelStoryboardSubmission("owner-1", "key-1"), true);
  assert.equal(books.state.runs[0]!.status, "CANCELLED");
  assert.equal(await cancelStoryboardSubmission("owner-1", "key-1"), false);
});

test("取消的两步中间，那一轮正好写完建好：说了停下就真的停下", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  const writer = slowWriter(t);
  const first = createStoryboardRun(REQUEST);
  await settle();
  /// 取消先记一笔、再看那一轮建好没有；两步之间，写的那一边从头走到尾
  let steps = 0;
  const between = async () => {
    steps += 1;
    if (steps > 1) return;
    writer.finish(script);
    await first;
  };
  const mark = db.rateLimitBucket.updateMany as unknown as (args: Row) => Promise<unknown>;
  const look = db.storyboardRun.findUnique as unknown as (args: Row) => Promise<unknown>;
  patch(t, db.rateLimitBucket, {
    updateMany: async (args: Row) => {
      const result = await mark(args);
      if (args.data.count === 0) await between();
      return result;
    },
  });
  patch(t, db.storyboardRun, {
    findUnique: async (args: Row) => {
      const result = await look(args);
      if (args.select) await between();
      return result;
    },
  });
  assert.equal(await cancelStoryboardSubmission("owner-1", "key-1"), true);
  assert.equal(steps, 2);
  assert.deepEqual([(await first).status, books.state.runs[0]!.status, books.state.drawn], ["CANCELLED", "CANCELLED", 0]);
});

test("登记不上不挡人：照常写；名额用完被拒时登记也清掉", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  const writer = slowWriter(t);
  writer.finish(script);
  const create = db.rateLimitBucket.create;
  patch(t, db.rateLimitBucket, { create: async () => { throw new Error("connection reset"); } });
  assert.equal((await createStoryboardRun(REQUEST)).status, "GENERATING");

  patch(t, db.rateLimitBucket, { create, upsert: async () => ({ count: 501 }) });
  assert.equal(await createStoryboardRun({ ...REQUEST, idempotencyKey: "key-2" }).catch(code), "RATE_LIMITED");
  assert.equal(books.writing(), 0);
});

test("接口自己开的轮次（机器开拍）不登记、不占名额", async (t) => {
  const books = store(t);
  const script = await writtenScript();
  const writer = slowWriter(t);
  writer.finish(script);
  await createStoryboardRun({ ...REQUEST, userInitiated: undefined, approvalPolicy: "AUTO" });
  assert.equal(books.state.buckets.size, 0);
});
