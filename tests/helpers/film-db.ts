import type { TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { db } from "../../src/lib/db";
import { planSegments } from "../../src/lib/duration/segment-planner";
import { createVideoRouteSnapshot } from "../../src/lib/video-generation/video-route-registry";
import { mockDirectorPlan } from "./director-plan-fixture";

/**
 * 出片链路单测用的内存库：真的执行查询条件与条件更新，用来验证「取消和提交撞上」「两个进程同时处理同一行」
 * 这类竞态。where 按 SQL 三值逻辑求值（NULL → unknown → 不匹配）；没见过的算子、没登记的关联直接报错，不放过。
 * $transaction 串行执行、抛错整体回滚。不连任何数据库，零计费。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
type Tri = boolean | null;

export interface FilmStore {
  videoJob: Row[];
  videoBrief: Row[];
  finalVideo: Row[];
  deliveryOrder: Row[];
  round: Row[];
  contentAngle: Row[];
  videoJobAttempt: Row[];
  videoDispatchRequest: Row[];
  storyboardRun: Row[];
  storyboardFrame: Row[];
  machineVideoTask: Row[];
  machineVideoAutomation: Row[];
  usageLog: Row[];
  userUsagePeriod: Row[];
  batchJob: Row[];
  adminUser: Row[];
  workspace: Row[];
  qAReview: Row[];
}
type Table = keyof FilmStore;

const TABLES: Table[] = [
  "videoJob", "videoBrief", "finalVideo", "deliveryOrder", "round", "contentAngle", "videoJobAttempt", "videoDispatchRequest",
  "storyboardRun", "storyboardFrame", "machineVideoTask", "machineVideoAutomation", "usageLog", "userUsagePeriod", "batchJob",
  "adminUser", "workspace", "qAReview",
];

const UNIQUE_KEYS: Partial<Record<Table, string[][]>> = {
  videoJob: [["id"], ["logicalJobKey"], ["providerRequestKey"]],
  videoJobAttempt: [["videoJobId", "attempt"]],
  videoDispatchRequest: [["id"], ["userId", "idempotencyKey"]],
  storyboardFrame: [["providerRequestKey"], ["storyboardRunId", "ordinal", "attempt"]],
};

/// 代码新建一行时靠库里的缺省值、自己不写的那些列
const DEFAULTS: Partial<Record<Table, Row>> = {
  videoDispatchRequest: { state: "PROCESSING", quotaConsumedAt: null, responseStatus: null, responseBody: null, completedAt: null },
  videoBrief: { quotaRefundedAt: null, finalVideoId: null, finalVideoUrl: null, brandedVideoUrl: null, errorMessage: null, takedownAt: null },
  finalVideo: { status: "PENDING", previousStitchedVideoUrl: null, ffmpegError: null, finishedAt: null },
  storyboardFrame: { status: "QUEUED", submissionState: "NOT_STARTED", externalTaskId: null, planId: null, errorCode: null, outputAsset: null },
  videoJob: {
    status: "QUEUED", submissionState: "NOT_STARTED", submissionErrorClass: null, submitAttempts: 0, retryCount: 0, pollErrors: 0,
    externalJobId: null, batchJobId: null, replacesJobId: null, supersededAt: null, finishedAt: null, startedAt: null, availableAt: null,
    lastCheckedAt: null, errorMessage: null, userSafeError: null, outputVideoUrl: null, outputThumbUrl: null, quotaRefundedAt: null,
    dispatchQuarantineDecision: null,
  },
};

/** 一条片属于哪一单：派发建出来的走 angle → round，夹具图省事直接写 orderId。 */
function orderOf(store: FilmStore, brief: Row): Row | undefined {
  const angle = store.contentAngle.find((item) => item.id === brief.contentAngleId);
  const round = store.round.find((item) => item.id === angle?.roundId);
  return store.deliveryOrder.find((item) => item.id === (round?.deliveryOrderId ?? brief.orderId));
}

/// 一对一关联：本表的哪一列指向哪张表的 id。contentAngle → round → deliveryOrder 收成一跳（orderOf）
const TO_ONE: Partial<Record<Table, Record<string, { table: Table; key: string }>>> = {
  videoJob: {
    videoBrief: { table: "videoBrief", key: "videoBriefId" },
    batchJob: { table: "batchJob", key: "batchJobId" },
  },
  videoBrief: { finalVideo: { table: "finalVideo", key: "finalVideoId" } },
  storyboardRun: { videoBrief: { table: "videoBrief", key: "videoBriefId" } },
  storyboardFrame: { storyboardRun: { table: "storyboardRun", key: "storyboardRunId" } },
  machineVideoTask: { storyboardRun: { table: "storyboardRun", key: "storyboardRunId" } },
};
/// 一对多关联：对方的哪一列指向本行的 id。查询的 include 里写了条件就按那个条件给（没写条件 = 全给）；
/// 查询没提这个关联时，画面只给当前那张（only）
const TO_MANY: Partial<Record<Table, Record<string, { table: Table; key: string; only?: (row: Row) => boolean }>>> = {
  videoBrief: { videoJobs: { table: "videoJob", key: "videoBriefId" } },
  finalVideo: { segments: { table: "videoJob", key: "finalVideoId" } },
  storyboardRun: { frames: { table: "storyboardFrame", key: "storyboardRunId", only: (frame) => frame.isCurrent } },
};

const and = (values: Tri[]): Tri => (values.includes(false) ? false : values.includes(null) ? null : true);
const or = (values: Tri[]): Tri => (values.includes(true) ? true : values.includes(null) ? null : false);
const not = (value: Tri): Tri => (value === null ? null : !value);
const scalar = (value: unknown) => (value instanceof Date ? value.getTime() : value);

function evalField(value: unknown, condition: unknown): Tri {
  const isNull = value === null || value === undefined;
  if (condition === null) return isNull;
  if (condition instanceof Date || typeof condition !== "object") {
    return isNull ? null : scalar(value) === scalar(condition);
  }
  const { path, ...operators } = condition as Row;
  const target = path ? (path as string[]).reduce<unknown>((node, key) => (node as Row | null | undefined)?.[key], value) : value;
  const missing = target === null || target === undefined;
  return and(
    Object.entries(operators)
      .filter(([, operand]) => operand !== undefined)
      .map(([operator, operand]): Tri => {
        if (operator === "not") return operand === null ? !missing : missing ? null : not(evalField(target, operand));
        if (missing) return operand === null && operator === "equals" ? true : null;
        switch (operator) {
          case "equals": return scalar(target) === scalar(operand);
          case "in": return (operand as unknown[]).some((item) => scalar(item) === scalar(target));
          case "notIn": return !(operand as unknown[]).some((item) => scalar(item) === scalar(target));
          case "lt": return Number(scalar(target)) < Number(scalar(operand));
          case "lte": return Number(scalar(target)) <= Number(scalar(operand));
          case "gt": return Number(scalar(target)) > Number(scalar(operand));
          case "gte": return Number(scalar(target)) >= Number(scalar(operand));
          case "startsWith": return String(target).startsWith(String(operand));
          case "contains": return String(target).includes(String(operand));
          case "array_contains": return [operand].flat().every((item) => (target as unknown[]).includes(item));
          default: throw new Error(`film-db: unsupported operator ${operator}`);
        }
      }),
  );
}

function evalWhere(store: FilmStore, table: Table, row: Row, where: Row | undefined): Tri {
  return and(
    Object.entries(where ?? {})
      .filter(([, condition]) => condition !== undefined)
      .map(([key, condition]): Tri => {
        if (key === "AND") return and([condition].flat().map((item) => evalWhere(store, table, row, item)));
        if (key === "OR") return or((condition as Row[]).map((item) => evalWhere(store, table, row, item)));
        if (key === "NOT") return and([condition].flat().map((item) => not(evalWhere(store, table, row, item))));
        if (table === "videoBrief" && key === "contentAngle") {
          const order = orderOf(store, row);
          return order ? evalWhere(store, "deliveryOrder", order, condition.round.deliveryOrder) : false;
        }
        const one = TO_ONE[table]?.[key];
        if (one) {
          const related = store[one.table].find((item) => item.id === row[one.key]);
          if (condition === null || condition.is === null) return !related;
          return related ? evalWhere(store, one.table, related, condition.is ?? condition) : false;
        }
        const many = TO_MANY[table]?.[key];
        if (many) {
          const related = store[many.table].filter((item) => item[many.key] === row.id);
          const hit = (item: Row, inner: Row) => evalWhere(store, many.table, item, inner) === true;
          return (
            (!condition.some || related.some((item) => hit(item, condition.some))) &&
            (!condition.none || !related.some((item) => hit(item, condition.none))) &&
            (!condition.every || related.every((item) => hit(item, condition.every)))
          );
        }
        if (condition && typeof condition === "object" && !(condition instanceof Date) && key.includes("_") && !(key in row)) {
          /// 组合唯一键：{ userId_periodKey_resource: { … } }
          return evalWhere(store, table, row, condition);
        }
        return evalField(row[key], condition);
      }),
  );
}

function compare(a: unknown, b: unknown, order: unknown): number {
  const { sort, nulls } = typeof order === "string" ? { sort: order, nulls: undefined } : (order as Row);
  const aNull = a === null || a === undefined;
  const bNull = b === null || b === undefined;
  if (aNull || bNull) {
    if (aNull && bNull) return 0;
    const nullsFirst = nulls ? nulls === "first" : sort === "desc";
    return aNull === nullsFirst ? -1 : 1;
  }
  const difference = scalar(a)! < scalar(b)! ? -1 : scalar(a)! > scalar(b)! ? 1 : 0;
  return sort === "desc" ? -difference : difference;
}

function write(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value === Prisma.DbNull) row[key] = null;
    else if (value && typeof value === "object" && "increment" in value) row[key] = Number(row[key] ?? 0) + value.increment;
    else if (value && typeof value === "object" && "decrement" in value) row[key] = Number(row[key] ?? 0) - value.decrement;
    else row[key] = value;
  }
  row.updatedAt = new Date();
}

function view(store: FilmStore, table: Table, row: Row, include?: Row): Row {
  const shown: Row = { ...row };
  if (table === "videoBrief") {
    const order = orderOf(store, row);
    const angle = store.contentAngle.find((item) => item.id === row.contentAngleId);
    shown.contentAngle = { localeNotes: angle?.localeNotes ?? row.localeNotes ?? null, round: { deliveryOrderId: order?.id ?? null, deliveryOrder: order ? { ...order } : null } };
  }
  for (const [name, { table: target, key }] of Object.entries(TO_ONE[table] ?? {})) {
    const related = store[target].find((item) => item.id === row[key]);
    shown[name] = related ? view(store, target, related, include?.[name]?.include) : null;
  }
  for (const [name, { table: target, key, only }] of Object.entries(TO_MANY[table] ?? {})) {
    const asked = include?.[name];
    const wanted = (item: Row) =>
      asked === undefined ? !only || only(item) : !asked?.where || evalWhere(store, target, item, asked.where) === true;
    shown[name] = store[target].filter((item) => item[key] === row.id && wanted(item)).map((item) => ({ ...item }));
  }
  if (table === "deliveryOrder") {
    shown.rounds = [{ angles: store.videoBrief.filter((item) => orderOf(store, item)?.id === row.id).map((item) => ({ videoBrief: view(store, "videoBrief", item) })) }];
  }
  return shown;
}

let sequence = 0;
const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError(`film-db ${code}`, { code, clientVersion: "test" });

function tableClient(store: FilmStore, table: Table, before: (call: FilmDbCall) => Promise<void> | void) {
  const matching = (where?: Row) => store[table].filter((row) => evalWhere(store, table, row, where) === true);
  const select = ({ where, orderBy, take, include }: Row) => {
    const orders = [orderBy ?? []].flat().flatMap((item: Row) => Object.entries(item));
    const rows = [...matching(where)].sort((a, b) => {
      for (const [key, order] of orders) {
        const difference = compare(a[key], b[key], order);
        if (difference !== 0) return difference;
      }
      return 0;
    });
    return rows.slice(0, take ?? rows.length).map((row) => view(store, table, row, include));
  };
  const methods: Record<string, (args: Row) => unknown> = {
    findUnique: (args) => select({ where: args.where, include: args.include, take: 1 })[0] ?? null,
    findUniqueOrThrow: (args) => {
      const row = select({ where: args.where, take: 1 })[0];
      if (!row) throw prismaError("P2025");
      return row;
    },
    findFirst: (args) => select({ ...args, take: 1 })[0] ?? null,
    findMany: (args) => select(args),
    count: (args) => matching(args.where).length,
    create: (args) => {
      const row: Row = { ...DEFAULTS[table], id: `${table}-${++sequence}`, createdAt: new Date(), updatedAt: new Date() };
      write(row, args.data);
      for (const columns of UNIQUE_KEYS[table] ?? []) {
        const clash = store[table].some((item) => columns.every((column) => row[column] != null && item[column] === row[column]));
        if (clash) throw prismaError("P2002");
      }
      store[table].push(row);
      return view(store, table, row);
    },
    update: (args) => {
      const [row] = matching(args.where);
      if (!row) throw prismaError("P2025");
      write(row, args.data);
      return view(store, table, row);
    },
    updateMany: (args) => {
      const rows = matching(args.where);
      for (const row of rows) write(row, args.data);
      return { count: rows.length };
    },
    upsert: (args) => {
      const [row] = matching(args.where);
      if (!row) return methods.create({ data: args.create });
      write(row, args.update);
      return view(store, table, row);
    },
    groupBy: (args) => {
      const [column] = args.by as string[];
      const counts = new Map<unknown, number>();
      for (const row of matching(args.where)) counts.set(row[column], (counts.get(row[column]) ?? 0) + 1);
      return [...counts].map(([value, count]) => ({ [column]: value, _count: { _all: count } }));
    },
  };
  return Object.fromEntries(
    Object.entries(methods).map(([method, run]) => [
      method,
      async (args: Row = {}) => {
        await before({ table, method, args });
        return run(args);
      },
    ]),
  );
}

export interface FilmDbCall {
  table: Table;
  method: string;
  args: Row;
}

export interface FilmDb {
  store: FilmStore;
  /// 每次访问库之前跑一次：在这里插进另一个进程的动作，或抛错模拟数据库抖动
  before: (call: FilmDbCall) => Promise<void> | void;
}

/** 把 db 换成内存实现，测试结束自动还原。没列出来的表不受影响（一碰就报连不上库）。 */
export function installFilmDb(t: TestContext, rows: Partial<FilmStore> = {}): FilmDb {
  const store = Object.fromEntries(TABLES.map((table) => [table, [...(rows[table] ?? [])]])) as unknown as FilmStore;
  const handle: FilmDb = { store, before: () => {} };
  const target = db as unknown as Row;
  const clients = Object.fromEntries(
    TABLES.map((table) => [table, tableClient(store, table, (call) => handle.before(call))]),
  );
  for (const table of TABLES) {
    /// 登录的账号多半由测试自己替身（signIn）：给了行才接管
    if (table === "adminUser" && !rows.adminUser) continue;
    for (const [method, run] of Object.entries(clients[table])) {
      const original = target[table][method];
      target[table][method] = run;
      t.after(() => { target[table][method] = original; });
    }
  }
  const originalTransaction = target.$transaction;
  let chain: Promise<unknown> = Promise.resolve();
  target.$transaction = (operation: (tx: unknown) => Promise<unknown>) => {
    const run = chain.then(async () => {
      const snapshot = structuredClone(store);
      try {
        return await operation(clients);
      } catch (error) {
        Object.assign(store, snapshot);
        throw error;
      }
    });
    chain = run.catch(() => undefined);
    return run;
  };
  t.after(() => { target.$transaction = originalTransaction; });
  return handle;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const PLAN = mockDirectorPlan({
  targetDurationSec: 15,
  segmentSlots: planSegments(15),
  clientBrief: { productName: "Clay mug" },
  productInput: {},
  targetCountry: "CA",
  targetLanguage: "en-CA",
  targetPlatform: "tiktok",
  angle: { title: "Clay mug", hook: "Look at this", narrative: null, type: "OPTIMIZATION", explorationTheme: null, localeNotes: null },
});

/**
 * 第 no 条正在出片的自助片：一单、一条 brief、一个分段、一份等着合成的成片，派发时扣过 1 条 + 1 段；每条片一个商家。
 * 成片写成共两段：另一段一直没到，测试里某一段成功也不会真的去拼接。
 */
export function filmInProgress(
  overrides: { job?: Row; brief?: Row; order?: Row; finalVideo?: Row } = {},
  no = 1,
): Partial<FilmStore> {
  const route = createVideoRouteSnapshot("buddy");
  const userId = `owner-${no}`;
  const submittedAt = minutesAgo(20);
  const periodKey = submittedAt.toISOString().slice(0, 7);
  const charge = (resource: string) => ({
    id: `charge-${no}-${resource}`, userId, resource, amount: 1, createdAt: submittedAt,
    metadata: { requestId: `request-${no}`, phase: "direct_dispatch_authorization" },
  });
  return {
    deliveryOrder: [{
      id: `order-${no}`, createdById: userId, productCategory: "unified_input", status: "RENDERING", errorMessage: null,
      createdBy: { email: "owner@example.test", disabledAt: null }, ...overrides.order,
    }],
    videoBrief: [{
      id: `brief-${no}`, orderId: `order-${no}`, finalVideoId: `final-${no}`, status: "RENDERING", errorMessage: null, takedownAt: null,
      quotaRefundedAt: null, finalVideoUrl: null, brandedVideoUrl: null, aspectRatio: "9:16", directorPlan: PLAN,
      videoGenerationPlan: null, referenceImageUrls: ["https://assets.example.test/mug.png"], targetDurationSec: 15,
      createdAt: submittedAt, updatedAt: submittedAt, ...route, ...overrides.brief,
    }],
    finalVideo: [{
      id: `final-${no}`, status: "PENDING", segmentCount: 2, targetDurationSec: 15, previousStitchedVideoUrl: null, ffmpegError: null,
      finishedAt: null, ...overrides.finalVideo,
    }],
    videoJob: [{
      id: `job-${no}`, videoBriefId: `brief-${no}`, finalVideoId: `final-${no}`, batchJobId: null, segmentIndex: 0, segmentDurationSec: 15,
      replacesJobId: null, supersededAt: null, status: "RUNNING", provider: "SEEDANCE_T2V", submissionState: "ACCEPTED",
      submissionErrorClass: null, submitAttempts: 1, retryCount: 0, providerRequestKey: `job-${no}:attempt:1`, logicalJobKey: `brief-${no}:segment:0`,
      externalJobId: `task-${no}`, providerPlanId: "plan-1", providerUnitPoints: 120, submittedAt, startedAt: submittedAt, availableAt: null,
      timeoutAt: new Date(submittedAt.getTime() + 45 * 60_000), finishedAt: null, lastCheckedAt: null, lastProviderStatus: "queued",
      lastProgress: null, pollErrors: 0, errorMessage: null, userSafeError: null, outputVideoUrl: null, outputThumbUrl: null,
      dispatchQuarantineDecision: null, quotaRefundedAt: null, createdAt: submittedAt, updatedAt: submittedAt, ...route, ...overrides.job,
    }],
    videoDispatchRequest: [{
      id: `request-${no}`, userId, idempotencyKey: "first-try", state: "COMPLETED", createdAt: submittedAt, completedAt: submittedAt,
      quotaConsumedAt: submittedAt, responseBody: { ok: true, briefId: `brief-${no}` },
    }],
    usageLog: [charge("VIDEO_DISPATCH"), charge("SEEDANCE_SEGMENT")],
    userUsagePeriod: ["VIDEO_DISPATCH", "SEEDANCE_SEGMENT"].map((resource) => ({ userId, periodKey, resource, amount: 1 })),
  };
}

/** 几条各自独立的片，只有任务行不同。 */
export function filmsInProgress(jobs: Row[]): Partial<FilmStore> {
  const merged: Partial<FilmStore> = {};
  jobs.forEach((job, index) => {
    for (const [table, rows] of Object.entries(filmInProgress({ job }, index + 1)) as Array<[Table, Row[]]>) {
      merged[table] = [...(merged[table] ?? []), ...rows];
    }
  });
  return merged;
}

/** 这条片此刻一共扣着多少（扣 1 条 + 1 段 = 2；返还之后 = 0）。 */
export function chargedAmount(store: FilmStore): number {
  return store.userUsagePeriod.reduce((sum, row) => sum + Number(row.amount), 0);
}
