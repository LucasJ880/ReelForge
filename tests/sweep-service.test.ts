import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  FinalVideoStatus,
  VideoBriefStatus,
  VideoJobStatus,
} from "@prisma/client";
import { sweepStuckTasks, __test__ as sweepTest } from "../src/lib/services/sweep-service";
import { MAX_STITCH_ATTEMPTS } from "../src/lib/services/stitch-service";
import { HISTORICAL_DISPATCH_CUTOFF } from "../src/lib/services/historical-dispatch-quarantine";
import { db } from "../src/lib/db";

/**
 * 孤儿清扫器（sweep-service）回归测试。
 *
 * 覆盖第三阶段审计项 1（超时与心跳）+ 5（孤儿清扫器）：
 *  - RUNNING/QUEUED VideoJob 超过 timeoutAt + 宽限 → FAILED + 人话 userSafeError
 *  - STITCHING FinalVideo 超时：还有尝试预算 → 转回 PENDING（续跑，不重新生成）
 *  - STITCHING FinalVideo 超时且预算耗尽 → FAILED + brief RENDER_FAILED（人话）
 *  - PENDING 且所有段 SUCCEEDED 但等待合成超时（本次事故形态）→ FAILED
 *
 * 全部 monkey-patch Prisma，不触真实 DB，AIVORA_DRY_RUN=1 下零计费。
 */

function patchModel(
  t: TestContext,
  model: Record<string, unknown>,
  patches: Record<string, (...args: never[]) => unknown>,
) {
  const originals: Record<string, unknown> = {};
  for (const key of Object.keys(patches)) {
    originals[key] = model[key];
    model[key] = patches[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) {
      model[key] = originals[key];
    }
  });
}

/// 默认让各个 sweeper 的查询返回空，单测里按需覆盖某一类
function patchEmptyDefaults(t: TestContext) {
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async () => []) as never,
  });
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async () => []) as never,
  });
  /// 无任务 brief 看门狗（round 1025 · 2.5）
  patchModel(t, db.videoBrief as unknown as Record<string, unknown>, {
    findMany: (async () => []) as never,
  });
}

const NOW = new Date("2026-07-08T12:00:00Z");
const HOURS_AGO = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

/// ---------- 1. VideoJob 超时 ----------

test("sweep：超时的 RUNNING job → FAILED + 人话 userSafeError + brief 同步", async (t) => {
  patchEmptyDefaults(t);

  const jobUpdates: Array<{ where: unknown; data: Record<string, unknown> }> = [];
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async () => [
      {
        id: "job_stuck",
        videoBriefId: "brief_1",
        createdAt: NOW,
        dispatchQuarantineDecision: "RELEASED",
      },
    ]) as never,
    updateMany: (async (args: { where: unknown; data: Record<string, unknown> }) => {
      jobUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  /// syncBriefStatus 会读 brief + jobs —— 打成无 job 的空 brief，走安全路径
  const briefUpdates: string[] = [];
  patchModel(t, db.videoBrief as unknown as Record<string, unknown>, {
    findUnique: (async () => ({
      id: "brief_1",
      status: VideoBriefStatus.RENDERING,
    })) as never,
    update: (async (args: { where: { id: string } }) => {
      briefUpdates.push(args.where.id);
      return {};
    }) as never,
  });
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async (args?: { where?: { status?: unknown } }) => {
      /// 第一次调用来自 sweeper（带 OR 超时条件），后续来自 syncBriefStatus
      if (args?.where && "OR" in (args.where as object)) {
        return [
          {
            id: "job_stuck",
            videoBriefId: "brief_1",
            createdAt: NOW,
            dispatchQuarantineDecision: "RELEASED",
          },
        ];
      }
      return [
        {
          id: "job_stuck",
          status: VideoJobStatus.FAILED,
          errorMessage: "sweep: job timed out",
        },
      ];
    }) as never,
    updateMany: (async (args: { where: unknown; data: Record<string, unknown> }) => {
      jobUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.deepEqual(result.timedOutJobs, ["job_stuck"]);
  assert.equal(jobUpdates.length, 1);
  assert.equal(jobUpdates[0].data.status, VideoJobStatus.FAILED);
  assert.equal(
    jobUpdates[0].data.userSafeError,
    sweepTest.JOB_TIMEOUT_USER_ERROR,
  );
  /// 人话校验：不含内部术语
  const { containsBannedPersonalTerm } = await import(
    "../src/lib/video-generation/personal-status"
  );
  assert.equal(
    containsBannedPersonalTerm(String(jobUpdates[0].data.userSafeError)),
    false,
  );
});

test("sweep：timeoutAt 缺失的老 RUNNING job 按 createdAt 兜底清扫（无豁免通道）", async (t) => {
  patchEmptyDefaults(t);

  const capturedWheres: unknown[] = [];
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async (args?: { where?: Record<string, unknown> }) => {
      if (args?.where && "OR" in args.where) {
        capturedWheres.push(args.where);
        return [];
      }
      return [];
    }) as never,
  });

  await sweepStuckTasks(NOW);
  assert.equal(capturedWheres.length, 1);
  const or = (capturedWheres[0] as { OR: unknown[] }).OR;
  assert.equal(or.length, 2, "查询必须同时覆盖 timeoutAt 超时与 timeoutAt=null 兜底");
  assert.ok(
    or.some(
      (c) => (c as { timeoutAt?: unknown }).timeoutAt === null,
    ),
    "必须有 timeoutAt=null + createdAt 兜底分支",
  );
});

test("RF-007 sweep：真实模式下历史未决 job 保持隔离，不改成 FAILED", async (t) => {
  patchEmptyDefaults(t);
  const previousProvider = process.env.VIDEO_PROVIDER;
  const previousMock = process.env.VIDEO_ENGINE_MOCK;
  process.env.VIDEO_PROVIDER = "shuyu";
  process.env.VIDEO_ENGINE_MOCK = "false";
  t.after(() => {
    if (previousProvider === undefined) delete process.env.VIDEO_PROVIDER;
    else process.env.VIDEO_PROVIDER = previousProvider;
    if (previousMock === undefined) delete process.env.VIDEO_ENGINE_MOCK;
    else process.env.VIDEO_ENGINE_MOCK = previousMock;
  });

  const oldCreatedAt = new Date(HISTORICAL_DISPATCH_CUTOFF.getTime() - 1);
  let capturedWhere: Record<string, unknown> | undefined;
  let updateCalls = 0;
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: Record<string, unknown> }) => {
      capturedWhere = args.where;
      /// 故意模拟底层查询误返回隔离行，验证 service 的第二层保护。
      return [
        {
          id: "old_quarantined",
          videoBriefId: "brief_old",
          createdAt: oldCreatedAt,
          dispatchQuarantineDecision: null,
        },
      ];
    }) as never,
    updateMany: (async () => {
      updateCalls += 1;
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(
    new Date(HISTORICAL_DISPATCH_CUTOFF.getTime() + 2 * 3_600_000),
  );
  assert.deepEqual(result.timedOutJobs, []);
  assert.equal(updateCalls, 0, "历史未决任务不得被 sweeper 失败化");
  assert.ok(capturedWhere?.AND, "数据库首层查询必须包含派发隔离 eligibility");

  const realEligibility = sweepTest.videoJobSweepEligibilityWhere({
    VIDEO_PROVIDER: "shuyu",
    VIDEO_ENGINE_MOCK: "false",
  });
  assert.deepEqual(
    (capturedWhere?.AND as unknown[])[0],
    realEligibility,
    "首层查询必须只允许 RELEASED 或截止线后的未决任务",
  );
});

/// ---------- 2. STITCHING 超时 ----------

test("sweep：STITCHING 超时且还有预算 → 转回 PENDING 续跑（不重新生成）", async (t) => {
  patchEmptyDefaults(t);

  const fvUpdates: Array<{ where: unknown; data: Record<string, unknown> }> = [];
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.STITCHING) {
        return [
          {
            id: "fv_stitching",
            status: FinalVideoStatus.STITCHING,
            stitchAttempts: 0,
            stitchAttemptToken: "attempt-requeue",
            startedAt: HOURS_AGO(1),
            createdAt: HOURS_AGO(2),
            brief: { id: "brief_2" },
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async (args: { where: unknown; data: Record<string, unknown> }) => {
      fvUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.deepEqual(result.requeuedStitching, ["fv_stitching"]);
  assert.equal(result.failedStitching.length, 0);
  assert.equal(fvUpdates[0].data.status, FinalVideoStatus.PENDING);
  assert.equal(fvUpdates[0].data.stitchAttempts, 1);
  assert.equal(fvUpdates[0].data.stitchAttemptToken, null);
  assert.deepEqual(fvUpdates[0].where, {
    id: "fv_stitching",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "attempt-requeue",
  });
});

test("sweep：STITCHING 超时且预算耗尽 → FAILED + brief RENDER_FAILED（人话）", async (t) => {
  patchEmptyDefaults(t);

  const fvUpdates: Array<{ where: unknown; data: Record<string, unknown> }> = [];
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.STITCHING) {
        return [
          {
            id: "fv_exhausted",
            status: FinalVideoStatus.STITCHING,
            stitchAttempts: MAX_STITCH_ATTEMPTS - 1,
            stitchAttemptToken: "attempt-exhausted",
            startedAt: HOURS_AGO(1),
            createdAt: HOURS_AGO(2),
            brief: { id: "brief_3" },
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async (args: { where: unknown; data: Record<string, unknown> }) => {
      fvUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  const briefUpdates: Array<{ data: Record<string, unknown> }> = [];
  patchModel(t, db.videoBrief as unknown as Record<string, unknown>, {
    /// 2026-12-31 起是带条件的更新：已经拿到成片的片子不会被改成失败
    updateMany: (async (args: { data: Record<string, unknown> }) => {
      briefUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.deepEqual(result.failedStitching, ["fv_exhausted"]);
  assert.equal(fvUpdates[0].data.status, FinalVideoStatus.FAILED);
  assert.equal(fvUpdates[0].data.ffmpegError, sweepTest.STITCH_TIMEOUT_ERROR);
  assert.equal(fvUpdates[0].data.stitchAttemptToken, null);
  assert.deepEqual(fvUpdates[0].where, {
    id: "fv_exhausted",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "attempt-exhausted",
  });
  assert.equal(briefUpdates.length, 1);
  assert.equal(briefUpdates[0].data.status, VideoBriefStatus.RENDER_FAILED);
  assert.equal(
    briefUpdates[0].data.errorMessage,
    sweepTest.BRIEF_STITCH_FAILED_MESSAGE,
  );
});

/// ---------- 3. 等待合成超时（本次事故形态） ----------

test("sweep：段全部成功但等待合成超时 → FAILED（不再永远 85%）", async (t) => {
  patchEmptyDefaults(t);

  const fvUpdates: Array<{ data: Record<string, unknown> }> = [];
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.PENDING) {
        return [
          {
            id: "fv_orphan",
            status: FinalVideoStatus.PENDING,
            segmentCount: 1,
            createdAt: HOURS_AGO(3),
            brief: { id: "brief_4" },
            segments: [
              {
                status: VideoJobStatus.SUCCEEDED,
                finishedAt: HOURS_AGO(2),
              },
            ],
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async (args: { data: Record<string, unknown> }) => {
      fvUpdates.push(args);
      return { count: 1 };
    }) as never,
  });
  patchModel(t, db.videoBrief as unknown as Record<string, unknown>, {
    updateMany: (async () => ({ count: 1 })) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.deepEqual(result.failedAwaitingStitch, ["fv_orphan"]);
  assert.equal(fvUpdates[0].data.status, FinalVideoStatus.FAILED);
  assert.equal(
    fvUpdates[0].data.ffmpegError,
    sweepTest.AWAIT_STITCH_TIMEOUT_ERROR,
  );
});

test("sweep：段全部成功但还没到等待超时 → 不动（避免误杀正常排队）", async (t) => {
  patchEmptyDefaults(t);

  let updateManyCalled = 0;
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.PENDING) {
        return [
          {
            id: "fv_fresh",
            status: FinalVideoStatus.PENDING,
            segmentCount: 1,
            createdAt: HOURS_AGO(1),
            brief: { id: "brief_5" },
            segments: [
              {
                status: VideoJobStatus.SUCCEEDED,
                /// 5 分钟前才完成，远未到 45 分钟等待超时
                finishedAt: new Date(NOW.getTime() - 5 * 60_000),
              },
            ],
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async () => {
      updateManyCalled++;
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.equal(result.failedAwaitingStitch.length, 0);
  assert.equal(updateManyCalled, 0);
});

test("sweep：还有段没完成的 PENDING → 不动（不属于孤儿）", async (t) => {
  patchEmptyDefaults(t);

  let updateManyCalled = 0;
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.PENDING) {
        return [
          {
            id: "fv_generating",
            status: FinalVideoStatus.PENDING,
            segmentCount: 2,
            createdAt: HOURS_AGO(3),
            brief: { id: "brief_6" },
            segments: [
              { status: VideoJobStatus.SUCCEEDED, finishedAt: HOURS_AGO(2) },
              { status: VideoJobStatus.RUNNING, finishedAt: null },
            ],
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async () => {
      updateManyCalled++;
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);
  assert.equal(result.failedAwaitingStitch.length, 0);
  assert.equal(updateManyCalled, 0);
});

/// ---------- 清扫文案全部是人话 ----------

test("sweep：所有用户可见文案不含内部术语", async () => {
  const { containsBannedPersonalTerm } = await import(
    "../src/lib/video-generation/personal-status"
  );
  for (const text of [
    sweepTest.JOB_TIMEOUT_USER_ERROR,
    sweepTest.STITCH_TIMEOUT_ERROR,
    sweepTest.AWAIT_STITCH_TIMEOUT_ERROR,
    sweepTest.BRIEF_STITCH_FAILED_MESSAGE,
  ]) {
    assert.equal(containsBannedPersonalTerm(text), false, text);
  }
});

/// ---------- 提交后按真实状态收敛（0803-04 缺口②回归） ----------

test("sweep：已提交且未超绝对上限的超时任务交给 reconcile，不盲判 FAILED", async (t) => {
  patchEmptyDefaults(t);
  const reconcileReads: string[] = [];
  let blindFailWrites = 0;
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async () => [
      {
        id: "job-live",
        videoBriefId: null,
        createdAt: HOURS_AGO(1),
        externalJobId: "shuyu-ext-1",
        dispatchQuarantineDecision: null,
      },
    ]) as never,
    /// reconcileVideoJob 的第一步是 findUnique；返回 null 让它立即返回，
    /// 本测试只验证「sweep 把判定权交给了 reconcile」这条边界。
    findUnique: (async (args: { where: { id: string } }) => {
      reconcileReads.push(args.where.id);
      return null;
    }) as never,
    updateMany: (async () => {
      blindFailWrites++;
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);

  assert.deepEqual(result.reconciledJobs, ["job-live"]);
  assert.deepEqual(result.timedOutJobs, []);
  assert.deepEqual(reconcileReads, ["job-live"], "reconcileVideoJob was consulted");
  assert.equal(blindFailWrites, 0, "a submitted job is never blind-failed before its provider is asked");
});

test("sweep：超过绝对寿命上限的任务无条件失败化（包括已提交的）", async (t) => {
  patchEmptyDefaults(t);
  const jobUpdates: Array<{ data: Record<string, unknown> }> = [];
  let reconcileReads = 0;
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async () => [
      {
        id: "job-ancient",
        videoBriefId: null,
        createdAt: HOURS_AGO(13),
        externalJobId: "shuyu-ext-2",
        dispatchQuarantineDecision: null,
      },
    ]) as never,
    findUnique: (async () => {
      reconcileReads++;
      return null;
    }) as never,
    updateMany: (async (args: { data: Record<string, unknown> }) => {
      jobUpdates.push(args);
      return { count: 1 };
    }) as never,
  });

  const result = await sweepStuckTasks(NOW);

  assert.deepEqual(result.timedOutJobs, ["job-ancient"]);
  assert.deepEqual(result.reconciledJobs, []);
  assert.equal(reconcileReads, 0, "beyond the absolute cap no provider round-trip is spent");
  assert.equal(jobUpdates.length, 1);
  assert.match(String(jobUpdates[0].data.errorMessage), /absolute lifetime cap/);
  assert.equal(jobUpdates[0].data.status, VideoJobStatus.FAILED);
});

test("sweep：活跃批次里排队等槽位的行不吃 createdAt 兜底（查询级豁免）", async (t) => {
  patchEmptyDefaults(t);
  let capturedWhere: Record<string, unknown> | null = null;
  patchModel(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: Record<string, unknown> }) => {
      capturedWhere = args.where;
      return [];
    }) as never,
  });

  await sweepStuckTasks(NOW);

  assert.ok(capturedWhere, "sweep queried video jobs");
  const expectedCutoff = new Date(NOW.getTime() - 720 * 60_000);
  assert.deepEqual(
    (capturedWhere as Record<string, unknown>).NOT,
    sweepTest.activeBatchQueueWhere(expectedCutoff),
    "queued batch rows in an active batch are exempt until the absolute cap",
  );
  const exemption = sweepTest.activeBatchQueueWhere(expectedCutoff);
  assert.equal(exemption.status, VideoJobStatus.QUEUED);
  assert.equal(exemption.externalJobId, null);
});

test("1025：客户「重试」/ 超时续跑重新排队后，排队超时从重新排队时刻起算（不再一分钟内就判超时）", async (t) => {
  patchEmptyDefaults(t);
  let updateManyCalled = 0;
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findMany: (async (args: { where: { status?: unknown } }) => {
      if (args.where.status === FinalVideoStatus.PENDING) {
        return [
          {
            id: "fv_retried",
            status: FinalVideoStatus.PENDING,
            segmentCount: 1,
            createdAt: HOURS_AGO(3),
            /// 段两小时前就完成了；客户刚点了重试（startedAt = 重新排队时刻）
            startedAt: new Date(NOW.getTime() - 60_000),
            brief: { id: "brief_retried" },
            segments: [{ status: VideoJobStatus.SUCCEEDED, finishedAt: HOURS_AGO(2) }],
          },
        ];
      }
      return [];
    }) as never,
    updateMany: (async () => {
      updateManyCalled += 1;
      return { count: 1 };
    }) as never,
  });
  const result = await sweepStuckTasks(NOW);
  assert.deepEqual(result.failedAwaitingStitch, []);
  assert.equal(updateManyCalled, 0);
});
