import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import type { Session } from "next-auth";
import {
  hashMachineVideoRequest,
  machineVideoCreateRequestSchema,
  machineVideoTaskViewSchema,
  type MachineVideoTaskView,
} from "../src/lib/contracts/machine-video-api";
import {
  isoWeekWindowKey,
  machineAutoDispatchIdempotencyKey,
  machineAutoStoryboardIdempotencyKey,
  parseMachineAutoStartWeeklyLimit,
} from "../src/lib/machine-video-auto-start";
import {
  MACHINE_CALLBACK_RETRY_MINUTES,
  buildMachineCallbackPayload,
  deliverMachineCallback,
  machineCallbackDeliveryId,
  nextMachineCallbackAttemptAt,
  readMachineCallbackConfig,
  signMachineCallback,
} from "../src/lib/machine-video-callback";
import {
  createMachineVideoTaskWithStore,
  type MachineVideoAutomationSeed,
  type MachineVideoTaskRecord,
  type MachineVideoTaskStore,
} from "../src/lib/services/machine-video-task-service";
import { projectMachineVideoTask } from "../src/lib/services/machine-video-task-status";
import {
  advanceMachineVideoAutomations,
  cancelMachineVideoTaskWithDeps,
  type MachineAutomationDeps,
  type MachineAutomationRecord,
  type MachineAutomationTask,
  type MachineAutomationUpdate,
  type MachineCancelDeps,
} from "../src/lib/services/machine-video-automation-service";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { filmRequest } from "../src/lib/create/creation-request";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import { unifiedVideoGenerationRequestSchema } from "../src/lib/schemas/unified-input";
import { StoryboardRequestError } from "../src/lib/video-generation/storyboard-service";
import { createMachineVideoTaskCancelHandler } from "../src/app/api/machine/video-tasks/[id]/cancel/route";
import { GET as cronGet } from "../src/app/api/cron/machine-video-auto/route";

const USER_ID = "user_owner_1";
const TOKEN = "machine-video-token-not-cron";

const legacy = {
  prompt: "三十秒内讲清这款窗帘怎么一键遮光，开头先给刺眼阳光。",
  voiceoverScript: "早上阳光太刺眼。按一下，窗帘自己合上。",
  durationSec: 15 as const,
  aspectRatio: "9:16" as const,
  assetIds: [] as string[],
};

function withEnv<T>(values: Record<string, string | undefined>, run: () => Promise<T> | T): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return Promise.resolve()
    .then(run)
    .finally(() => {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });
}

// ---------------------------------------------------------------------------
// 契约
// ---------------------------------------------------------------------------

test("契约：不带 autoStart 解析成 false，老请求的幂等哈希逐字节不变", () => {
  const parsed = machineVideoCreateRequestSchema.parse(legacy);
  assert.equal(parsed.autoStart, false);
  assert.equal(parsed.styleTemplateId, undefined);

  /// 改动之前的哈希算法原样写在这里：老键回放必须和它一致
  const before = createHash("sha256")
    .update(JSON.stringify({
      prompt: legacy.prompt.trim(),
      voiceoverScript: legacy.voiceoverScript.trim(),
      durationSec: 15,
      aspectRatio: "9:16",
      assetIds: [],
    }))
    .digest("hex");
  assert.equal(hashMachineVideoRequest(legacy), before);
  assert.equal(hashMachineVideoRequest(parsed), before, "autoStart:false 不进哈希");
  assert.equal(hashMachineVideoRequest({ ...parsed, styleTemplateId: "tpl_ecommerce_fmcg" }), before, "风格只在 autoStart 时算");

  const auto = hashMachineVideoRequest({ ...legacy, autoStart: true });
  assert.notEqual(auto, before);
  assert.notEqual(auto, hashMachineVideoRequest({ ...legacy, autoStart: true, styleTemplateId: "tpl_ecommerce_fmcg" }));
  assert.throws(() => machineVideoCreateRequestSchema.parse({ ...legacy, styleTemplateId: "x".repeat(61) }));
});

test("契约：自动阶段只属于机器开拍任务，机器开拍不会停在待确认", () => {
  const base = {
    ok: true,
    taskId: "c1234567890",
    briefId: null,
    started: false,
    deliverableUrl: null,
    failure: null,
    confirmationPath: "/app/create?machineTask=c1234567890",
  };
  assert.equal(
    machineVideoTaskViewSchema.safeParse({ ...base, autoStart: false, status: "queued", stage: "auto_pending" }).success,
    false,
  );
  assert.equal(
    machineVideoTaskViewSchema.safeParse({ ...base, autoStart: true, status: "awaiting_confirmation", stage: "needs_storyboard" }).success,
    false,
  );
  assert.equal(
    machineVideoTaskViewSchema.safeParse({ ...base, autoStart: true, status: "queued", stage: "auto_pending" }).success,
    true,
  );
});

// ---------------------------------------------------------------------------
// 每周名额与建任务
// ---------------------------------------------------------------------------

function memoryStore(options: { ownedAssetIds?: string[]; failInsert?: boolean } = {}) {
  const tasks = new Map<string, MachineVideoTaskRecord>();
  const automations = new Map<string, MachineVideoAutomationSeed>();
  const buckets = new Map<string, number>();
  let sequence = 0;
  const owned = new Set(options.ownedAssetIds ?? ["asset_ok", "asset_two"]);
  const store: MachineVideoTaskStore = {
    async findUser(userId) {
      return userId === USER_ID ? { id: USER_ID, email: "owner@example.com", disabledAt: null } : null;
    },
    async findByIdempotency(userId, key) {
      return [...tasks.values()].find((task) => task.userId === userId && task.idempotencyKey === key) ?? null;
    },
    async insert(record, automation) {
      if (options.failInsert) throw new Error("db down");
      if ([...tasks.values()].some((task) => task.idempotencyKey === record.idempotencyKey)) {
        throw new Error("MACHINE_VIDEO_TASK_CONFLICT");
      }
      const saved = { ...record, id: `c${String(++sequence).padStart(24, "0")}` };
      tasks.set(saved.id, saved);
      if (automation) automations.set(saved.id, automation);
      return saved;
    },
    async findOwnedImageIds(_userId, assetIds) {
      return assetIds.filter((id) => owned.has(id));
    },
    async takeWeeklySlot(bucketKey, windowKey, limit) {
      const key = `${bucketKey}|${windowKey}`;
      const next = (buckets.get(key) ?? 0) + 1;
      if (next > limit) return false;
      buckets.set(key, next);
      return true;
    },
    async releaseWeeklySlot(bucketKey, windowKey) {
      const key = `${bucketKey}|${windowKey}`;
      buckets.set(key, Math.max(0, (buckets.get(key) ?? 0) - 1));
    },
  };
  const used = () => [...buckets.values()].reduce((sum, value) => sum + value, 0);
  return { store, tasks, automations, used };
}

const autoCopy = { ...legacy, assetIds: ["asset_ok"], autoStart: true, styleTemplateId: null };
const NOW = new Date("2026-11-30T10:00:00.000Z");

function rejectsWith(status: number, code: string) {
  return (error: unknown) => {
    const typed = error as { status?: number; body?: { code?: string; retryable?: boolean; error?: string } };
    assert.equal(typed.status, status);
    assert.equal(typed.body?.code, code);
    return true;
  };
}

test("每周名额：没配 / 0 / 不合法都等于不开放（403），一条任务都不建", async () => {
  for (const value of [undefined, "0", "-1", "abc", "1.5"]) {
    await withEnv({ MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT: value }, async () => {
      const { store, tasks, used } = memoryStore();
      await assert.rejects(
        () => createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "k", request: autoCopy, now: NOW }),
        rejectsWith(403, "FORBIDDEN"),
      );
      assert.equal(tasks.size, 0);
      assert.equal(used(), 0);
    });
  }
  assert.equal(parseMachineAutoStartWeeklyLimit(" 7 "), 7);
});

test("每周名额：未满建任务和自动化行；满了 429 不建；回放不占；写库失败把名额还回去", async () => {
  await withEnv({ MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT: "2" }, async () => {
    const { store, tasks, automations, used } = memoryStore();
    const first = await createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "a", request: autoCopy, now: NOW });
    assert.equal(first.httpStatus, 201);
    assert.equal(first.view.autoStart, true);
    assert.equal(first.view.status, "queued");
    assert.equal(first.view.stage, "auto_pending");
    assert.equal(first.view.started, false);
    assert.deepEqual(automations.get(first.view.taskId), { styleTemplateId: null, weeklyWindowKey: "2026-W49" });

    const replay = await createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "a", request: autoCopy, now: NOW });
    assert.equal(replay.replayed, true);
    assert.equal(replay.view.autoStart, true);
    assert.equal(used(), 1, "同键回放不占名额");

    /// 同一个键不带 autoStart：参数不同，冲突
    await assert.rejects(
      () => createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "a", request: { ...legacy, assetIds: ["asset_ok"] }, now: NOW }),
      rejectsWith(409, "IDEMPOTENCY_CONFLICT"),
    );

    await createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "b", request: autoCopy, now: NOW });
    await assert.rejects(
      () => createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "c", request: autoCopy, now: NOW }),
      (error: unknown) => {
        const typed = error as { status: number; body: { code: string; retryable: boolean; action: string; error: string } };
        assert.equal(typed.status, 429);
        assert.equal(typed.body.code, "RATE_LIMITED");
        assert.equal(typed.body.retryable, true);
        assert.equal(typed.body.action, "retry");
        assert.match(typed.body.error, /每周最多 2 条/);
        assert.match(typed.body.error, /下周/);
        return true;
      },
    );
    assert.equal(tasks.size, 2);
    assert.equal(used(), 2);

    /// 下一周重新计数
    const nextWeek = await createMachineVideoTaskWithStore(store, {
      userId: USER_ID,
      idempotencyKey: "d",
      request: autoCopy,
      now: new Date("2026-12-07T00:00:01.000Z"),
    });
    assert.equal(nextWeek.httpStatus, 201);

    /// 普通任务完全不碰名额
    const plain = await createMachineVideoTaskWithStore(store, { userId: USER_ID, idempotencyKey: "plain", request: legacy, now: NOW });
    assert.equal(plain.view.autoStart, false);
    assert.equal(plain.view.status, "awaiting_confirmation");
  });

  await withEnv({ MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT: "2" }, async () => {
    const broken = memoryStore({ failInsert: true });
    await assert.rejects(() =>
      createMachineVideoTaskWithStore(broken.store, { userId: USER_ID, idempotencyKey: "x", request: autoCopy, now: NOW }),
    );
    assert.equal(broken.used(), 0, "没建成的任务不占名额");
  });
});

test("机器开拍：时长、商品图、风格在建任务前就说清楚（400）", async () => {
  await withEnv({ MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT: "5" }, async () => {
    const { store, tasks, used } = memoryStore();
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ durationSec: 60 }, /15 秒和 30 秒/],
      [{ assetIds: [] }, /商品实拍图/],
      [{ styleTemplateId: "tpl_no_such_style" }, /styleTemplateId/],
    ];
    for (const [patch, message] of cases) {
      await assert.rejects(
        () => createMachineVideoTaskWithStore(store, {
          userId: USER_ID,
          idempotencyKey: `bad-${JSON.stringify(patch)}`,
          request: { ...autoCopy, ...patch } as typeof autoCopy,
          now: NOW,
        }),
        (error: unknown) => {
          const typed = error as { status: number; body: { code: string; error: string } };
          assert.equal(typed.status, 400);
          assert.equal(typed.body.code, "VALIDATION_FAILED");
          assert.match(typed.body.error, message);
          return true;
        },
      );
    }
    assert.equal(tasks.size, 0);
    assert.equal(used(), 0);
    const styled = await createMachineVideoTaskWithStore(store, {
      userId: USER_ID,
      idempotencyKey: "styled",
      request: { ...autoCopy, durationSec: 30, styleTemplateId: "tpl_pain_solution" },
      now: NOW,
    });
    assert.equal(styled.httpStatus, 201);
  });
  assert.equal(isoWeekWindowKey(new Date("2027-01-01T00:00:00Z")), "2026-W53");
  assert.equal(isoWeekWindowKey(new Date("2026-11-30T00:00:00Z")), "2026-W49");
  assert.equal(isoWeekWindowKey(new Date("2026-11-29T23:59:59Z")), "2026-W48");
});

// ---------------------------------------------------------------------------
// 派发请求体
// ---------------------------------------------------------------------------

test("派发请求体：和创作台缺省设置同一个形状，稳定、能过派发的校验", () => {
  const task = {
    prompt: "  三十秒内讲清这款窗帘怎么一键遮光。 ",
    voiceoverScript: "早上阳光太刺眼。",
    durationSec: 30,
    aspectRatio: "9:16",
    assetIds: ["asset_ok", "asset_two", "asset_ok"],
    styleTemplateId: "tpl_pain_solution",
  };
  const request = buildMachineDispatchRequest(task);
  assert.deepEqual(request, {
    userType: "platform",
    rawPrompt: "三十秒内讲清这款窗帘怎么一键遮光。",
    attachments: [
      {
        assetId: "asset_ok",
        inferredRole: "product_image",
        roleConfidence: 1,
        fileName: "product-image-1",
        durationSeconds: null,
        userAssignedRole: "product_image",
        suggestedUse: "已从视频任务载入。",
        warnings: [],
      },
      {
        assetId: "asset_two",
        inferredRole: "product_image",
        roleConfidence: 1,
        fileName: "product-image-2",
        durationSeconds: null,
        userAssignedRole: "product_image",
        suggestedUse: "已从视频任务载入。",
        warnings: [],
      },
    ],
    selectedDuration: 30,
    selectedAspectRatio: "9:16",
    selectedBrandEndingMode: "none",
    cta: null,
    platform: null,
    brandKit: null,
    language: "zh-CN",
    styleTemplateId: "tpl_pain_solution",
    audio: {
      voiceover: { enabled: true, voiceId: "warm-confident", language: "zh-CN", script: "早上阳光太刺眼。" },
      bgm: { trackId: "none", volume: 0 },
    },
    captions: { enabled: true, style: "word_by_word", language: "zh-CN", position: "bottom", exportSrt: true },
  });
  assert.equal(JSON.stringify(buildMachineDispatchRequest(task)), JSON.stringify(request), "同一任务逐字节相同");
  assert.equal(unifiedVideoGenerationRequestSchema.safeParse(request).success, true);
  assert.equal("signoff" in request, false);
  assert.equal("cornerLogo" in request, false);

  const english = buildMachineDispatchRequest({ ...task, prompt: "Show how this curtain blocks the sun.", voiceoverScript: null, styleTemplateId: null });
  assert.equal(english.language, "en-US");
  assert.equal(english.styleTemplateId, null);
  assert.deepEqual(english.audio?.voiceover, { enabled: false, voiceId: "warm-confident", language: "en-US", script: "" });
  assert.throws(() => buildMachineDispatchRequest({ ...task, durationSec: 60 }));

  /// 和商家在创作页一项设置都不改、填同样内容提交的请求逐项相同（素材除外：页面带的是传好的照片）
  const fromCreatePage = filmRequest(
    {
      prompt: task.prompt,
      photos: [],
      options: { ...DEFAULT_CREATE_OPTIONS, durationSec: 30, styleTemplateId: task.styleTemplateId, voiceoverScript: task.voiceoverScript },
      spokenLanguage: "zh-CN",
    },
    { hasLogo: false, endCardPackage: null },
  );
  assert.deepEqual({ ...request, attachments: [] }, fromCreatePage);
});

// ---------------------------------------------------------------------------
// 驱动器
// ---------------------------------------------------------------------------

const TASK_ID = "ctask0000000000000000001";

function actor(): Session {
  return {
    user: { id: USER_ID, email: "owner@example.com", role: "CUSTOMER", userType: "BUSINESS" },
    expires: new Date(Date.now() + 60_000).toISOString(),
  };
}

interface Harness {
  deps: MachineAutomationDeps;
  row: MachineAutomationRecord;
  task: MachineAutomationTask;
  calls: {
    createStoryboard: Array<Parameters<MachineAutomationDeps["createStoryboard"]>[0]>;
    dispatch: Array<{ idempotencyKey: string; body: unknown }>;
    released: number;
    cancelledRuns: string[];
    callbacks: Array<{ status: string; deliveryId: string }>;
  };
  storyboard: { status: string; videoBriefId: string | null } | null;
  clock: { now: Date };
  createStoryboardImpl: () => Promise<{ id: string }>;
  dispatchImpl: () => Promise<{ status: number; body: unknown }>;
  userOk: boolean;
  view: MachineVideoTaskView | null;
  callbackOk: boolean;
  callbacksEnabled: boolean;
  onCreateStoryboard?: () => void;
}

function harness(initial: Partial<MachineAutomationRecord> = {}): Harness {
  const h = {} as Harness;
  h.clock = { now: new Date("2026-11-30T10:00:00.000Z") };
  h.row = {
    id: "auto_1",
    taskId: TASK_ID,
    userId: USER_ID,
    state: "QUEUED",
    styleTemplateId: null,
    attempts: 0,
    nextAttemptAt: null,
    leaseUntil: null,
    weeklyWindowKey: "2026-W49",
    weeklySlotReleased: false,
    callbackState: null,
    callbackAttempts: 0,
    callbackNextAt: null,
    callbackLastStatus: null,
    createdAt: new Date("2026-11-30T09:59:00.000Z"),
    ...initial,
  };
  h.task = {
    id: TASK_ID,
    userId: USER_ID,
    idempotencyKey: "bot-key",
    prompt: legacy.prompt,
    voiceoverScript: legacy.voiceoverScript,
    durationSec: 15,
    aspectRatio: "9:16",
    assetIds: ["asset_ok"],
    storyboardRunId: null,
  };
  h.calls = { createStoryboard: [], dispatch: [], released: 0, cancelledRuns: [], callbacks: [] };
  h.storyboard = null;
  h.userOk = true;
  h.view = null;
  h.callbackOk = true;
  h.callbacksEnabled = false;
  h.createStoryboardImpl = async () => {
    h.storyboard = { status: "GENERATING", videoBriefId: null };
    return { id: "run_1" };
  };
  h.dispatchImpl = async () => {
    if (h.storyboard) h.storyboard.videoBriefId = "brief_1";
    return { status: 200, body: { ok: true, briefId: "brief_1" } };
  };
  const apply = (data: MachineAutomationUpdate) => {
    Object.assign(h.row, data);
  };
  h.deps = {
    now: () => h.clock.now,
    async listDue({ now, includeCallbacks }) {
      const leaseFree = !h.row.leaseUntil || h.row.leaseUntil < now;
      const active = ["QUEUED", "STORYBOARD", "DISPATCHING"].includes(h.row.state)
        && (!h.row.nextAttemptAt || h.row.nextAttemptAt <= now);
      const callback = includeCallbacks
        && ["DISPATCHED", "FAILED", "CANCELLED"].includes(h.row.state)
        && (h.row.callbackState === null || h.row.callbackState === "PENDING")
        && (!h.row.callbackNextAt || h.row.callbackNextAt <= now);
      return leaseFree && (active || callback) ? [{ ...h.row }] : [];
    },
    async claim(id, expectedState, now, leaseUntil) {
      if (id !== h.row.id || h.row.state !== expectedState) return false;
      if (h.row.leaseUntil && h.row.leaseUntil >= now) return false;
      h.row.leaseUntil = leaseUntil;
      return true;
    },
    async update(id, expectedState, data) {
      if (id !== h.row.id || h.row.state !== expectedState) return false;
      apply(data);
      return true;
    },
    async readState() {
      return h.row.state;
    },
    async readTask() {
      return { ...h.task };
    },
    async checkUser() {
      return h.userOk ? { ok: true, actor: actor() } : { ok: false };
    },
    async createStoryboard(input) {
      h.calls.createStoryboard.push(input);
      h.onCreateStoryboard?.();
      return h.createStoryboardImpl();
    },
    async attachStoryboard({ storyboardRunId }) {
      h.task.storyboardRunId = storyboardRunId;
    },
    async readStoryboardStatus() {
      return h.storyboard ? { ...h.storyboard } : null;
    },
    /// 重画与真派发的那几条在 machine-video-driver.test.ts
    async redrawOpeningFrame() {
      return false;
    },
    async cancelStoryboard(runId) {
      h.calls.cancelledRuns.push(runId);
      if (h.storyboard) h.storyboard.status = "CANCELLED";
    },
    async dispatch({ idempotencyKey, body }) {
      h.calls.dispatch.push({ idempotencyKey, body });
      return h.dispatchImpl();
    },
    async releaseWeeklySlot() {
      h.calls.released += 1;
    },
    async readView() {
      return h.view;
    },
    callbackConfig: () => (h.callbacksEnabled ? { url: "https://bot.example/hook", secret: "callback-secret-123456" } : null),
    async deliverCallback({ payload }) {
      h.calls.callbacks.push({ status: payload.status, deliveryId: machineCallbackDeliveryId(payload.taskId, payload.status) });
      return { delivered: h.callbackOk, httpStatus: h.callbackOk ? 204 : 500 };
    },
  };
  return h;
}

async function tick(h: Harness, deadlineOffsetMs = 280_000) {
  return advanceMachineVideoAutomations({ deadlineMs: h.clock.now.getTime() + deadlineOffsetMs }, h.deps);
}

function advance(h: Harness, ms: number) {
  h.clock.now = new Date(h.clock.now.getTime() + ms);
}

test("驱动器：排队 → 故事板 → 派发，幂等键只由任务 id 决定", async () => {
  const h = harness({ styleTemplateId: "tpl_pain_solution" });
  await tick(h);
  assert.equal(h.row.state, "STORYBOARD");
  assert.equal(h.row.leaseUntil, null);
  assert.equal(h.calls.createStoryboard.length, 1);
  assert.deepEqual(h.calls.createStoryboard[0], {
    userId: USER_ID,
    idempotencyKey: machineAutoStoryboardIdempotencyKey(TASK_ID),
    prompt: legacy.prompt,
    durationSec: 15,
    aspectRatio: "9:16",
    sourceAssetIds: ["asset_ok"],
    voiceoverScript: legacy.voiceoverScript,
    styleTemplateId: "tpl_pain_solution",
  });
  assert.equal(h.task.storyboardRunId, "run_1");

  /// 开场画面还在出：等着，不派发
  advance(h, 31_000);
  await tick(h);
  assert.equal(h.row.state, "STORYBOARD");
  assert.equal(h.calls.dispatch.length, 0);

  h.storyboard = { status: "APPROVED", videoBriefId: null };
  advance(h, 31_000);
  await tick(h);
  assert.equal(h.row.state, "DISPATCHED");
  assert.equal(h.calls.dispatch.length, 1);
  assert.equal(h.calls.dispatch[0].idempotencyKey, machineAutoDispatchIdempotencyKey(TASK_ID));
  assert.equal(h.calls.dispatch[0].idempotencyKey, `machine-auto-dispatch:${TASK_ID}`);
  const body = h.calls.dispatch[0].body as { request: { styleTemplateId: string }; storyboardRunId: string };
  assert.equal(body.storyboardRunId, "run_1");
  assert.equal(body.request.styleTemplateId, "tpl_pain_solution");
  assert.equal(h.calls.released, 0, "建过故事板就不退名额");

  /// 回调没配：DISPATCHED 之后驱动器不再碰它
  advance(h, 60_000);
  const idle = await tick(h);
  assert.equal(idle.outcome, "idle");
});

test("驱动器：租约在手时另一轮不处理；每轮只开一条新故事板；时间不够不开", async () => {
  const h = harness();
  h.row.leaseUntil = new Date(h.clock.now.getTime() + 60_000);
  await tick(h);
  assert.equal(h.calls.createStoryboard.length, 0);

  h.row.leaseUntil = null;
  /// 两轮重叠：第二轮在第一轮写脚本时认领，拿不到
  let second: Promise<unknown> | null = null;
  h.onCreateStoryboard = () => {
    second = tick(h);
  };
  await tick(h);
  await second;
  assert.equal(h.calls.createStoryboard.length, 1);

  const late = harness();
  await tick(late, 200_000);
  assert.equal(late.calls.createStoryboard.length, 0, "剩余时间不够写脚本就留给下一轮");
  assert.equal(late.row.state, "QUEUED");
});

test("驱动器：账号不能开拍 → FAILED，名额只退一次", async () => {
  const h = harness();
  h.userOk = false;
  await tick(h);
  assert.equal(h.row.state, "FAILED");
  assert.equal(h.row.weeklySlotReleased, true);
  assert.equal(h.calls.released, 1);
  const view = projectMachineVideoTask({
    taskId: TASK_ID,
    viewerUserId: USER_ID,
    storyboard: null,
    brief: null,
    finalVideo: null,
    jobs: [],
    automation: {
      state: h.row.state,
      failureCode: (h.row as unknown as Record<string, string>).failureCode,
      failureMessage: (h.row as unknown as Record<string, string>).failureMessage,
      failureRetryable: (h.row as unknown as Record<string, boolean>).failureRetryable,
      failureAction: (h.row as unknown as Record<string, string>).failureAction,
    },
  });
  assert.equal(view.status, "failed");
  assert.equal(view.stage, "auto_failed");
  assert.equal(view.failure?.code, "FORBIDDEN");
  await tick(h);
  assert.equal(h.calls.released, 1);
});

test("驱动器：写脚本失败可重试，最多 3 次后 FAILED；校验错误立刻 FAILED", async () => {
  const h = harness();
  h.createStoryboardImpl = async () => {
    throw new StoryboardRequestError("AI 这次没能写出镜头脚本", "DIRECTOR_SCRIPT_FAILED", 503);
  };
  for (let index = 0; index < 6; index += 1) {
    await tick(h);
    advance(h, 31 * 60_000);
  }
  assert.equal(h.calls.createStoryboard.length, 3);
  assert.equal(h.row.state, "FAILED");
  const row = h.row as unknown as Record<string, unknown>;
  assert.equal(row.failureCode, "SERVICE_UNAVAILABLE");
  assert.equal(row.failureRetryable, true);
  assert.equal(h.calls.released, 1);
  assert.equal(new Set(h.calls.createStoryboard.map((call) => call.idempotencyKey)).size, 1, "重试用同一个键");

  const invalid = harness();
  invalid.createStoryboardImpl = async () => {
    throw new StoryboardRequestError("故事板只接受图片素材。", "VALIDATION_FAILED");
  };
  await tick(invalid);
  assert.equal(invalid.row.state, "FAILED");
  assert.equal((invalid.row as unknown as Record<string, unknown>).failureCode, "VALIDATION_FAILED");
  assert.equal((invalid.row as unknown as Record<string, unknown>).failureMessage, "故事板只接受图片素材。");
  assert.equal(invalid.calls.createStoryboard.length, 1);
});

test("驱动器：故事板失败 / 被取消分别落 FAILED / CANCELLED，不派发", async () => {
  const failed = harness({ state: "STORYBOARD" });
  failed.task.storyboardRunId = "run_1";
  failed.storyboard = { status: "FAILED", videoBriefId: null };
  await tick(failed);
  assert.equal(failed.row.state, "FAILED");
  assert.equal((failed.row as unknown as Record<string, unknown>).failureCode, "QUALITY_BLOCKED");
  assert.equal(failed.calls.dispatch.length, 0);

  const cancelled = harness({ state: "STORYBOARD" });
  cancelled.task.storyboardRunId = "run_1";
  cancelled.storyboard = { status: "CANCELLED", videoBriefId: null };
  await tick(cancelled);
  assert.equal(cancelled.row.state, "CANCELLED");
  assert.equal(cancelled.calls.dispatch.length, 0);
});

test("驱动器：供应商可能已接单（ACK_UNKNOWN）永不重试", async () => {
  const h = harness({ state: "DISPATCHING" });
  h.task.storyboardRunId = "run_1";
  h.storyboard = { status: "APPROVED", videoBriefId: null };
  h.dispatchImpl = async () => ({
    status: 409,
    body: { ok: false, code: "SUBMISSION_ACK_UNKNOWN", error: "生成服务可能已接收任务。", retryable: false, action: "contact_support" },
  });
  for (let index = 0; index < 5; index += 1) {
    await tick(h);
    advance(h, 2 * 60 * 60_000);
  }
  assert.equal(h.calls.dispatch.length, 1);
  assert.equal(h.row.state, "FAILED");
  assert.equal((h.row as unknown as Record<string, unknown>).failureCode, "SUBMISSION_ACK_UNKNOWN");
});

test("驱动器：可重试的派发失败有上限；处理中按状态未知收尾；额度不足直接失败", async () => {
  const busy = harness({ state: "DISPATCHING" });
  busy.task.storyboardRunId = "run_1";
  busy.storyboard = { status: "APPROVED", videoBriefId: null };
  busy.dispatchImpl = async () => ({
    status: 503,
    body: { ok: false, code: "SERVICE_UNAVAILABLE", error: "视频生成服务暂时不可用", retryable: true, action: "wait" },
  });
  for (let index = 0; index < 10; index += 1) {
    await tick(busy);
    advance(busy, 2 * 60 * 60_000);
  }
  assert.equal(busy.calls.dispatch.length, 5);
  assert.equal(new Set(busy.calls.dispatch.map((call) => call.idempotencyKey)).size, 1);
  assert.equal(busy.row.state, "FAILED");
  assert.equal((busy.row as unknown as Record<string, unknown>).failureCode, "SERVICE_UNAVAILABLE");

  const inProgress = harness({ state: "DISPATCHING" });
  inProgress.task.storyboardRunId = "run_1";
  inProgress.storyboard = { status: "APPROVED", videoBriefId: null };
  inProgress.dispatchImpl = async () => ({
    status: 409,
    body: { ok: false, code: "REQUEST_IN_PROGRESS", error: "处理中", retryable: false, action: "refresh_status" },
  });
  for (let index = 0; index < 10; index += 1) {
    await tick(inProgress);
    advance(inProgress, 2 * 60 * 60_000);
  }
  assert.equal(inProgress.calls.dispatch.length, 5);
  assert.equal((inProgress.row as unknown as Record<string, unknown>).failureCode, "SUBMISSION_ACK_UNKNOWN");

  const quota = harness({ state: "DISPATCHING" });
  quota.task.storyboardRunId = "run_1";
  quota.storyboard = { status: "APPROVED", videoBriefId: null };
  quota.dispatchImpl = async () => ({
    status: 429,
    body: { ok: false, code: "QUOTA_EXCEEDED", error: "本月视频额度已用完。", retryable: false, action: "view_usage", used: 3, limit: 3 },
  });
  await tick(quota);
  assert.equal(quota.calls.dispatch.length, 1);
  assert.equal(quota.row.state, "FAILED");
  assert.equal((quota.row as unknown as Record<string, unknown>).failureMessage, "本月视频额度已用完。");
});

test("驱动器：写脚本期间任务被取消，不会被救活，刚建的故事板一起停掉", async () => {
  const h = harness();
  h.onCreateStoryboard = () => {
    h.row.state = "CANCELLED";
  };
  await tick(h);
  assert.equal(h.row.state, "CANCELLED");
  assert.deepEqual(h.calls.cancelledRuns, ["run_1"]);
  advance(h, 60_000);
  await tick(h);
  assert.equal(h.row.state, "CANCELLED");
  assert.equal(h.calls.dispatch.length, 0);
});

// ---------------------------------------------------------------------------
// 投影
// ---------------------------------------------------------------------------

test("投影：机器开拍各阶段；合成好的成片就是可交付，封装地址优先；普通任务不变", () => {
  const base = { taskId: TASK_ID, viewerUserId: USER_ID, brief: null, finalVideo: null, jobs: [] };
  assert.equal(projectMachineVideoTask({ ...base, storyboard: null, automation: { state: "QUEUED" } }).stage, "auto_pending");
  const generating = projectMachineVideoTask({ ...base, storyboard: { status: "GENERATING" }, automation: { state: "STORYBOARD" } });
  assert.deepEqual([generating.status, generating.stage, generating.started, generating.briefId], ["queued", "storyboard_generating", false, null]);
  assert.equal(
    projectMachineVideoTask({ ...base, storyboard: { status: "APPROVED" }, automation: { state: "DISPATCHING" } }).stage,
    "storyboard_approved",
  );
  const cancelled = projectMachineVideoTask({ ...base, storyboard: null, automation: { state: "CANCELLED" } });
  assert.deepEqual([cancelled.status, cancelled.stage], ["cancelled", "auto_cancelled"]);
  const redrawing = projectMachineVideoTask({ ...base, storyboard: { status: "FAILED" }, automation: { state: "STORYBOARD" } });
  assert.deepEqual(
    [redrawing.status, redrawing.stage, redrawing.failure],
    ["queued", "storyboard_generating", null],
    "开场画面没等到结果时会自动重画一次：这一分钟里报失败，机器人会以为没戏了、再建一个任务",
  );
  const badStored = projectMachineVideoTask({
    ...base,
    storyboard: null,
    automation: { state: "FAILED", failureCode: "FORBIDDEN", failureMessage: "x", failureRetryable: true, failureAction: "retry" },
  });
  assert.equal(badStored.failure?.code, "INTERNAL_ERROR", "存的恢复语义不合法就退回联系支持");
  assert.equal(badStored.failure?.retryable, false);

  const brief = {
    id: "brief_1",
    ownerUserId: USER_ID,
    status: "RENDER_SUCCEEDED",
    brandedVideoUrl: null,
    brandedAt: null,
    takedownAt: null,
    finalVideoUrl: null,
  };
  const stopped = projectMachineVideoTask({
    ...base,
    storyboard: { status: "APPROVED" },
    brief: { ...brief, status: "RENDER_FAILED" },
    jobs: [{ status: "CANCELLED", submissionState: "ACCEPTED", submissionErrorClass: "customer_cancelled" }],
    automation: { state: "DISPATCHED" },
  });
  assert.deepEqual([stopped.status, stopped.failure], ["cancelled", null], "拍到一半取消的是「已取消」，不是「失败、可以重试」");
  /// 合成那条路会把 brief 标成 RENDER_FAILED：以前回「视频生成失败、可以重试」，机器人会再建一个任务、从头拍一遍
  for (const status of ["RENDER_FAILED", "RENDERING"]) {
    const uncut = projectMachineVideoTask({
      ...base,
      storyboard: { status: "APPROVED" },
      brief: { ...brief, status },
      finalVideo: { status: "FAILED", stitchedVideoUrl: null },
      jobs: [{ status: "SUCCEEDED", outputVideoUrl: "https://provider.example/raw.mp4" }],
      automation: { state: "DISPATCHED" },
    });
    assert.deepEqual([uncut.status, uncut.failure?.retryable, uncut.failure?.action], ["failed", false, "contact_support"], status);
    assert.match(uncut.failure?.message ?? "", /画面已经拍好/);
  }
  const ready = projectMachineVideoTask({
    ...base,
    storyboard: { status: "APPROVED" },
    brief,
    finalVideo: { status: "READY", stitchedVideoUrl: "https://cdn.example/final.mp4" },
    jobs: [{ status: "SUCCEEDED", outputVideoUrl: "https://provider.example/raw.mp4" }],
    automation: { state: "DISPATCHED" },
  });
  assert.deepEqual([ready.status, ready.deliverableUrl, ready.autoStart, ready.started], [
    "deliverable",
    "https://cdn.example/final.mp4",
    true,
    true,
  ]);
  assert.equal(ready.confirmationPath, `/app/create?machineTask=${TASK_ID}`);

  const stitching = projectMachineVideoTask({
    ...base,
    storyboard: { status: "APPROVED" },
    brief,
    finalVideo: { status: "STITCHING", stitchedVideoUrl: null },
    jobs: [{ status: "SUCCEEDED" }],
    automation: { state: "DISPATCHED" },
  });
  assert.equal(stitching.status, "processing_output");

  const branded = projectMachineVideoTask({
    ...base,
    storyboard: { status: "APPROVED" },
    brief: { ...brief, brandedVideoUrl: "https://cdn.example/branded.mp4", brandedAt: new Date() },
    finalVideo: { status: "READY", stitchedVideoUrl: "https://cdn.example/final.mp4" },
    jobs: [{ status: "SUCCEEDED" }],
    automation: { state: "DISPATCHED" },
  });
  assert.equal(branded.deliverableUrl, "https://cdn.example/branded.mp4");

  const plain = projectMachineVideoTask({
    ...base,
    storyboard: { status: "APPROVED" },
    brief,
    finalVideo: { status: "READY", stitchedVideoUrl: "https://cdn.example/final.mp4" },
    jobs: [{ status: "SUCCEEDED" }],
  });
  assert.equal(plain.autoStart, false);
  assert.equal(plain.status, "processing_output", "普通任务仍然要品牌封装后才可交付");
});

// ---------------------------------------------------------------------------
// 取消
// ---------------------------------------------------------------------------

function cancelHarness(options: {
  state?: string | null;
  run?: { status: string; videoBriefId: string | null; deliveryOrderId: string | null } | null;
  /// 驱动器这一刻正拿着租约提交
  submitting?: boolean;
}) {
  const automation = options.state === null
    ? null
    : {
        id: "auto_1",
        taskId: TASK_ID,
        userId: USER_ID,
        state: options.state ?? "QUEUED",
        weeklyWindowKey: "2026-W49",
        weeklySlotReleased: false,
      };
  const task = {
    id: TASK_ID,
    userId: USER_ID,
    idempotencyKey: "bot-key",
    prompt: legacy.prompt,
    voiceoverScript: null,
    durationSec: 15,
    aspectRatio: "9:16",
    assetIds: ["asset_ok"],
    storyboardRunId: options.run ? "run_1" : null,
  };
  const calls = { released: 0, tombstoned: 0, cancelledRuns: 0, cancelledOrders: [] as string[] };
  let orderFinished = false;
  const run = options.run ? { ...options.run } : null;
  const deps: MachineCancelDeps = {
    async readTask(userId, taskId) {
      return userId === USER_ID && taskId === TASK_ID ? { ...task } : null;
    },
    async readAutomation() {
      return automation ? { ...automation } : null;
    },
    async claim() {
      return !options.submitting;
    },
    async update(_id, expectedState, data) {
      if (!automation || automation.state !== expectedState) return false;
      Object.assign(automation, data);
      return true;
    },
    async releaseWeeklySlot() {
      calls.released += 1;
    },
    async readStoryboard() {
      return run ? { ...run } : null;
    },
    async cancelStoryboard() {
      calls.cancelledRuns += 1;
      if (run) run.status = "CANCELLED";
    },
    async cancelOrder(_userId, orderId) {
      calls.cancelledOrders.push(orderId);
      if (orderFinished) return { ok: false, reason: "already_finished" };
      orderFinished = true;
      return { ok: true };
    },
    async tombstoneTaskKey() {
      calls.tombstoned += 1;
    },
    async readView() {
      const state = automation?.state ?? "QUEUED";
      if (run?.videoBriefId) {
        return projectMachineVideoTask({
          taskId: TASK_ID,
          viewerUserId: USER_ID,
          storyboard: { status: "APPROVED" },
          brief: { id: "brief_1", ownerUserId: USER_ID, status: "RENDERING", brandedVideoUrl: null, brandedAt: null, takedownAt: null },
          finalVideo: null,
          jobs: [{ status: orderFinished ? "CANCELLED" : "RUNNING" }],
          automation: automation ? { state } : null,
        });
      }
      return projectMachineVideoTask({
        taskId: TASK_ID,
        viewerUserId: USER_ID,
        storyboard: run ? { status: run.status } : null,
        brief: null,
        finalVideo: null,
        jobs: [],
        automation: automation ? { state } : null,
      });
    },
  };
  return { deps, calls, automation };
}

test("取消：排队中 → 取消、退名额、腾出提交标识；再取消一次仍是 200", async () => {
  const { deps, calls, automation } = cancelHarness({ state: "QUEUED" });
  const first = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, deps);
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.view.status, "cancelled");
  assert.equal(automation?.state, "CANCELLED");
  assert.equal(calls.released, 1);
  assert.equal(calls.tombstoned, 1);
  const again = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, deps);
  assert.equal(again.ok, true);
  assert.equal(calls.released, 1, "名额只退一次");

  const foreign = await cancelMachineVideoTaskWithDeps("someone_else", TASK_ID, deps);
  assert.equal(foreign.ok, false);
  if (!foreign.ok) assert.equal(foreign.status, 404);
});

test("取消：故事板阶段停故事板；正在提交 409；开拍后走成品库取消；已结束 409", async () => {
  const storyboard = cancelHarness({ state: "STORYBOARD", run: { status: "GENERATING", videoBriefId: null, deliveryOrderId: null } });
  const stopped = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, storyboard.deps);
  assert.equal(stopped.ok, true);
  assert.equal(storyboard.calls.cancelledRuns, 1);
  assert.equal(storyboard.automation?.state, "CANCELLED");
  assert.equal(storyboard.calls.released, 0, "建过故事板不退名额");

  /// 派发阶段只有真的在提交的那一刻才拒绝；隔一阵再交的空档里可以取消（2026-12-31，以前整个阶段都拒绝，最长四十多分钟）
  const approved = { status: "APPROVED", videoBriefId: null, deliveryOrderId: null };
  const dispatching = cancelHarness({ state: "DISPATCHING", run: approved, submitting: true });
  const busy = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, dispatching.deps);
  assert.equal(busy.ok, false);
  if (!busy.ok) assert.deepEqual([busy.status, busy.code], [409, "INVALID_STATE"]);
  const between = cancelHarness({ state: "DISPATCHING", run: approved });
  const halted = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, between.deps);
  assert.equal(halted.ok, true);
  assert.deepEqual([between.automation?.state, between.calls.cancelledRuns, between.calls.released], ["CANCELLED", 1, 0]);

  const started = cancelHarness({ state: "DISPATCHED", run: { status: "APPROVED", videoBriefId: "brief_1", deliveryOrderId: "order_1" } });
  const cancelledVideo = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, started.deps);
  assert.equal(cancelledVideo.ok, true);
  if (cancelledVideo.ok) assert.equal(cancelledVideo.view.status, "cancelled");
  assert.deepEqual(started.calls.cancelledOrders, ["order_1"]);
  const twice = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, started.deps);
  assert.equal(twice.ok, true, "已经取消的再取消是 200");

  const plainNothing = cancelHarness({ state: null });
  const nothing = await cancelMachineVideoTaskWithDeps(USER_ID, TASK_ID, plainNothing.deps);
  assert.equal(nothing.ok, false);
  if (!nothing.ok) assert.equal(nothing.status, 409);
});

test("取消路由：机器凭证、任务号格式、错误体符合客户 API 语义", async () => {
  const taskId = "c123456789012345678901234";
  await withEnv(
    { MACHINE_VIDEO_API_TOKEN: TOKEN, MACHINE_VIDEO_API_USER_ID: USER_ID, CRON_SECRET: "cron-secret-value-123" },
    async () => {
      const outcomes: Record<string, Awaited<ReturnType<typeof cancelMachineVideoTaskWithDeps>>> = {};
      const handler = createMachineVideoTaskCancelHandler({
        cancelTask: async (_userId, id) => outcomes[id] ?? { ok: false, status: 404, code: "RESOURCE_NOT_FOUND", message: "x", action: "contact_support" },
      });
      const call = (id: string, token?: string) => {
        const headers = new Headers();
        if (token) headers.set("authorization", `Bearer ${token}`);
        return handler(new NextRequest(`http://localhost/api/machine/video-tasks/${id}/cancel`, { method: "POST", headers }), {
          params: Promise.resolve({ id }),
        });
      };
      assert.equal((await call(taskId)).status, 401);
      assert.equal((await call(taskId, "cron-secret-value-123")).status, 401);
      assert.equal((await call("bad id", TOKEN)).status, 404);
      assert.equal((await call(taskId, TOKEN)).status, 404);
      outcomes[taskId] = { ok: false, status: 409, code: "INVALID_STATE", message: "正在提交", action: "refresh_status" };
      const conflict = await call(taskId, TOKEN);
      assert.equal(conflict.status, 409);
      assert.deepEqual(await conflict.json(), { ok: false, code: "INVALID_STATE", error: "正在提交", retryable: false, action: "refresh_status" });
      outcomes[taskId] = {
        ok: true,
        view: projectMachineVideoTask({
          taskId,
          viewerUserId: USER_ID,
          storyboard: null,
          brief: null,
          finalVideo: null,
          jobs: [],
          automation: { state: "CANCELLED" },
        }),
      };
      const ok = await call(taskId, TOKEN);
      assert.equal(ok.status, 200);
      assert.equal((await ok.json()).status, "cancelled");
    },
  );
  const middleware = readFileSync("src/middleware.ts", "utf8");
  assert.match(middleware, /video-tasks\\\/\[a-z0-9\]\{8,32\}\\\/cancel\$/);
});

// ---------------------------------------------------------------------------
// 回调
// ---------------------------------------------------------------------------

test("回调签名：固定向量", () => {
  const body = '{"event":"video_task.finished","taskId":"c1"}';
  assert.equal(
    signMachineCallback("test-callback-secret-0123456789", 1764460800, body),
    "sha256=3314e03ae1e5ea4763c543b62a2dc84f8a67becf7943bdae2a0c9a4af1f9ac68",
  );
  assert.equal(machineCallbackDeliveryId("c1", "deliverable"), machineCallbackDeliveryId("c1", "deliverable"));
  assert.notEqual(machineCallbackDeliveryId("c1", "deliverable"), machineCallbackDeliveryId("c1", "failed"));
});

test("回调配置：只认 https、密钥够长且不和别的密钥相同", () => {
  const env = (patch: Record<string, string>) => ({
    MACHINE_VIDEO_CALLBACK_URL: "https://bot.example/hook",
    MACHINE_VIDEO_CALLBACK_SECRET: "callback-secret-123456",
    CRON_SECRET: "cron-secret-value-123",
    MACHINE_VIDEO_API_TOKEN: TOKEN,
    ...patch,
  }) as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(readMachineCallbackConfig(env({})), { url: "https://bot.example/hook", secret: "callback-secret-123456" });
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_URL: "http://bot.example/hook" })), null);
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_URL: "not a url" })), null);
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_SECRET: "short" })), null);
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_SECRET: "cron-secret-value-123" })), null);
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_SECRET: TOKEN })), null);
  assert.equal(readMachineCallbackConfig(env({ MACHINE_VIDEO_CALLBACK_URL: "" })), null);
});

test("回调投递：签名头、不跟随跳转、只有 2xx 算送到；重试间隔 1/5/15/60/180 分钟", async () => {
  const view = projectMachineVideoTask({
    taskId: TASK_ID,
    viewerUserId: USER_ID,
    storyboard: null,
    brief: null,
    finalVideo: null,
    jobs: [],
    automation: { state: "CANCELLED" },
  });
  const now = new Date("2026-11-30T10:00:00.000Z");
  const payload = buildMachineCallbackPayload(view, now)!;
  assert.deepEqual(payload, {
    event: "video_task.finished",
    taskId: TASK_ID,
    status: "cancelled",
    stage: "auto_cancelled",
    deliverableUrl: null,
    failure: null,
    occurredAt: "2026-11-30T10:00:00.000Z",
  });
  const seen: Array<{ url: string; init: RequestInit }> = [];
  let status = 204;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  const config = { url: "https://bot.example/hook", secret: "callback-secret-123456" };
  assert.deepEqual(await deliverMachineCallback({ config, payload, now, fetchImpl }), { delivered: true, httpStatus: 204 });
  const headers = seen[0].init.headers as Record<string, string>;
  assert.equal(seen[0].init.redirect, "manual");
  assert.equal(headers["x-aivora-timestamp"], "1796032800");
  assert.equal(headers["x-aivora-signature"], signMachineCallback(config.secret, 1796032800, seen[0].init.body as string));
  assert.equal(headers["x-aivora-delivery"], machineCallbackDeliveryId(TASK_ID, "cancelled"));
  status = 302;
  assert.equal((await deliverMachineCallback({ config, payload, now, fetchImpl })).delivered, false);

  assert.deepEqual([...MACHINE_CALLBACK_RETRY_MINUTES], [1, 5, 15, 60, 180]);
  assert.equal(nextMachineCallbackAttemptAt(1, now)?.toISOString(), "2026-11-30T10:01:00.000Z");
  assert.equal(nextMachineCallbackAttemptAt(5, now)?.toISOString(), "2026-11-30T13:00:00.000Z");
  assert.equal(nextMachineCallbackAttemptAt(6, now), null);
});

test("驱动器回调：没到终态先等；送不到按表重试，用完放弃；送到之后不再发", async () => {
  const h = harness({ state: "DISPATCHED" });
  h.callbacksEnabled = true;
  h.view = projectMachineVideoTask({
    taskId: TASK_ID,
    viewerUserId: USER_ID,
    storyboard: { status: "APPROVED" },
    brief: { id: "brief_1", ownerUserId: USER_ID, status: "RENDERING", brandedVideoUrl: null, brandedAt: null, takedownAt: null },
    finalVideo: null,
    jobs: [{ status: "RUNNING" }],
    automation: { state: "DISPATCHED" },
  });
  await tick(h);
  assert.equal(h.calls.callbacks.length, 0);
  assert.ok(h.row.callbackNextAt);

  h.view = projectMachineVideoTask({
    taskId: TASK_ID,
    viewerUserId: USER_ID,
    storyboard: { status: "APPROVED" },
    brief: { id: "brief_1", ownerUserId: USER_ID, status: "RENDER_SUCCEEDED", brandedVideoUrl: null, brandedAt: null, takedownAt: null },
    finalVideo: { status: "READY", stitchedVideoUrl: "https://cdn.example/final.mp4" },
    jobs: [{ status: "SUCCEEDED" }],
    automation: { state: "DISPATCHED" },
  });
  h.callbackOk = false;
  for (let index = 0; index < 8; index += 1) {
    advance(h, 4 * 60 * 60_000);
    await tick(h);
  }
  assert.equal(h.calls.callbacks.length, 6, "首次 + 5 次重试");
  assert.equal(h.row.callbackState, "GAVE_UP");
  assert.equal(new Set(h.calls.callbacks.map((call) => call.deliveryId)).size, 1);

  const ok = harness({ state: "FAILED" });
  ok.callbacksEnabled = true;
  ok.view = projectMachineVideoTask({
    taskId: TASK_ID,
    viewerUserId: USER_ID,
    storyboard: null,
    brief: null,
    finalVideo: null,
    jobs: [],
    automation: { state: "FAILED", failureCode: "FORBIDDEN", failureMessage: "账号不可用", failureRetryable: false, failureAction: "contact_support" },
  });
  await tick(ok);
  advance(ok, 60 * 60_000);
  await tick(ok);
  assert.equal(ok.calls.callbacks.length, 1);
  assert.equal(ok.row.callbackState, "DELIVERED");
  assert.equal(ok.row.callbackLastStatus, "failed");

  const disabled = harness({ state: "FAILED" });
  disabled.view = ok.view;
  const result = await tick(disabled);
  assert.equal(result.callbacks, "disabled");
  assert.equal(disabled.calls.callbacks.length, 0);
});

// ---------------------------------------------------------------------------
// 定时任务入口
// ---------------------------------------------------------------------------

test("定时任务入口：CRON_SECRET 没配 503、凭证不对 401，都在碰库之前", async () => {
  await withEnv({ CRON_SECRET: undefined }, async () => {
    const response = await cronGet(new NextRequest("http://localhost/api/cron/machine-video-auto"));
    assert.equal(response.status, 503);
  });
  await withEnv({ CRON_SECRET: "cron-secret-value-123" }, async () => {
    const headers = new Headers({ authorization: `Bearer ${TOKEN}` });
    const response = await cronGet(new NextRequest("http://localhost/api/cron/machine-video-auto", { headers }));
    assert.equal(response.status, 401);
  });
  const source = readFileSync("src/app/api/cron/machine-video-auto/route.ts", "utf8");
  const guard = source.indexOf("machineAuthFailure(req)");
  assert.ok(guard > 0 && guard < source.indexOf("advanceMachineVideoAutomations({"));
  assert.match(source, /export const maxDuration = 300;/);
});

test("机器开拍的源码不记令牌与供应商细节；建任务的服务仍不直接碰出图出片", () => {
  const automation = readFileSync("src/lib/services/machine-video-automation-service.ts", "utf8");
  assert.doesNotMatch(automation, /console\.\w+\([^)]*(token|Bearer|externalJobId|providerTaskId)/i);
  assert.doesNotMatch(automation, /console\.\w+\([^;]*error\.message/, "供应商原始报错不进日志");
  const dispatchRoute = readFileSync("src/app/api/video-generation/dispatch/route.ts", "utf8");
  assert.match(dispatchRoute, /requireUserOfTypeForGeneration\(\)/);
  assert.match(dispatchRoute, /executeVideoDispatch\(\{/);
  assert.match(automation, /executeVideoDispatch\(\{ actor, idempotencyKeyHeader: idempotencyKey, body \}\)/);
});
