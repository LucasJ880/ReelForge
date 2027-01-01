import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { GET as videoNotificationsCron } from "../src/app/api/cron/video-notifications/route";
import { db } from "../src/lib/db";
import {
  readSchedulerAges,
  recordSchedulerRun,
  schedulerState,
  startSchedulerHeartbeat,
} from "../src/lib/scheduler-heartbeat";
import { __setCapabilityStoreForTests, createMemoryCapabilityStore } from "../src/lib/services/capability-status-service";
import type { OpsAlert } from "../src/lib/services/ops-alert-service";
import { checkFilmPipeline, supplierFailureAlert, type SubmissionOutcome } from "../src/lib/services/ops-monitor-service";

/**
 * 巡检：供应商成批判失败、片子堵着出不来、定时任务停摆，都要有人知道——以前是付费客户先发现的。
 * 客户的举报也在这里报：以前只存进库，没有人会看到。
 */

const NOW = new Date("2026-12-31T18:00:00.000Z");
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const outcome = (minutes: number, failed: boolean): SubmissionOutcome => ({ at: minutesAgo(minutes), failed });

/** 一条用例里会换几次假数据：记住最初的那个方法，收尾时都还原成它。 */
const pristine = new Map<unknown, Record<string, unknown>>();
function patch(t: TestContext, model: unknown, methods: Record<string, unknown>) {
  const target = model as Record<string, unknown>;
  const saved = pristine.get(target) ?? {};
  pristine.set(target, saved);
  for (const [name, method] of Object.entries(methods)) {
    if (!(name in saved)) saved[name] = target[name];
    target[name] = method;
    t.after(() => {
      target[name] = saved[name];
    });
  }
}

test("供应商判失败：一小时 3 条就报；不到 3 条时看最近 10 条里是不是超过 3 条；零星一条不报", () => {
  const good = (count: number, from = 5) => Array.from({ length: count }, (_, index) => outcome(from + index, false));
  assert.equal(supplierFailureAlert([], NOW), null);
  assert.equal(supplierFailureAlert([outcome(10, true), ...good(4)], NOW), null);
  assert.equal(supplierFailureAlert([outcome(10, true), outcome(20, true), outcome(30, true)], NOW)?.kind, "provider_failure_rate");
  /// 一小时内只有一条，但最近 10 条里失败了 4 条
  const slowDay = [outcome(50, true), outcome(90, true), outcome(150, true), outcome(200, true), ...good(6, 100)];
  const alert = supplierFailureAlert(slowDay, NOW);
  assert.match(alert?.title ?? "", /最近一小时判失败 1 条/);
  assert.match(alert?.lines?.[0] ?? "", /最近 10 次提交里失败 4 次/);
  /// 都是一小时以前的：已经报过了，不再响
  assert.equal(supplierFailureAlert([outcome(70, true), outcome(80, true), outcome(90, true), outcome(95, true)], NOW), null);
});

type Fixture = {
  jobs?: Array<{ status: string; finishedAt: Date; errorMessage: string | null }>;
  attempts?: Array<{ endedAt: Date }> | Error;
  oldestMinutes?: number | Error;
  ages?: Record<string, number>;
  reports?: Array<{ id: string; reason: string }>;
};

function pipeline(t: TestContext, fixture: Fixture) {
  const give = async (value: unknown) => {
    if (value instanceof Error) throw value;
    return value;
  };
  patch(t, db.videoJob, {
    findMany: () => give(fixture.jobs ?? []),
    findFirst: () =>
      give(
        fixture.oldestMinutes instanceof Error || fixture.oldestMinutes === undefined
          ? fixture.oldestMinutes ?? null
          : { id: "job-old", submittedAt: minutesAgo(fixture.oldestMinutes) },
      ),
  });
  patch(t, db.videoJobAttempt, { findMany: () => give(fixture.attempts ?? []) });
  patch(t, db.capabilityStatus, {
    findMany: () =>
      give(Object.entries(fixture.ages ?? {}).map(([name, minutes]) => ({ key: `cron:${name}`, checkedAt: minutesAgo(minutes) }))),
  });
  patch(t, db.contentReport, {
    findMany: ({ where }: { where: { status: string } }) => {
      assert.equal(where.status, "OPEN", "处理过的不再提醒");
      return give(fixture.reports ?? []);
    },
  });
  const sent: OpsAlert[] = [];
  const send = async (alert: OpsAlert) => {
    sent.push(alert);
    return { outcome: "logged" as const };
  };
  return { sent, run: () => checkFilmPipeline({ now: NOW, send }) };
}

const supplierFailure = (minutes: number) => ({
  status: "FAILED", finishedAt: minutesAgo(minutes), errorMessage: "[provider:failed] internal error",
});

test("自动重投过的那一次也算失败：任务行被重用了，供应商出问题照样看得见", async (t) => {
  const { sent, run } = pipeline(t, {
    jobs: [supplierFailure(5), supplierFailure(15)],
    attempts: [{ endedAt: minutesAgo(25) }],
  });
  assert.deepEqual(await run(), { alerts: ["provider_failure_rate"], failedChecks: 0 });
  assert.match(sent[0].title, /判失败 3 条/);
});

test("我们这边的超时不算供应商头上；历次提交的表还没建也照样查", async (t) => {
  const timeouts = [5, 10, 15, 20].map((minutes) => ({ ...supplierFailure(minutes), errorMessage: "[watchdog] timed out" }));
  const noTable = new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  const { run } = pipeline(t, { jobs: timeouts, attempts: noTable });
  assert.deepEqual(await run(), { alerts: [], failedChecks: 0 });
});

test("有片子跑了一小时还没出来：报，写任务号；59 分钟不报", async (t) => {
  const late = pipeline(t, { oldestMinutes: 61 });
  assert.deepEqual((await late.run()).alerts, ["film_backlog"]);
  assert.match(late.sent[0].lines?.[0] ?? "", /job-old/);
  assert.deepEqual((await pipeline(t, { oldestMinutes: 59 }).run()).alerts, []);
});

test("定时任务停摆：说清是哪一个、停了多久；刚上线还没有记录时不报", async (t) => {
  const stalled = pipeline(t, { ages: { "poll-videos": 12, "stitch-dispatch": 1 } });
  assert.deepEqual((await stalled.run()).alerts, ["scheduler_stalled"]);
  assert.deepEqual(stalled.sent[0].lines, ["poll-videos 已经 12 分钟没有正常跑完一轮"]);
  assert.deepEqual((await pipeline(t, { ages: {} }).run()).alerts, []);
  assert.deepEqual((await pipeline(t, { ages: { "poll-videos": 1, "stitch-dispatch": 4 } }).run()).alerts, []);
});

test("客户举报了视频：马上报，按最新那条去重，每天提醒到有人处理为止；客户写的说明不进告警", async (t) => {
  const { sent, run } = pipeline(t, { reports: [{ id: "report-2", reason: "PRIVACY" }, { id: "report-1", reason: "OTHER" }] });
  assert.deepEqual((await run()).alerts, ["content_report"]);
  assert.match(sent[0].title, /2 条/);
  assert.match(sent[0].lines?.[0] ?? "", /隐私，举报编号 report-2/);
  assert.deepEqual([sent[0].dedupeKey, sent[0].window], ["content-report:report-2", "day"]);
  assert.deepEqual((await pipeline(t, { reports: [] }).run()).alerts, []);
});

test("一项查不了不影响别的", async (t) => {
  const { run } = pipeline(t, { oldestMinutes: new Error("database hiccup"), ages: { "poll-videos": 30, "stitch-dispatch": 1 } });
  assert.deepEqual(await run(), { alerts: ["scheduler_stalled"], failedChecks: 1 });
});

test("定时任务的状态：两个都要新鲜；差一个记录就是还不知道", () => {
  const state = (ages: Record<string, number>) => schedulerState(new Map(Object.entries(ages)));
  assert.equal(state({ "poll-videos": 300, "stitch-dispatch": 0 }), "ok");
  assert.equal(state({ "poll-videos": 301, "stitch-dispatch": 0 }), "stale");
  assert.equal(state({ "stitch-dispatch": 0 }), "unknown");
  assert.equal(state({ "stitch-dispatch": 900 }), "stale");
});

test("心跳落库：正常跑完才更新时刻；出错的一轮只改状态，所以一直出错也会被看成停了；写不进去不抛", async (t) => {
  const writes: unknown[] = [];
  patch(t, db.capabilityStatus, {
    upsert: async (args: unknown) => writes.push(args),
    updateMany: async (args: unknown) => writes.push(args),
    findMany: async () => [{ key: "cron:poll-videos", checkedAt: minutesAgo(3) }],
  });
  await recordSchedulerRun("poll-videos", "degraded", NOW);
  await recordSchedulerRun("poll-videos", "error", NOW);
  const row = { status: "degraded", checkedAt: NOW };
  assert.deepEqual(writes, [
    { where: { key: "cron:poll-videos" }, create: { key: "cron:poll-videos", ...row }, update: row },
    { where: { key: "cron:poll-videos" }, data: { status: "error" } },
  ]);
  assert.deepEqual([...(await readSchedulerAges(NOW))], [["poll-videos", 180]]);
  patch(t, db.capabilityStatus, {
    upsert: async () => {
      throw new Error("database away");
    },
  });
  await recordSchedulerRun("poll-videos", "ok", NOW);
});

test("单测和本地开发里的心跳只进日志，绝不写库（.env.local 直连生产库）", async (t) => {
  let touched = 0;
  patch(t, db.capabilityStatus, { upsert: async () => (touched += 1), updateMany: async () => (touched += 1) });
  startSchedulerHeartbeat("poll-videos").finish("ok");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(touched, 0);
});

test("线上的心跳：跑完一轮就写库，一轮只写一次", async (t) => {
  const writes: Array<{ where: { key: string }; update: unknown }> = [];
  patch(t, db.capabilityStatus, { upsert: async (args: (typeof writes)[number]) => writes.push(args) });
  __setCapabilityStoreForTests(createMemoryCapabilityStore());
  t.after(() => __setCapabilityStoreForTests(null));
  const heartbeat = startSchedulerHeartbeat("poll-videos", { now: () => NOW });
  heartbeat.finish("ok");
  heartbeat.finish("ok");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes.map(({ where, update }) => ({ where, update })), [
    { where: { key: "cron:poll-videos" }, update: { status: "ok", checkedAt: NOW } },
  ]);
});

test("定时任务路由：两件事互不拖累——巡检挂了照样回 200，邮件那一步挂了回 500 但巡检照跑", async (t) => {
  const environment = {
    CRON_SECRET: "cron-test", RESEND_API_KEY: "re_test", EMAIL_FROM: "a@aivora.example", APP_BASE_URL: "https://aivora.example", AUTH_SECRET: "s",
  };
  for (const [key, value] of Object.entries(environment)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const call = () =>
    videoNotificationsCron(
      new NextRequest("http://localhost/api/cron/video-notifications", { headers: { authorization: "Bearer cron-test" } }),
    );
  pipeline(t, { oldestMinutes: new Error("database hiccup") });
  patch(t, db.videoNotification, {
    findUnique: async () => ({ createdAt: NOW }),
    findMany: async () => [],
    updateMany: async () => ({ count: 0 }),
  });
  patch(t, db.videoBrief, { findMany: async () => [] });
  const degraded = await call();
  assert.equal(degraded.status, 200);
  const body = (await degraded.json()) as { monitor: { failedChecks: number }; heartbeat: { outcome: string } };
  assert.deepEqual([body.monitor.failedChecks, body.heartbeat.outcome], [1, "degraded"]);

  pipeline(t, { ages: {} });
  patch(t, db.videoBrief, {
    findMany: async () => {
      throw new Error("postgresql://user:secret@host/db refused");
    },
  });
  const broken = await call();
  assert.equal(broken.status, 500);
  assert.doesNotMatch(await broken.text(), /secret/);
});
