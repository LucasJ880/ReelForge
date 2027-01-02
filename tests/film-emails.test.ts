import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";

import { EMAIL_LOCALES, getFilmEmailCopy, toEmailLocale } from "../src/i18n/film-email-copy";
import { db } from "../src/lib/db";
import { rememberAccountLocale } from "../src/lib/services/account-locale-service";
import {
  areFilmEmailsOff,
  FAILED_SETTLE_MS,
  filmEmailMessage,
  filmEmailSettingsUrl,
  filmEmailSkipReason,
  filmEmailsEnabled,
  filmEmailsEnabledFor,
  readFilmEmailToken,
  runFilmEmailTick,
  setFilmEmailsOff,
  type FilmEmailSubject,
} from "../src/lib/services/video-notification-service";

/**
 * 「片子做好了 / 没做成」的邮件：一条片做好只发一封，失败每一轮一封，而且等额度真退回来才发；
 * 机器任务、演示 / 测试 / 停用账号、自己取消的、自己关掉邮件的一律不发；邮件商抽风会重试，但不会发两封。
 */

const ENV = {
  RESEND_API_KEY: "re_test_key",
  EMAIL_FROM: "Aivora <films@aivora.test>",
  APP_BASE_URL: "https://aivora.test/",
  AUTH_SECRET: "test-secret",
  AIVORA_CONTACT_EMAIL: "help@aivora.test",
} as unknown as NodeJS.ProcessEnv;

const START = new Date("2026-12-31T12:00:00.000Z");
const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

type Overrides = {
  film?: Partial<FilmEmailSubject>;
  order?: Record<string, unknown>;
  owner?: Record<string, unknown> | null;
  job?: Record<string, unknown>;
  finishedAt?: Date | null;
};

type Film = FilmEmailSubject & { finalVideo: { status: string; finishedAt: Date | null } };

function film(id: string, overrides: Overrides = {}): Film {
  return {
    id,
    status: "READY_TO_PUBLISH",
    finalVideoUrl: null,
    brandedVideoUrl: null,
    takedownAt: null,
    quotaRefundedAt: null,
    finalVideo: { status: "READY", finishedAt: overrides.finishedAt ?? null },
    videoJobs: [
      { status: "SUCCEEDED", createdAt: at(1), availableAt: null, finishedAt: at(20), replacesJobId: null, submissionErrorClass: null, ...overrides.job },
    ],
    storyboardRun: { machineVideoTask: null },
    contentAngle: {
      round: {
        deliveryOrder: {
          id: `order-${id}`,
          title: "Maple candles, hand-poured in Guelph",
          status: "ROUND_ACTIVE",
          targetLanguage: "en",
          createdBy: overrides.owner === null ? null : { id: "user-1", email: "owner@shop.ca", disabledAt: null, ...overrides.owner },
          ...overrides.order,
        },
      },
    },
    ...overrides.film,
  } as unknown as Film;
}

const ready = (id: string, finishedMinute: number, overrides: Overrides = {}) =>
  film(id, { finishedAt: at(finishedMinute), ...overrides, film: { finalVideoUrl: `https://blob.test/${id}.mp4`, ...overrides.film } });

const failed = (id: string, refundedMinute: number, overrides: Overrides = {}) =>
  film(id, {
    ...overrides,
    job: { status: "FAILED", ...overrides.job },
    film: {
      status: "RENDER_FAILED",
      quotaRefundedAt: at(refundedMinute),
      finalVideo: { status: "PENDING", finishedAt: null },
      ...overrides.film,
    } as unknown as Partial<FilmEmailSubject>,
  });

type Row = {
  id: string;
  videoBriefId: string;
  orderId: string;
  userId: string;
  kind: string;
  round: number;
  state: string;
  attempts: number;
  nextAttemptAt: Date;
  claimedAt: Date | null;
  sentAt: Date | null;
  lastError: string | null;
  createdAt: Date;
};

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, rule]) => {
    const value = row[key];
    if (rule === null || typeof rule !== "object" || rule instanceof Date) return value === rule;
    return Object.entries(rule as Record<string, unknown>).every(([op, bound]) => {
      if (op === "in") return (bound as unknown[]).includes(value);
      if (value === null || value === undefined) return false;
      if (op === "gte") return (value as Date) >= (bound as Date);
      if (op === "lte") return (value as Date) <= (bound as Date);
      if (op === "lt") return (value as Date) < (bound as Date);
      throw new Error(`unsupported operator ${op}`);
    });
  });
}

/** 只实现这个服务用到的那几个查询；查询条件照真的判，不是见谁都给。 */
type Setting = { locale?: string | null; filmEmailsOff?: boolean };

function fakeDb(t: TestContext, films: Film[], setting: Setting | null = null) {
  const rows: Row[] = [];
  const table: Record<string, unknown> = {
    findUnique: async ({ where }: { where: { videoBriefId_kind_round: Record<string, unknown> } }) =>
      rows.find((row) => matches(row, where.videoBriefId_kind_round)) ?? null,
    findMany: async ({ where, take = 1000 }: { where: Record<string, unknown>; take?: number }) =>
      rows.filter((row) => matches(row, where)).slice(0, take).map((row) => ({ ...row })),
    createMany: async ({ data }: { data: Array<Partial<Row>> }) => {
      const fresh = data.filter(
        (row) => !rows.some((old) => old.videoBriefId === row.videoBriefId && old.kind === row.kind && old.round === row.round),
      );
      for (const row of fresh) {
        rows.push({
          id: `n${rows.length + 1}`, state: "PENDING", attempts: 0, nextAttemptAt: START, claimedAt: null, sentAt: null,
          lastError: null, createdAt: START, ...row,
        } as Row);
      }
      return { count: fresh.length };
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const hit = rows.filter((row) => matches(row, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    },
  };
  const briefs: Record<string, unknown> = {
    findMany: async ({ where }: { where: { finalVideo?: Record<string, unknown>; quotaRefundedAt?: Record<string, unknown> } }) =>
      films.filter((item) =>
        where.finalVideo
          ? matches(item.finalVideo, where.finalVideo)
          : matches(item as unknown as Record<string, unknown>, { quotaRefundedAt: where.quotaRefundedAt }),
      ),
    findUnique: async ({ where }: { where: { id: string } }) => films.find((item) => item.id === where.id) ?? null,
  };
  const settings: Record<string, unknown> = {
    findUnique: async () => (setting ? { locale: setting.locale ?? null, filmEmailsOff: setting.filmEmailsOff ?? false } : null),
    upsert: async ({ create, update }: { create: Setting; update: Setting }) => {
      setting = setting ? Object.assign(setting, update) : create;
    },
  };
  for (const [model, fake] of [[db.videoNotification, table], [db.videoBrief, briefs], [db.accountSetting, settings]] as const) {
    const target = model as unknown as Record<string, unknown>;
    for (const [name, method] of Object.entries(fake)) {
      const original = target[name];
      target[name] = method;
      t.after(() => {
        target[name] = original;
      });
    }
  }
  return { rows, emails: () => rows.filter((row) => row.kind !== "START"), table };
}

type Mail = { key: string; to: string[]; subject: string; text: string; html: string; reply_to: string; headers: Record<string, string> };

function mailbox(statuses: number[] = []) {
  const mails: Mail[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    mails.push({ key: headers["Idempotency-Key"], ...(JSON.parse(String(init.body)) as Omit<Mail, "key">) });
    return new Response("{}", { status: statuses.shift() ?? 200 });
  }) as unknown as typeof fetch;
  return { mails, fetchImpl };
}

const tick = (minute: number, fetchImpl: typeof fetch, env = ENV) => runFilmEmailTick({ now: at(minute), env, fetchImpl });

/** 功能第一次开跑：记下起点，那之前出的片不补发。 */
async function firstRun(fetchImpl: typeof fetch) {
  await tick(0, fetchImpl);
}

test("做好了：一条片只发一封，写清片名、给一个直达链接；之后换字幕、重做一段都不再发", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(ready("film-a", 22));
  assert.deepEqual(await tick(23, fetchImpl), { outcome: "ok", queued: 1, sent: 1, skipped: 0, retrying: 0, failed: 0 });
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ["owner@shop.ca"]);
  assert.equal(mails[0].subject, "Your video is ready: Maple candles, hand-poured in Guelph");
  assert.match(mails[0].text, /https:\/\/aivora\.test\/app\/library\/order-film-a\n/);
  assert.match(mails[0].html, /href="https:\/\/aivora\.test\/app\/library\/order-film-a"/);
  assert.equal(mails[0].reply_to, "help@aivora.test");
  assert.equal(mails[0].key, "aivora-film-a-READY-0");
  assert.equal(store.emails()[0].state, "SENT");

  films[0].finalVideo.finishedAt = at(90);
  await tick(91, fetchImpl);
  assert.equal(mails.length, 1, "re-assembled: same film, no second email");
});

test("没做成：额度退回满 5 分钟才发，写明没有用掉额度、怎么再来；同一轮只发一封", async (t) => {
  const films: Film[] = [];
  fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(failed("film-b", 30));
  await tick(33, fetchImpl);
  assert.equal(mails.length, 0, "the merchant may be on the page pressing retry right now");
  await tick(35, fetchImpl);
  await tick(36, fetchImpl);
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /^We couldn't make your video: /);
  /// 2027-01-01：套餐按「每月几条视频」算，信里也这么说，不再说 credit
  assert.match(mails[0].text, /doesn't count toward your videos this month/);
  assert.match(mails[0].text, /see what you can do next/);
  assert.equal(mails[0].key, "aivora-film-b-FAILED-0");
});

test("重试后又失败：下一轮各有自己的一封；重试后做成了：只多一封「做好了」", async (t) => {
  const films: Film[] = [];
  fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(failed("film-c", 30));
  await tick(36, fetchImpl);
  /// 点了重试：额度重新扣上，退款标记清掉，又在跑
  films[0] = failed("film-c", 30, { job: { status: "RUNNING" }, film: { quotaRefundedAt: null, status: "RENDERING" } });
  await tick(40, fetchImpl);
  assert.equal(mails.length, 1);
  films[0] = failed("film-c", 60);
  await tick(66, fetchImpl);
  films[0] = ready("film-c", 90, { job: { finishedAt: at(88) } });
  await tick(91, fetchImpl);
  await tick(92, fetchImpl);
  assert.deepEqual(mails.map((mail) => mail.key), ["aivora-film-c-FAILED-0", "aivora-film-c-FAILED-1", "aivora-film-c-READY-0"]);
});

test("功能上线之前出的片不补发：老片今天换了字幕、刚退过款的旧单都不发", async (t) => {
  const films = [
    ready("old-film", -60, { job: { finishedAt: at(-70) } }),
    failed("old-failure", -10),
  ];
  fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films[0].finalVideo.finishedAt = at(5);
  await tick(6, fetchImpl);
  assert.equal(mails.length, 0);
});

test("很久以前卡住、上线后才被收尾退额度的片：不突然来信说没做成；今天点过重试的照常发", () => {
  const DAY = 24 * 60;
  const reason = (job: Record<string, unknown>) => filmEmailSkipReason("FAILED", failed("a", 5, { job }), at(60), START);
  assert.equal(reason({ createdAt: at(-9 * DAY) }), "too_old");
  assert.equal(reason({ createdAt: at(-90) }), null, "上线前一个半小时交的片，人还在等");
  assert.equal(reason({ createdAt: at(-9 * DAY), availableAt: at(-90) }), null, "重试沿用原来那一行，看的是这一轮从什么时候开始");
  /// 片子是九天前拍的，今天改字幕重新合成没成：人在等，照常发
  const recomposed = failed("a", 5, { job: { status: "SUCCEEDED", createdAt: at(-9 * DAY) }, film: { finalVideo: { status: "FAILED", startedAt: at(-30) } } as never });
  assert.equal(filmEmailSkipReason("FAILED", recomposed, at(60), START), null);
  const longAgo = failed("a", 5, { job: { status: "SUCCEEDED", createdAt: at(-9 * DAY) }, film: { finalVideo: { status: "FAILED", startedAt: at(-8 * DAY) } } as never });
  assert.equal(filmEmailSkipReason("FAILED", longAgo, at(60), START), "too_old");
});

test("不该发的：机器任务、演示 / 测试 / 停用账号、没有主人的单、自己取消的、整单取消的、已下架的", () => {
  const now = at(60);
  const reasons = (kind: "READY" | "FAILED", item: Film) => filmEmailSkipReason(kind, item, now, START);
  assert.equal(reasons("READY", ready("a", 30)), null);
  assert.equal(reasons("FAILED", failed("a", 30)), null);
  const machine = { film: { storyboardRun: { machineVideoTask: { id: "task-1" } } } } as unknown as Overrides;
  assert.equal(reasons("READY", ready("a", 30, machine)), "machine_task");
  assert.equal(reasons("FAILED", failed("a", 30, machine)), "machine_task");
  for (const email of ["demo@aivora.app", "qa-1@example.test"]) {
    assert.equal(reasons("READY", ready("a", 30, { owner: { email } })), "no_recipient", email);
  }
  assert.equal(reasons("READY", ready("a", 30, { owner: { disabledAt: at(1) } })), "no_recipient");
  assert.equal(reasons("READY", ready("a", 30, { owner: null })), "no_recipient");
  assert.equal(reasons("FAILED", failed("a", 30, { order: { status: "CANCELLED" } })), "withdrawn");
  assert.equal(reasons("READY", ready("a", 30, { film: { takedownAt: at(31) } })), "withdrawn");
  assert.equal(
    reasons("FAILED", failed("a", 30, { job: { status: "CANCELLED", submissionErrorClass: "customer_cancelled" } })),
    "cancelled",
  );
});

test("同一时刻不会两封都发：有成片就不说没做成；没成片就不说做好了；还在重投的不说没做成", () => {
  const now = at(60);
  const both = failed("a", 30, { film: { finalVideoUrl: "https://blob.test/a.mp4" } });
  assert.equal(filmEmailSkipReason("FAILED", both, now, START), "delivered");
  assert.equal(filmEmailSkipReason("READY", failed("a", 30), now, START), "not_delivered");
  /// 供应商退点后系统自己又交了一次：任务行还在跑
  const retrying = failed("a", 30, { job: { status: "RUNNING", submissionErrorClass: "auto_retry_scheduled:refunded" } });
  assert.equal(filmEmailSkipReason("FAILED", retrying, now, START), "retried");
  /// 字幕没加成：段都好着，失败记在成片上
  const captions = failed("a", 30, {
    job: { status: "SUCCEEDED" },
    film: { status: "RENDERING", finalVideo: { status: "FAILED" } } as unknown as Partial<FilmEmailSubject>,
  });
  assert.equal(filmEmailSkipReason("FAILED", captions, now, START), null);
});

test("在退订页关掉这类邮件：排进了队也不发；再打开就照常收，账号的语言不受影响", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films, { locale: "zh-CN" });
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  await setFilmEmailsOff("owner-1", true);
  assert.equal(await areFilmEmailsOff("owner-1"), true);
  films.push(ready("film-d", 22));
  assert.equal((await tick(23, fetchImpl)).skipped, 1);
  await tick(24, fetchImpl);
  assert.equal(mails.length, 0);
  assert.deepEqual([store.emails()[0].state, store.emails()[0].lastError], ["SKIPPED", "opted_out"]);

  await setFilmEmailsOff("owner-1", false);
  films.push(ready("film-e", 25));
  await tick(26, fetchImpl);
  assert.deepEqual(mails.map((mail) => /lang="([^"]+)"/.exec(mail.html)?.[1]), ["zh-Hans"]);
});

test("语言：先看账号设置，再看这条片提交时的界面语言，都没有用英文", async (t) => {
  const films: Film[] = [];
  const setting: { locale: string | null } = { locale: "zh-CN" };
  fakeDb(t, films, setting);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(ready("film-1", 22));
  await tick(23, fetchImpl);
  setting.locale = null;
  films.push(ready("film-2", 24, { order: { targetLanguage: "fr" } }), ready("film-3", 24, { order: { targetLanguage: "" } }));
  await tick(25, fetchImpl);
  assert.deepEqual(
    mails.map((mail) => [/lang="([^"]+)"/.exec(mail.html)?.[1], mail.subject.split(/[:：]/)[0].trim()]),
    [["zh-Hans", "视频做好了"], ["fr-CA", "Votre vidéo est prête"], ["en-CA", "Your video is ready"]],
  );
});

test("邮件商不收：隔得越来越久地再试，前后约 16 小时；都不行才放弃，并告诉团队一次；每次都用同一个去重键", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films);
  const { mails, fetchImpl } = mailbox(Array.from({ length: 20 }, () => 500));
  const alerts: string[] = [];
  t.mock.method(console, "error", (line: unknown) => void (String(line).startsWith("[ops-alert]") && alerts.push(String(line))));
  await firstRun(fetchImpl);
  films.push(ready("film-e", 22));
  const sentAtMinutes: number[] = [];
  for (let minute = 23; minute < 23 + 17 * 60; minute += 1) {
    const before = mails.length;
    await tick(minute, fetchImpl);
    if (mails.length > before) sentAtMinutes.push(minute - 23);
  }
  assert.deepEqual(sentAtMinutes, [0, 1, 6, 36, 96, 216, 456, 936]);
  assert.equal(new Set(mails.map((mail) => mail.key)).size, 1);
  assert.deepEqual([store.emails()[0].state, store.emails()[0].lastError], ["FAILED", "provider_refused"]);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /film_email_given_up[^]*provider_refused/u);
});

test("邮件商过了两个小时恢复：那时做好的片照样收到信（以前 36 分钟就放弃了）", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films);
  const { mails, fetchImpl } = mailbox([500, 500, 500, 500, 500]);
  await firstRun(fetchImpl);
  films.push(ready("film-late", 22));
  for (let minute = 23; minute < 23 + 4 * 60; minute += 1) await tick(minute, fetchImpl);
  assert.equal(store.emails()[0].state, "SENT");
  assert.equal(mails.length, 6);
});

test("发到一半实例没了：十分钟后放回队里重发，去重键不变；等待期间片子下架了就不再发", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(ready("film-f", 22), ready("film-g", 22));
  await tick(23, fetchImpl);
  for (const row of store.emails()) Object.assign(row, { state: "SENDING", claimedAt: at(23), sentAt: null });
  films[1].takedownAt = at(24);
  await tick(30, fetchImpl);
  assert.equal(mails.length, 2, "still somebody else's");
  await tick(34, fetchImpl);
  assert.deepEqual(mails.map((mail) => mail.key), ["aivora-film-f-READY-0", "aivora-film-g-READY-0", "aivora-film-f-READY-0"]);
  assert.deepEqual(store.emails().map((row) => row.state), ["SENT", "SKIPPED"]);
});

test("两个实例同时跑：抢占成功的那个发，另一个跳过", async (t) => {
  const films: Film[] = [];
  const store = fakeDb(t, films);
  const { mails, fetchImpl } = mailbox();
  await firstRun(fetchImpl);
  films.push(ready("film-h", 22));
  const claim = store.table.updateMany as (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
  (db.videoNotification as unknown as Record<string, unknown>).updateMany = async (args: Parameters<typeof claim>[0]) => {
    /// 别人刚刚抢走了同一行
    if (args.data.state === "SENDING") await claim(args);
    return claim(args);
  };
  const result = await tick(23, fetchImpl);
  assert.equal(result.sent, 0);
  assert.equal(mails.length, 0);
});

test("表还没建：空操作，不发信、不报错；没配发信或关了总闸：连库都不碰", async (t) => {
  const store = fakeDb(t, [ready("film-i", 1)]);
  const { mails, fetchImpl } = mailbox();
  const boom = async () => {
    throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  };
  (db.videoNotification as unknown as Record<string, unknown>).findUnique = boom;
  assert.equal((await tick(2, fetchImpl)).outcome, "no_table");
  for (const env of [{ ...ENV, VIDEO_EMAIL_NOTIFICATIONS: "off" }, { ...ENV, RESEND_API_KEY: "" }]) {
    assert.equal((await tick(3, fetchImpl, env as NodeJS.ProcessEnv)).outcome, "disabled");
  }
  assert.equal(mails.length, 0);
  assert.equal(store.rows.length, 0);
});

test("开关：配好发信、站点地址和签名密钥才开；演示账号和关掉了的账号不承诺发邮件；查不到一律当不会", async (t) => {
  assert.equal(filmEmailsEnabled(ENV), true);
  for (const missing of ["RESEND_API_KEY", "EMAIL_FROM", "APP_BASE_URL", "AUTH_SECRET"]) {
    assert.equal(filmEmailsEnabled({ ...ENV, [missing]: undefined } as NodeJS.ProcessEnv), false, missing);
  }
  for (const off of ["off", "0", "FALSE", "no"]) {
    assert.equal(filmEmailsEnabled({ ...ENV, VIDEO_EMAIL_NOTIFICATIONS: off } as NodeJS.ProcessEnv), false, off);
  }
  assert.equal(filmEmailsEnabled({ ...ENV, VIDEO_EMAIL_NOTIFICATIONS: "on" } as NodeJS.ProcessEnv), true);

  const setting = { filmEmailsOff: false };
  fakeDb(t, [], setting);
  const owner = { id: "user-1", email: "owner@shop.ca" };
  assert.equal(await filmEmailsEnabledFor(owner, ENV), true);
  assert.equal(await filmEmailsEnabledFor({ id: "user-2", email: "demo@aivora.app" }, ENV), false);
  setting.filmEmailsOff = true;
  assert.equal(await filmEmailsEnabledFor(owner, ENV), false);
  (db.accountSetting as unknown as Record<string, unknown>).findUnique = async () => {
    throw new Error("database away");
  };
  assert.equal(await filmEmailsEnabledFor(owner, ENV), false);
});

test("关闭邮件的链接：签死在账号上；改一个字、换个账号、换把密钥都不认", () => {
  const url = new URL(filmEmailSettingsUrl("user-1", "fr-CA", ENV) ?? "");
  assert.equal(`${url.origin}${url.pathname}`, "https://aivora.test/privacy/film-emails");
  assert.equal(url.searchParams.get("lang"), "fr-CA");
  const token = url.searchParams.get("t") ?? "";
  assert.equal(readFilmEmailToken(token, ENV), "user-1");
  assert.equal(readFilmEmailToken(token.replace("user-1", "user-2"), ENV), null);
  assert.equal(readFilmEmailToken(token.slice(0, -1), ENV), null);
  assert.equal(readFilmEmailToken(token, { ...ENV, AUTH_SECRET: "other" } as NodeJS.ProcessEnv), null);
  for (const junk of ["", ".", "user-1", "user-1."]) assert.equal(readFilmEmailToken(junk, ENV), null, junk);
});

test("正文：纯文本和 HTML 说的是同一件事；片名里的尖括号转义；三种语言都不带占位符和供应商名", () => {
  for (const locale of EMAIL_LOCALES) {
    for (const kind of ["READY", "FAILED"] as const) {
      const message = filmEmailMessage({
        to: "owner@shop.ca",
        kind,
        locale,
        title: 'Tea & <b>"honey"</b>\nsecond line',
        filmUrl: "https://aivora.test/app/library/order-1",
        settingsUrl: "https://aivora.test/privacy/film-emails?t=a.b&lang=en-CA",
        contact: "help@aivora.test",
      });
      const html = message.html ?? "";
      /// 2027-01-02：邮件换成全站共用的版式，有了颜色（都从 tokens.css 来，email-template.test.ts 查）。这里只看写给人读的字
      const all = `${message.subject}\n${message.text}\n${html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/ (?:style|class)="[^"]*"/g, "")}`;
      /// 语言标记和网站、别的邮件是同一套（中文是 zh-Hans）
      assert.match(html, new RegExp(`<html lang="${locale === "zh-CN" ? "zh-Hans" : locale}">`));
      assert.doesNotMatch(html, /<b>/);
      assert.match(html, /Tea &amp; &lt;b&gt;&quot;honey&quot;&lt;\/b&gt;/);
      assert.doesNotMatch(all, /[{}]|undefined|Shuyu|Seedance/i);
      assert.doesNotMatch(message.subject, /\n/);
      for (const part of [message.text, html.replace(/&amp;/g, "&")]) {
        assert.ok(part.includes("https://aivora.test/app/library/order-1"));
        assert.ok(part.includes("https://aivora.test/privacy/film-emails?t=a.b&lang=en-CA"));
        assert.ok(part.includes("help@aivora.test"));
      }
      assert.deepEqual(message.headers, { "List-Unsubscribe": "<https://aivora.test/privacy/film-emails?t=a.b&lang=en-CA>" });
    }
  }
});

/// 2027-01-02：信里写的联系邮箱还挂在另一家公司的域名上，商家会以为自己的来信交给了卖窗帘的；每封信也没说是谁写来的
test("成片邮件的页脚：联系邮箱是关联公司的就跟一句说明；最后一行说这是谁写来的——纯文本和 HTML 都有", () => {
  const notes = {
    "en-CA": "SunnyShutter is our affiliate; your message reaches the Aivora team.",
    "fr-CA": "SunnyShutter est une entreprise affiliée à Aivora; votre message parvient à notre équipe.",
    "zh-CN": "SunnyShutter 是我们的关联公司，现在先用它的邮箱收信。",
  } as const;
  const closing = {
    "en-CA": "Aivora makes video ads from product photos. Designed and developed in Canada.",
    "fr-CA": "Aivora transforme des photos de produits en publicités vidéo. Conçu et développé au Canada.",
    "zh-CN": "Aivora 用商品照片做视频广告，在加拿大设计开发。",
  } as const;
  for (const locale of EMAIL_LOCALES) {
    for (const kind of ["READY", "FAILED"] as const) {
      const mail = (contact: string) =>
        filmEmailMessage({ to: "owner@shop.ca", kind, locale, title: "Clay mug", filmUrl: "https://aivora.test/app/library/o", settingsUrl: "https://aivora.test/privacy/film-emails?t=a", contact });
      const affiliated = mail("lucas@sunnyshutter.ca");
      const html = (affiliated.html ?? "").replace(/&#39;/g, "'");
      assert.ok(affiliated.text.includes(notes[locale]), `${locale} ${kind} text`);
      assert.ok(html.includes(notes[locale]), `${locale} ${kind} html`);
      assert.equal(affiliated.text.split("\n").at(-1), closing[locale]);
      assert.ok(html.includes(closing[locale]));
      assert.ok(html.indexOf(closing[locale]) > html.indexOf("privacy/film-emails"), "收尾那一句在退订链接后面，是最后一行");
      const own = mail("hello@aivora.ca");
      assert.doesNotMatch(`${own.text}${own.html}`, /SunnyShutter/);
      assert.equal(own.text.split("\n").at(-1), closing[locale]);
    }
  }
});

test("片名里的网址不进邮件：拿别人的邮箱注册，也没法让我们替他寄链接；普通的字照写", () => {
  const mail = (title: string) =>
    filmEmailMessage({
      to: "owner@shop.ca",
      kind: "READY",
      locale: "en-CA",
      title,
      filmUrl: "https://aivora.test/app/library/order-1",
      settingsUrl: "https://aivora.test/privacy/film-emails?t=a.b&lang=en-CA",
      contact: "help@aivora.test",
    });
  for (const [written, shown] of [
    ["Your parcel is held, pay at https://evil.example/pay?id=1", "Your parcel is held, pay at"],
    ["Claim it on evil-prizes.xyz/now today", "Claim it on today"],
    ["WWW.EVIL.COM soap", "soap"],
    ["evil.com", "Aivora"],
    ["Win at evil．com/win today", "Win at today"],
    /// 分不清是网址还是漏了空格的：拆开，字都留着
    ["Free gift at Evil.Com/win", "Free gift at Evil. Com/win"],
    ["Free gift at eViL.cOm", "Free gift at eViL. cOm"],
    ["领奖请访问evil.com领奖", "领奖请访问evil. com领奖"],
    ["Savon artisanal.Fait à la main", "Savon artisanal. Fait à la main"],
    /// 平常带点的字不动
    ["Tea tin No.5, 3.5oz, $12.50", "Tea tin No.5, 3.5oz, $12.50"],
    ["Honey from B.C. and P.E.I., L.L. Bean tote", "Honey from B.C. and P.E.I., L.L. Bean tote"],
    ["便携榨汁杯，350ml，USB-C 充电", "便携榨汁杯，350ml，USB-C 充电"],
  ]) {
    const message = mail(written!);
    assert.equal(message.subject, `Your video is ready: ${shown}`);
    assert.ok(message.text.includes(`“${shown}”`), message.text);
    /// 收件软件不会把它变成链接
    assert.doesNotMatch(`${message.subject}${message.text}${message.html}`, /evil\.\p{L}/iu);
  }
});

test("法语按魁北克的写法：问号前不空格，冒号前与 « » 里是不换行空格", () => {
  const text = JSON.stringify(getFilmEmailCopy("fr-CA"));
  assert.doesNotMatch(text, / [:?!;»]|« /);
  assert.match(text, /\u00a0:/);
});

test("界面语言换成邮件语言；记住账号语言时认不出的不写、表没建不报错", async (t) => {
  assert.deepEqual(["en-US", "en", "fr-CA", "fr", "zh-CN", "zh", "de", "", null].map(toEmailLocale), [
    "en-CA", "en-CA", "fr-CA", "fr-CA", "zh-CN", "zh-CN", null, null, null,
  ]);
  const writes: unknown[] = [];
  const settings = db.accountSetting as unknown as Record<string, unknown>;
  const original = settings.upsert;
  t.after(() => {
    settings.upsert = original;
  });
  settings.upsert = async (args: unknown) => {
    writes.push(args);
  };
  await rememberAccountLocale("user-1", "en-US");
  await rememberAccountLocale("user-1", "de-DE");
  assert.deepEqual(writes, [{ where: { userId: "user-1" }, create: { userId: "user-1", locale: "en-US" }, update: { locale: "en-US" } }]);
  settings.upsert = async () => {
    throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
  };
  await rememberAccountLocale("user-1", "fr-CA");
});

test("额度没退回来之前绝不说「没有用掉额度」", () => {
  const unrefunded = failed("a", 30, { film: { quotaRefundedAt: null } });
  assert.equal(filmEmailSkipReason("FAILED", unrefunded, at(600), START), "retried");
  const justRefunded = failed("a", 30);
  assert.equal(filmEmailSkipReason("FAILED", justRefunded, new Date(at(30).getTime() + FAILED_SETTLE_MS - 1), START), "not_settled");
});
