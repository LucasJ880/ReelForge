import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { Prisma } from "@prisma/client";

import { LOCALES, type Locale } from "../src/i18n/config";
import { db } from "../src/lib/db";
import { DEFAULT_CONTACT_EMAIL } from "../src/lib/config/contact";
import { EMAIL_SENDER_LINE } from "../src/lib/services/email-template";
import {
  notifyLeadWroteAgain,
  notifyNewLead,
  notifyPilotApplication,
  passwordResetEmailMessage,
  runAfterResponse,
  safeSubject,
  sendEmail,
} from "../src/lib/services/notification-service";

/**
 * D8 通知回归：没配 key 只记日志；配了才直接调 Resend REST；成功才写 notifiedAt
 * （条件更新防重复）；任何失败都不抛——表单提交永远不被邮件拖住。
 */

function patch(t: TestContext, model: unknown, patches: Record<string, unknown>) {
  const target = model as Record<string, unknown>;
  const originals: Record<string, unknown> = {};
  for (const key of Object.keys(patches)) {
    originals[key] = target[key];
    target[key] = patches[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) target[key] = originals[key];
  });
}

const CONFIGURED = {
  RESEND_API_KEY: "re_test_key",
  EMAIL_FROM: "Aivora <leads@aivora.test>",
  AIVORA_FOUNDER_EMAIL: "founder@aivora.test",
  APP_BASE_URL: "https://aivora.test/",
} as unknown as NodeJS.ProcessEnv;

const NOW = new Date("2026-10-25T15:00:00.000Z");

function leadRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "lead-1",
    name: "王女士\r\nBcc: attacker@example.com",
    phone: "+1 416 555 0100",
    email: null,
    serviceInterest: "电动卷帘",
    preferredTime: "weekday_evening",
    selfReportedSource: "instagram",
    message: "3 扇窗",
    source: "tracked_link",
    notifiedAt: null,
    trackedLink: { label: "IG 主页链接", channel: "ig_bio" },
    workspace: { name: "Sunny Shutter", owner: { id: "owner-1", email: "owner@sunnyshutter.test", disabledAt: null } },
    ...overrides,
  };
}

/** 商家账号上记着哪种语言；null = 从来没记过。 */
function ownerLocale(t: TestContext, locale: Locale | null) {
  const asked: unknown[] = [];
  patch(t, db.accountSetting, {
    findUnique: async (args: { where: unknown }) => {
      asked.push(args.where);
      return { locale };
    },
  });
  return asked;
}

function recordingFetch(response: { ok: boolean; status: number } | Error) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (response instanceof Error) throw response;
    return new Response(null, { status: response.status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

test("没配 RESEND_API_KEY / EMAIL_FROM：不发信、不查库、不抛", async (t) => {
  patch(t, db.lead, {
    findUnique: async () => {
      throw new Error("must not query when email is not configured");
    },
  });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  assert.deepEqual(await notifyNewLead("lead-1", { env: {} as NodeJS.ProcessEnv, fetchImpl }), { sent: false, reason: "not_configured" });
  assert.deepEqual(
    await notifyPilotApplication("pilot-1", { env: { RESEND_API_KEY: "k" } as unknown as NodeJS.ProcessEnv, fetchImpl }),
    { sent: false, reason: "not_configured" },
  );
  assert.equal(calls.length, 0);
});

/// 2026-12-31：取消给创始人的密送。访客同意的是「这家店可以联系我」，他的姓名、电话、留言不抄给任何别的人
test("🔴 新询盘：只发给商家，不密送、不抄送；纯文本正文；主题去换行；成功后条件写 notifiedAt", async (t) => {
  const stamps: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  ownerLocale(t, "zh-CN");
  patch(t, db.lead, {
    findUnique: async () => leadRow(),
    updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      stamps.push(args);
      return { count: 1 };
    },
  });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl, now: NOW }), { sent: true });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer re_test_key");
  const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
  assert.deepEqual(body.to, ["owner@sunnyshutter.test"]);
  assert.equal("bcc" in body || "cc" in body, false, "nobody else receives the shopper's details");
  assert.equal("reply_to" in body, false, "只留了电话：不拿我们的邮箱当回信地址，回信里有客人的资料");
  assert.match(String(body.text), /客人只留了电话，回复这封邮件他收不到/);
  assert.doesNotMatch(String(calls[0].init.body), /founder@aivora\.test/);
  assert.equal(body.from, "Aivora <leads@aivora.test>");
  assert.doesNotMatch(String(body.subject), /[\r\n]/);
  /// 2027-01-02：带版式的那一份和纯文本说同一回事，也是商家自己的语言
  const html = String(body.html);
  assert.match(html, /<html lang="zh-Hans">/);
  for (const part of ["+1 416 555 0100", "IG 主页链接", "客人只留了电话，回复这封邮件他收不到", 'href="https://aivora.test/app/leads"']) {
    assert.ok(html.includes(part), part);
  }
  assert.match(String(body.text), /\+1 416 555 0100/);
  assert.match(String(body.text), /IG 主页链接/);
  assert.match(String(body.text), /https:\/\/aivora\.test\/app\/leads/);
  assert.deepEqual(stamps, [{ where: { id: "lead-1", notifiedAt: null }, data: { notifiedAt: NOW } }]);
});

/// 2027-01-01：一封信只用商家自己的语言。原来每个标签中英都写一遍，说法语的商家两种都要猜
test("🔴 新询盘用商家账号的语言写：主题、标签、来源都是同一种；没记过语言、表还没建都用英文", async (t) => {
  const row = leadRow({ name: "Jeanne Roy", email: "jeanne@example.com", serviceInterest: "Toile motorisée", message: "3 fenêtres", trackedLink: { label: "Bio", channel: "ig_bio" } });
  patch(t, db.lead, { findUnique: async () => row, updateMany: async () => ({ count: 1 }) });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  const send = async () => {
    assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl, now: NOW }), { sent: true });
    const body = JSON.parse(String(calls.at(-1)?.init.body)) as { subject: string; text: string; reply_to?: string };
    assert.equal(body.reply_to, "jeanne@example.com", "商家点「回复」直接写给客人");
    return body;
  };

  const expected: Record<Locale, { subject: string; lines: string[] }> = {
    "en-US": {
      subject: "New inquiry: Jeanne Roy · Toile motorisée",
      lines: ["New inquiry for Sunny Shutter", "Phone: +1 416 555 0100", "Best time: Weekday evening", "Heard about you from: Instagram", "Source: Tracked link · Bio · Instagram bio", "If you reply to this email, your answer goes to jeanne@example.com."],
    },
    "fr-CA": {
      subject: "Nouvelle demande\u00a0: Jeanne Roy · Toile motorisée",
      // 「追踪链接」跟隐私政策用同一个词：lien suivi 会读成「点过的链接」
      lines: ["Nouvelle demande pour Sunny Shutter", "Téléphone\u00a0: +1 416 555 0100", "Meilleur moment\u00a0: En semaine, le soir", "Comment cette personne a entendu parler de vous\u00a0: Instagram", "Source\u00a0: Lien de suivi · Bio · Bio Instagram", "Si vous répondez à ce courriel, votre réponse va à jeanne@example.com."],
    },
    "zh-CN": {
      subject: "新询盘：Jeanne Roy · Toile motorisée",
      lines: ["Sunny Shutter 收到一条新询盘", "电话：+1 416 555 0100", "方便的时间：工作日晚上", "从哪里知道你：Instagram", "来源：追踪链接 · Bio · IG 主页", "直接回复这封邮件，会发到客人的邮箱 jeanne@example.com。"],
    },
  };
  for (const locale of LOCALES) {
    const asked = ownerLocale(t, locale);
    const { subject, text } = await send();
    assert.deepEqual(asked, [{ userId: "owner-1" }], "the owner's own setting decides");
    assert.equal(subject, expected[locale].subject);
    for (const line of expected[locale].lines) assert.ok(text.split("\n").includes(line), `${locale}: ${line}\n${text}`);
    if (locale !== "zh-CN") assert.doesNotMatch(`${subject}${text}`, /[㐀-鿿！-｠]/, `${locale} email has no Chinese`);
    /// 最后两行：去哪一页看，和这封信是谁写来的（2027-01-02 起每封写给商家的信都以这一句收尾）
    assert.deepEqual(text.split("\n").slice(-3), ["https://aivora.test/app/leads", "", EMAIL_SENDER_LINE[locale]]);
    assert.doesNotMatch(text, /[{}]|undefined|null/);
  }

  ownerLocale(t, null);
  assert.equal((await send()).subject, expected["en-US"].subject);
  patch(t, db.accountSetting, {
    findUnique: async () => {
      throw new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "test" });
    },
  });
  assert.equal((await send()).subject, expected["en-US"].subject);
});

test("已通知过的询盘不重复发", async (t) => {
  patch(t, db.lead, { findUnique: async () => leadRow({ notifiedAt: new Date() }) });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl }), { sent: false, reason: "already_notified" });
  assert.equal(calls.length, 0);
});

test("Resend 拒收或网络异常：不写 notifiedAt、不抛（留给角标与每日汇总兜底）", async (t) => {
  let stamped = 0;
  ownerLocale(t, null);
  patch(t, db.lead, {
    findUnique: async () => leadRow(),
    updateMany: async () => {
      stamped += 1;
      return { count: 1 };
    },
  });
  const rejected = recordingFetch({ ok: false, status: 422 });
  assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl: rejected.fetchImpl }), { sent: false, reason: "send_failed" });
  const offline = recordingFetch(new Error("ECONNRESET"));
  assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl: offline.fetchImpl }), { sent: false, reason: "send_failed" });
  assert.equal(stamped, 0);
});

test("试点申请：只发给创始人；没配 AIVORA_FOUNDER_EMAIL 时回落到对外联系人（默认 CEO 邮箱）", async (t) => {
  const stamps: Array<Record<string, unknown>> = [];
  patch(t, db.pilotApplication, {
    findUnique: async () => ({
      id: "pilot-1",
      name: "Lee",
      company: "Sunny Shutter",
      email: null,
      phone: null,
      whatsapp: "+1 905 555 0100",
      wechat: null,
      website: null,
      industry: "blinds",
      city: "Vaughan",
      monthlyLeadSpend: "under_300",
      message: null,
      locale: "en-US",
      source: "website",
      notifiedAt: null,
    }),
    updateMany: async (args: { where: Record<string, unknown> }) => {
      stamps.push(args.where);
      return { count: 1 };
    },
  });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  /// 1025：创始人指定 lucas@sunnyshutter.ca 为对外联系人；没单独配提醒收件人时发到这里，不再静默丢弃
  const noFounder = { ...CONFIGURED, AIVORA_FOUNDER_EMAIL: "" } as NodeJS.ProcessEnv;
  assert.deepEqual(await notifyPilotApplication("pilot-1", { env: noFounder, fetchImpl, now: NOW }), { sent: true });
  assert.deepEqual((JSON.parse(String(calls[0].init.body)) as Record<string, unknown>).to, [DEFAULT_CONTACT_EMAIL]);

  assert.deepEqual(await notifyPilotApplication("pilot-1", { env: CONFIGURED, fetchImpl, now: NOW }), { sent: true });
  const body = JSON.parse(String(calls[1].init.body)) as Record<string, unknown>;
  assert.deepEqual(body.to, ["founder@aivora.test"]);
  /// 内部信只用一种语言（英文）；以前的申请里填过的广告花费照样带上
  assert.equal(body.subject, "Call request: Sunny Shutter");
  assert.match(String(body.text), /Under CA\$300/);
  assert.doesNotMatch(`${String(body.subject)}${String(body.text)}${String(body.html)}`, /[㐀-鿿]/);
  assert.match(String(body.html), /Under CA\$300/);
  assert.deepEqual(stamps, [{ id: "pilot-1", notifiedAt: null }, { id: "pilot-1", notifiedAt: null }]);
});

/**
 * 1025 安全复核 LENS-4：被平台停用的账号不再收到访客的姓名、电话与留言。
 * 2026-12-31：改给创始人的那封也不带访客信息，只说哪个工作区有一条询盘在等人处理。
 */
test("🔴 owner 账号已停用：不发给 owner；创始人只收到一条不含个人信息的提醒（没单独配时是对外联系人）", async (t) => {
  const selects: Array<Record<string, unknown>> = [];
  const stamps: Array<Record<string, unknown>> = [];
  patch(t, db.lead, {
    findUnique: async (args: { select: Record<string, unknown> }) => {
      selects.push(args.select);
      return leadRow({
        email: "shopper@example.test",
        workspace: {
          name: "Sunny Shutter",
          owner: { email: "owner@sunnyshutter.test", disabledAt: new Date("2026-10-25T00:00:00.000Z") },
        },
      });
    },
    updateMany: async (args: { where: Record<string, unknown> }) => {
      stamps.push(args.where);
      return { count: 1 };
    },
  });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  assert.deepEqual(await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl, now: NOW }), { sent: true });
  const workspaceSelect = selects[0].workspace as { select: { owner: { select: Record<string, boolean> } } };
  assert.equal(workspaceSelect.select.owner.select.disabledAt, true);
  const raw = String(calls[0].init.body);
  const body = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(body.to, ["founder@aivora.test"]);
  assert.equal(body.subject, "Inquiry waiting: Sunny Shutter");
  assert.match(String(body.text), /lead-1/, "the team can find it by id");
  for (const personal of ["王女士", "555", "shopper@example.test", "3 扇窗", "电动卷帘", "owner@sunnyshutter.test"]) {
    assert.equal(raw.includes(personal), false, `the notice must not contain ${personal}`);
  }
  assert.deepEqual(stamps, [{ id: "lead-1", notifiedAt: null }]);

  const noFounder = { ...CONFIGURED, AIVORA_FOUNDER_EMAIL: "" } as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(await notifyNewLead("lead-1", { env: noFounder, fetchImpl, now: NOW }), { sent: true });
  const fallback = JSON.parse(String(calls[1].init.body)) as Record<string, unknown>;
  assert.deepEqual(fallback.to, [DEFAULT_CONTACT_EMAIL]);
});

test("发信函数：HTML / 回信地址 / 邮件头 / 去重键按 Resend 的写法带上，不给就不带", async () => {
  const config = { apiKey: "re_test_key", from: "Aivora <notify@aivora.test>" };
  const plain = recordingFetch({ ok: true, status: 200 });
  assert.equal(await sendEmail({ to: ["a@b.test"], subject: "s", text: "t" }, config, plain.fetchImpl), true);
  assert.deepEqual(JSON.parse(String(plain.calls[0].init.body)), { from: config.from, to: ["a@b.test"], subject: "s", text: "t" });
  assert.equal("Idempotency-Key" in (plain.calls[0].init.headers as Record<string, string>), false);

  const full = recordingFetch({ ok: true, status: 200 });
  await sendEmail(
    {
      to: ["a@b.test"],
      subject: "s",
      text: "t",
      html: "<p>t</p>",
      replyTo: "help@aivora.test",
      headers: { "List-Unsubscribe": "<https://aivora.test/x>\r\nBcc: attacker@example.com" },
      idempotencyKey: "aivora-brief-1-READY-0",
    },
    config,
    full.fetchImpl,
  );
  const sent = JSON.parse(String(full.calls[0].init.body)) as Record<string, unknown>;
  assert.equal(sent.html, "<p>t</p>");
  assert.equal(sent.reply_to, "help@aivora.test");
  assert.deepEqual(sent.headers, { "List-Unsubscribe": "<https://aivora.test/x> Bcc: attacker@example.com" });
  assert.equal((full.calls[0].init.headers as Record<string, string>)["Idempotency-Key"], "aivora-brief-1-READY-0");
});

test("发信函数：同一个去重键换了内容回 409 = 上一封已经收下；正在处理中的 409 不算发出", async () => {
  const config = { apiKey: "re_test_key", from: "Aivora <notify@aivora.test>" };
  const answer = (name: string) =>
    (async () => new Response(JSON.stringify({ statusCode: 409, name }), { status: 409 })) as unknown as typeof fetch;
  const message = { to: ["a@b.test"], subject: "s", text: "t", idempotencyKey: "k" };
  assert.equal(await sendEmail(message, config, answer("invalid_idempotent_request")), true);
  assert.equal(await sendEmail(message, config, answer("concurrent_idempotent_requests")), false);
  assert.equal(
    await sendEmail({ ...message, idempotencyKey: undefined }, config, answer("invalid_idempotent_request")),
    false,
    "without a key a 409 is an ordinary refusal",
  );
});

test("主题行清掉换行与制表符（防邮件头注入）", () => {
  assert.equal(safeSubject("新询盘\r\nBcc: x@y.z\t· 卷帘"), "新询盘 Bcc: x@y.z · 卷帘");
  assert.equal(safeSubject("x".repeat(300)).length, 140);
});

test("runAfterResponse：不在请求作用域（脚本 / 测试）时直接异步跑，任务异常被吞掉", async () => {
  let ran = false;
  runAfterResponse(async () => {
    ran = true;
    throw new Error("swallowed");
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ran, true);
});

/// 2027-01-02：同一位客人 7 天内又填了一次表（改预约、多问一句），页面对他说「收到了」，商家却什么也没收到
const FOLLOW_UP = { at: "2026-10-26T15:00:00.000Z", name: "X", phone: "+1 416 555 0100", email: null, serviceInterest: "Toile solaire", preferredTime: "weekend", selfReportedSource: null, message: "Finalement samedi, 4 fenêtres" };

function hourlySlots(t: TestContext) {
  const counts = new Map<string, number>();
  patch(t, db.rateLimitBucket, {
    upsert: async (args: { where: { bucketKey_windowKey: { bucketKey: string; windowKey: string } } }) => {
      const key = `${args.where.bucketKey_windowKey.bucketKey}|${args.where.bucketKey_windowKey.windowKey}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { count: counts.get(key) };
    },
    updateMany: async (args: { where: { bucketKey: string; windowKey: string } }) => {
      const key = `${args.where.bucketKey}|${args.where.windowKey}`;
      if ((counts.get(key) ?? 0) > 0) counts.set(key, (counts.get(key) ?? 0) - 1);
      return { count: 1 };
    },
  });
  return counts;
}

test("🔴 又来留言：商家再收到一封，写的是这一次说的；主题「又来留言」，三种语言；不改 notifiedAt", async (t) => {
  const row = leadRow({ name: "Jeanne Roy", notifiedAt: new Date("2026-10-24T00:00:00Z"), meta: { submissions: 2, lastSubmission: FOLLOW_UP } });
  patch(t, db.lead, {
    findUnique: async () => row,
    updateMany: async () => {
      throw new Error("the first mail's stamp stays as it is");
    },
  });
  const subjects: Record<Locale, string> = {
    "en-US": "Wrote again: Jeanne Roy · Toile solaire",
    "fr-CA": "Jeanne Roy vous a écrit de nouveau · Toile solaire",
    "zh-CN": "又来留言：Jeanne Roy · Toile solaire",
  };
  const headings: Record<Locale, string> = {
    "en-US": "Jeanne Roy wrote to Sunny Shutter again",
    "fr-CA": "Jeanne Roy a réécrit à Sunny Shutter",
    "zh-CN": "Jeanne Roy 又给 Sunny Shutter 留言了",
  };
  for (const [index, locale] of LOCALES.entries()) {
    hourlySlots(t);
    ownerLocale(t, locale);
    const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
    const now = new Date(NOW.getTime() + index * 3_600_000);
    assert.deepEqual(await notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now }), { sent: true });
    const body = JSON.parse(String(calls[0].init.body)) as { to: string[]; subject: string; text: string; html: string };
    assert.deepEqual(body.to, ["owner@sunnyshutter.test"]);
    assert.equal(body.subject, subjects[locale]);
    assert.equal(body.text.split("\n")[0], headings[locale]);
    for (const part of ["Finalement samedi, 4 fenêtres", "Toile solaire", "+1 416 555 0100"]) {
      assert.ok(body.text.includes(part) && body.html.includes(part), `${locale}: ${part}`);
    }
    assert.doesNotMatch(body.text, /3 扇窗|电动卷帘/, "第一次说的商家已经收到过，这一封只写这一次的");
    assert.doesNotMatch(body.text, /[{}]|undefined|null/);
  }
});

test("🔴 又来留言：一条询盘一小时最多一封——知道电话的人反复填表，灌不满商家的邮箱", async (t) => {
  const row = leadRow({ notifiedAt: new Date("2026-10-24T00:00:00Z"), meta: { lastSubmission: FOLLOW_UP } });
  patch(t, db.lead, { findUnique: async () => row });
  ownerLocale(t, "en-US");
  const slots = hourlySlots(t);
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  assert.deepEqual(await notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now: NOW }), { sent: true });
  for (let again = 0; again < 5; again += 1) {
    assert.deepEqual(await notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now: new Date(NOW.getTime() + again * 60_000) }), { sent: false, reason: "too_soon" });
  }
  assert.equal(calls.length, 1);
  assert.deepEqual([...slots.keys()].map((key) => key.split("|")[0]), ["lead-wrote-again:lead-1"], "按询盘记，不按访客记：换个网络也绕不过去");
  /// 过了这一个小时，真有新内容还会再发
  assert.deepEqual(await notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now: new Date(NOW.getTime() + 3_600_000) }), { sent: true });
});

test("🔴 又来留言：这一小时的那一封没发出去（发信服务拒收、断线）就把位置还回去，客人下一条留言照样发得出；别人发成的那一封不受牵连", async (t) => {
  const row = leadRow({ notifiedAt: new Date("2026-10-24T00:00:00Z"), meta: { lastSubmission: FOLLOW_UP } });
  let lookupFails = false;
  patch(t, db.lead, {
    findUnique: async () => {
      if (lookupFails) throw new Error("db down");
      return row;
    },
  });
  ownerLocale(t, "en-US");
  const slots = hourlySlots(t);
  const again = (fetchImpl: typeof fetch) => notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now: NOW });
  const delivered = recordingFetch({ ok: true, status: 200 });

  assert.deepEqual(await again(recordingFetch({ ok: false, status: 500 }).fetchImpl), { sent: false, reason: "send_failed" });
  assert.deepEqual(await again(async () => Promise.reject(new Error("socket hang up"))), { sent: false, reason: "send_failed" });
  assert.deepEqual([...slots.values()], [0]);
  assert.deepEqual(await again(delivered.fetchImpl), { sent: true });

  /// 还没占到位置就出错的那一次，不能把上面发成的那一封的位置还掉
  lookupFails = true;
  assert.deepEqual(await again(delivered.fetchImpl), { sent: false, reason: "send_failed" });
  lookupFails = false;
  assert.deepEqual(await again(delivered.fetchImpl), { sent: false, reason: "too_soon" });
  assert.deepEqual(await again(delivered.fetchImpl), { sent: false, reason: "too_soon" }, "被挡下的那一次也不还");
  assert.equal(delivered.calls.length, 1);
});

test("又来留言：没有新内容（连点两下、只是重填了一遍）不发；账号停用的不发，也不去打扰创始人第二次", async (t) => {
  ownerLocale(t, "en-US");
  hourlySlots(t);
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  const send = () => notifyLeadWroteAgain("lead-1", { env: CONFIGURED, fetchImpl, now: NOW });
  let row = leadRow({ meta: { submissions: 2 } });
  patch(t, db.lead, { findUnique: async () => row });
  assert.deepEqual(await send(), { sent: false, reason: "nothing_new" });
  row = leadRow({ meta: { lastSubmission: { ...FOLLOW_UP, serviceInterest: "电动卷帘", preferredTime: "weekday_evening", message: " 3 扇窗 " } } });
  assert.deepEqual(await send(), { sent: false, reason: "nothing_new" }, "和登记的那条一字不差");
  row = leadRow({ meta: { lastSubmission: FOLLOW_UP }, workspace: { name: "Sunny Shutter", owner: { id: "owner-1", email: "owner@sunnyshutter.test", disabledAt: new Date() } } });
  assert.deepEqual(await send(), { sent: false, reason: "owner_disabled" });
  assert.equal(calls.length, 0);
});

/// 2027-01-02：写给商家的信都以同一句话收尾，说清这是谁写来的；发给我们自己团队的提醒不带
test("写给商家的信最后一行是 Aivora 的那一句，HTML 和纯文本都有；发给团队的不带", async (t) => {
  for (const locale of LOCALES) {
    const reset = passwordResetEmailMessage({ link: "https://aivora.test/reset/x", locale, expiresInMinutes: 30, contact: "hello@aivora.ca" });
    assert.equal(reset.text.split("\n").at(-1), EMAIL_SENDER_LINE[locale]);
    assert.ok(reset.html.includes(EMAIL_SENDER_LINE[locale]), locale);
  }
  assert.equal(EMAIL_SENDER_LINE["en-US"], "Aivora makes video ads from product photos. Designed and developed in Canada.");
  assert.equal(EMAIL_SENDER_LINE["fr-CA"], "Aivora transforme des photos de produits en publicités vidéo. Conçu et développé au Canada.");
  assert.equal(EMAIL_SENDER_LINE["zh-CN"], "Aivora 用商品照片做视频广告，在加拿大设计开发。");

  ownerLocale(t, "fr-CA");
  patch(t, db.lead, { findUnique: async () => leadRow(), updateMany: async () => ({ count: 1 }) });
  const { calls, fetchImpl } = recordingFetch({ ok: true, status: 200 });
  await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl, now: NOW });
  const inquiry = JSON.parse(String(calls[0].init.body)) as { text: string; html: string };
  assert.equal(inquiry.text.split("\n").at(-1), EMAIL_SENDER_LINE["fr-CA"]);
  assert.ok(inquiry.html.includes(EMAIL_SENDER_LINE["fr-CA"]));

  /// 商家账号停用时改发给创始人的那一条，是团队内部的提醒
  patch(t, db.lead, {
    findUnique: async () => leadRow({ workspace: { name: "Sunny Shutter", owner: { id: "owner-1", email: "o@x.test", disabledAt: new Date() } } }),
    updateMany: async () => ({ count: 1 }),
  });
  await notifyNewLead("lead-1", { env: CONFIGURED, fetchImpl, now: NOW });
  assert.doesNotMatch(String(calls[1].init.body), /Designed and developed in Canada|Conçu et développé/);
});

test("联系邮箱还挂在关联公司域名上：找回密码的信里跟一句说明；换成自己的域名就没有这一句", () => {
  const mail = (contact: string, locale: Locale) => passwordResetEmailMessage({ link: "https://aivora.test/reset/x", locale, expiresInMinutes: 30, contact });
  const notes: Record<Locale, string> = {
    "en-US": "SunnyShutter is our affiliate; your message reaches the Aivora team.",
    "fr-CA": "SunnyShutter est une entreprise affiliée à Aivora; votre message parvient à notre équipe.",
    "zh-CN": "SunnyShutter 是我们的关联公司，现在先用它的邮箱收信。",
  };
  for (const locale of LOCALES) {
    const { text, html } = mail(DEFAULT_CONTACT_EMAIL, locale);
    assert.ok(text.includes(`${DEFAULT_CONTACT_EMAIL}. ${notes[locale]}`) || text.includes(`${DEFAULT_CONTACT_EMAIL}。 ${notes[locale]}`), `${locale}\n${text}`);
    assert.ok(html.includes(notes[locale].replace("'", "&#39;")) || html.includes(notes[locale]), locale);
    assert.doesNotMatch(mail("hello@aivora.ca", locale).text, /SunnyShutter/);
  }
});
