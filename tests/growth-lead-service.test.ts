import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";

import { db } from "../src/lib/db";
import { RateLimitExceededError } from "../src/lib/services/rate-limit-service";
import {
  LEAD_DEDUPE_WINDOW_DAYS,
  LeadConflictError,
  LeadPageNotFoundError,
  LeadRateLimitedError,
  LeadSlugError,
  PUBLIC_LEAD_PAGE_HOURLY_HARD_MAX,
  PUBLIC_LEAD_PAGE_HOURLY_NOTIFY_MAX,
  PUBLIC_PILOT_GLOBAL_HOURLY_HARD_MAX,
  PUBLIC_PILOT_GLOBAL_HOURLY_NOTIFY_MAX,
  buildLeadDedupeKey,
  checkLeadSlug,
  createManualLead,
  displayBusinessName,
  getPublicLeadPage,
  leadFollowUp,
  loadLeadsDashboard,
  leadPageDisplayInputSchema,
  manualLeadInputSchema,
  leadStatusTransitionData,
  normalizePhoneForDedupe,
  parseLeadPageConfig,
  pickTopSource,
  pilotApplicationInputSchema,
  publicLeadInputSchema,
  publicValidationReason,
  submitPilotApplication,
  submitPublicLead,
  transitionLeadStatus,
  updateLeadPageDisplay,
  updateWorkspaceLeadPageAdmin,
} from "../src/lib/services/lead-service";
import { LOCALES } from "../src/i18n/config";
import { LEAD_CONSENT_VERSION, PILOT_CONSENT_VERSION, getGrowthCopy, leadConsentText } from "../src/i18n/growth-copy";
import { isPlausiblePhone, phoneHref, phoneParts } from "../src/lib/leads/phone";
import React from "react";
import { LeadsBoard } from "../src/components/leads/leads-board";
import { renderPage } from "./helpers/render-page";

/**
 * 获客闭环（1025 · A5）lead-service 回归：去重、保留词、状态时间戳、限流人话、
 * 超管开通校验。全部 monkey-patch Prisma，不触真实库。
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

const NOW = new Date("2026-10-25T15:00:00.000Z");

function enabledWorkspace(overrides: Record<string, unknown> = {}) {
  return {
    id: "ws-1",
    name: "Sunny Workspace",
    leadPageEnabled: true,
    leadPageConfig: { businessName: "Sunny Shutter", phone: "+1 905 555 0100", allowedHosts: ["sunnyshutter.ca"] },
    owner: { disabledAt: null },
    ...overrides,
  };
}

function rateLimitOk(t: TestContext, counts: number[] = []) {
  const calls: Array<{ bucketKey: string; windowKey: string }> = [];
  patch(t, db.rateLimitBucket, {
    upsert: async (args: { where: { bucketKey_windowKey: { bucketKey: string; windowKey: string } } }) => {
      calls.push(args.where.bucketKey_windowKey);
      return { count: counts[calls.length - 1] ?? 1 };
    },
  });
  return calls;
}

const validPublicLead = {
  slug: "sunny-shutter",
  name: "王女士",
  phone: "+1 (416) 555-0100",
  consent: true,
  consentVersion: LEAD_CONSENT_VERSION,
};

test("slug：格式与保留词——与 middleware 的 /l/<slug> 段一致，站内路由词不给商家用", () => {
  assert.equal(checkLeadSlug("sunny-shutter"), null);
  assert.equal(checkLeadSlug("ab"), null);
  for (const bad of ["a", "-ab", "ab-", "ab--cd", "AB", "a_b", "x".repeat(65)]) {
    assert.equal(checkLeadSlug(bad), "invalid", bad);
  }
  for (const reserved of ["app", "api", "admin", "aivora", "login", "register", "wall", "leads", "privacy"]) {
    assert.equal(checkLeadSlug(reserved), "reserved", reserved);
  }
});

/// 2027-01-02：印在传单上的地址被人敲成 /l/Maple-Clay，以前是 404
test("询盘页地址不分大小写：库里一律存小写，敲成大写的按小写找；表单提交也一样", async (t) => {
  const asked: unknown[] = [];
  patch(t, db.workspace, {
    findUnique: async (args: { where: unknown }) => {
      asked.push(args.where);
      return enabledWorkspace();
    },
  });
  const page = await getPublicLeadPage("Sunny-Shutter");
  assert.equal(page?.slug, "sunny-shutter", "页面上的链接、表单里带的都是存着的那个写法");
  assert.deepEqual(asked, [{ publicSlug: "sunny-shutter" }]);
  assert.equal(publicLeadInputSchema.parse({ ...validPublicLead, slug: "SUNNY-Shutter" }).slug, "sunny-shutter");
  /// 格式不对、保留词照旧不查库
  assert.equal(await getPublicLeadPage("Admin"), null);
  assert.equal(await getPublicLeadPage("Sunny_Shutter"), null);
  assert.equal(asked.length, 1);
});

/// 2027-01-02：同一个号码从手机键盘、网页复制、中文输入法打出来是不同的字符，以前表单退回、或者算成两个人
test("电话的各种打法归成一种：不断行空格、不断行连字符、全角数字和括号、斜线——校验、去重键、拨号链接、存进库的都一样", () => {
  const plain = "(514) 555-0199";
  const typed = [
    "(514)\u00a0555-0199",
    "(514) 555\u2011" + "0199",
    "（５１４）　５５５－０１９９",
    "(514) 555/0199",
    "(514)\u202f555\u20130199",
  ];
  for (const phone of typed) {
    assert.equal(isPlausiblePhone(phone), true, phone);
    assert.equal(normalizePhoneForDedupe(phone), normalizePhoneForDedupe(plain), phone);
    assert.equal(phoneHref(phone), "tel:5145550199", phone);
    assert.equal(publicLeadInputSchema.parse({ ...validPublicLead, phone }).phone, plain, phone);
    assert.equal(manualLeadInputSchema.parse({ name: "A", phone }).phone, plain, phone);
  }
  /// 分机前后的也认
  assert.deepEqual(phoneParts("514\u00a0555\u20110199, poste\u00a012"), ["514 555-0199,", "poste 12"]);
  assert.equal(phoneHref("４１６－５５５－０１９９　分机　１２"), "tel:4165550199,12");
  assert.equal(normalizePhoneForDedupe("＋１ ４１６ ５５５ ０１００"), "4165550100");
  /// 不像电话的照旧退回
  for (const phone of ["call/me", "５１４", "514//555//0199; drop"]) assert.equal(isPlausiblePhone(phone), false, phone);
});

test("去重键：北美与中国号码带不带国家码都落到同一个键；没有电话才用邮箱", () => {
  assert.equal(normalizePhoneForDedupe("+1 (416) 555-0100"), normalizePhoneForDedupe("416-555-0100"));
  assert.equal(normalizePhoneForDedupe("+86 138 1234 5678"), normalizePhoneForDedupe("13812345678"));
  assert.equal(normalizePhoneForDedupe("12345"), null);
  /// 分机不进键：混进去会把区号挤掉，写没写分机也成了两个人
  for (const phone of ["416-555-0100 ext. 12", "+1 (416) 555-0100 x5", "416 555-0100, poste 1234", "416-555-0100 转 12"]) {
    assert.equal(normalizePhoneForDedupe(phone), "4165550100", phone);
  }
  assert.equal(buildLeadDedupeKey("416 555 0100", "A@B.com"), "p:4165550100");
  assert.equal(buildLeadDedupeKey(null, "  A@B.com "), "e:a@b.com");
  assert.equal(buildLeadDedupeKey(null, null), null);
});

test("询盘页配置：坏字段只丢那一项，跳转域名规范化且丢掉非法值", () => {
  const config = parseLeadPageConfig({
    businessName: "Sunny Shutter",
    services: "not-an-array",
    locale: "fr-FR",
    phone: "905-555-0100",
    allowedHosts: ["WWW.SunnyShutter.ca.", "https://evil.com", "bad host", 42],
  });
  assert.equal(config.businessName, "Sunny Shutter");
  assert.equal(config.services, undefined);
  assert.equal(config.locale, undefined);
  assert.equal(config.phone, "905-555-0100");
  assert.deepEqual(config.allowedHosts, ["www.sunnyshutter.ca"]);
  assert.deepEqual(parseLeadPageConfig(null), { allowedHosts: [] });
});

test("店名：工作区默认名（My Workspace）不拿出去当店名", () => {
  assert.equal(displayBusinessName({ allowedHosts: [] }, "My Workspace"), null);
  assert.equal(displayBusinessName({ allowedHosts: [] }, "Sunny Workspace"), "Sunny");
  assert.equal(displayBusinessName({ allowedHosts: [], businessName: "Sunny Shutter" }, "My Workspace"), "Sunny Shutter");
});

test("状态时间戳：只补空的、不覆盖；已成交补 wonAt 但不伪造 bookedAt；未成交不写时间", () => {
  const empty = { contactedAt: null, bookedAt: null, wonAt: null };
  assert.deepEqual(leadStatusTransitionData(empty, "CONTACTED", NOW), { status: "CONTACTED", contactedAt: NOW });
  assert.deepEqual(leadStatusTransitionData(empty, "BOOKED", NOW), { status: "BOOKED", contactedAt: NOW, bookedAt: NOW });
  assert.deepEqual(leadStatusTransitionData(empty, "WON", NOW), { status: "WON", contactedAt: NOW, wonAt: NOW });
  assert.deepEqual(leadStatusTransitionData(empty, "LOST", NOW), { status: "LOST" });
  const earlier = new Date("2026-10-20T00:00:00.000Z");
  assert.deepEqual(
    leadStatusTransitionData({ contactedAt: earlier, bookedAt: earlier, wonAt: null }, "BOOKED", NOW),
    { status: "BOOKED" },
    "already-stamped timestamps are history and are never overwritten",
  );
});

test("状态流转是 CAS：读到的状态被别人改掉时报冲突，不覆盖", async (t) => {
  const writes: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  patch(t, db.lead, {
    findFirst: async () => ({ status: "NEW", contactedAt: null, bookedAt: null, wonAt: null }),
    updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      writes.push(args);
      return { count: 0 };
    },
  });
  await assert.rejects(transitionLeadStatus("ws-1", "lead-1", "BOOKED", NOW), LeadConflictError);
  assert.equal(writes[0].where.status, "NEW");
  assert.equal(writes[0].where.workspaceId, "ws-1");
  assert.equal(writes[0].where.archivedAt, null);
});

test("来源第一：追踪链接按渠道归并（含已停用链接），同票稳定", () => {
  const channels = new Map<string, string | null>([
    ["link-ig", "ig_bio"],
    ["link-ig-old", "ig_bio"],
    ["link-qr", "qr"],
  ]);
  const top = pickTopSource(
    [
      { source: "tracked_link", trackedLinkId: "link-ig", count: 2 },
      { source: "tracked_link", trackedLinkId: "link-ig-old", count: 2 },
      { source: "lead_page", trackedLinkId: null, count: 3 },
      { source: "tracked_link", trackedLinkId: "link-qr", count: 1 },
    ],
    channels,
  );
  assert.deepEqual(top, { key: "channel:ig_bio", count: 4, total: 8 });
  assert.equal(pickTopSource([], channels), null);
  const tie = pickTopSource(
    [
      { source: "manual", trackedLinkId: null, count: 1 },
      { source: "lead_page", trackedLinkId: null, count: 1 },
    ],
    channels,
  );
  assert.equal(tie?.key, "lead_page");
});

test("公开询盘输入：必须同意且版本对；电话要像电话；非法追踪码当没有", () => {
  assert.equal(publicLeadInputSchema.safeParse(validPublicLead).success, true);
  const noConsent = publicLeadInputSchema.safeParse({ ...validPublicLead, consent: false });
  assert.equal(noConsent.success, false);
  if (!noConsent.success) assert.equal(publicValidationReason(noConsent.error), "consent_required");
  const staleVersion = publicLeadInputSchema.safeParse({ ...validPublicLead, consentVersion: "lead-2020-01-01" });
  assert.equal(staleVersion.success, false);
  if (!staleVersion.success) assert.equal(publicValidationReason(staleVersion.error), "consent_required");
  const badPhone = publicLeadInputSchema.safeParse({ ...validPublicLead, phone: "call me" });
  assert.equal(badPhone.success, false);
  if (!badPhone.success) assert.equal(publicValidationReason(badPhone.error), "phone_invalid");
  const badEmail = publicLeadInputSchema.safeParse({ ...validPublicLead, email: "pat@" });
  assert.equal(badEmail.success, false);
  if (!badEmail.success) assert.equal(publicValidationReason(badEmail.error), "email_invalid");
  /// 2027-01：带分机的公司电话改成收（以前「ext. 12」会被退回），三种语言的写法都认
  for (const phone of [
    "(416) 555-0199",
    "+1 416.555.0199",
    "138 1234 5678",
    "+86 13812345678",
    "+1 (416) 555-0199 ext. 12",
    "416-555-0199 x5",
    "416-555-0199, extension 12345",
    "514 555-0199, poste 12",
    "514 555-0199 (p. 12)",
    "416-555-0199 转 12",
    "416-555-0199 分机 8",
    "416-555-0199 #12",
  ]) {
    assert.equal(publicLeadInputSchema.safeParse({ ...validPublicLead, phone }).success, true, phone);
  }
  for (const phone of ["12345", "12345 ext. 6789012", "ext. 12", "416-555-0199; drop table", "(((((())))))", "416-555-0199 poste restante"]) {
    assert.equal(publicLeadInputSchema.safeParse({ ...validPublicLead, phone }).success, false, phone);
  }
  const badCode = publicLeadInputSchema.parse({ ...validPublicLead, trackedCode: "../../etc" });
  assert.equal(badCode.trackedCode, null);
});

test("拨号链接：接通后停一下再按分机，不把分机接在号码后面", () => {
  assert.equal(phoneHref("(416) 555-0199"), "tel:4165550199");
  assert.equal(phoneHref("+1 416-555-0199 ext. 12"), "tel:+14165550199,12");
  assert.equal(phoneHref("514 555-0199, poste 12"), "tel:5145550199,12");
});

test("显示号码：要折行就折在号码和分机之间，字一个不少", () => {
  assert.deepEqual(phoneParts(" (416) 555-0199 "), ["(416) 555-0199", null]);
  assert.deepEqual(phoneParts("514 555-0199, poste 12"), ["514 555-0199,", "poste 12"]);
  assert.deepEqual(phoneParts("416-555-0199 (ext. 12)"), ["416-555-0199", "(ext. 12)"]);
  assert.deepEqual(phoneParts("416-555-0199 x5"), ["416-555-0199", "x5"]);
});

test("试点申请输入：要店名，至少一种联系方式（只留微信也行），同意带版本", () => {
  const base = { company: "Kiln & Clay", consent: true, consentVersion: PILOT_CONSENT_VERSION };
  for (const company of [undefined, null, "", "   ", 7]) {
    const nameless = pilotApplicationInputSchema.safeParse({ ...base, company, email: "a@b.co" });
    assert.equal(nameless.success, false, String(company));
    if (!nameless.success) assert.equal(publicValidationReason(nameless.error), "company_required");
  }
  const none = pilotApplicationInputSchema.safeParse({ ...base, name: "Lee" });
  assert.equal(none.success, false);
  if (!none.success) assert.equal(publicValidationReason(none.error), "contact_required");
  assert.equal(pilotApplicationInputSchema.safeParse({ ...base, wechat: "sunny_shutter" }).success, true);
  assert.equal(pilotApplicationInputSchema.safeParse({ ...base, email: "Owner@Example.com" }).success, true);
  /// 哪一栏不对就说哪一栏：表单把话写在那一栏下面、把光标送过去
  for (const [field, value] of [["email", "not-an-email"], ["phone", "later"], ["whatsapp", "same"], ["wechat", "微信同号"]] as const) {
    const wrong = pilotApplicationInputSchema.safeParse({ ...base, [field]: value });
    assert.equal(wrong.success, false, field);
    if (!wrong.success) assert.equal(publicValidationReason(wrong.error), `${field}_invalid`);
  }
  assert.equal(pilotApplicationInputSchema.safeParse({ company: "Kiln & Clay", email: "a@b.co" }).success, false, "consent is mandatory");
});

test("公开询盘：未开通的询盘页一律当不存在（D4）", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace({ leadPageEnabled: false }) });
  await assert.rejects(submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "v", now: NOW }), LeadPageNotFoundError);
});

test("公开询盘：新访客落一条 Lead；本工作区追踪码归因为 tracked_link；同意时间与版本落库", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  const buckets = rateLimitOk(t);
  const linkLookups: Array<Record<string, unknown>> = [];
  patch(t, db.trackedLink, {
    findFirst: async (args: { where: Record<string, unknown> }) => {
      linkLookups.push(args.where);
      return { id: "link-ig" };
    },
  });
  const created: Array<Record<string, unknown>> = [];
  patch(t, db.lead, {
    findFirst: async () => null,
    create: async (args: { data: Record<string, unknown> }) => {
      created.push(args.data);
      return { id: "lead-new" };
    },
  });
  const result = await submitPublicLead(
    publicLeadInputSchema.parse({ ...validPublicLead, trackedCode: "Ab3dEf7h", utmSource: "ig" }),
    { visitorHash: "visitor-1", now: NOW },
  );
  assert.deepEqual(result, { leadId: "lead-new", deduped: false, needsNotify: true, wroteAgain: false });
  assert.equal(linkLookups[0].workspaceId, "ws-1", "a code from another workspace never attributes");
  assert.equal(linkLookups[0].archivedAt, null);
  assert.equal(created[0].source, "tracked_link");
  assert.equal(created[0].trackedLinkId, "link-ig");
  assert.equal(created[0].dedupeKey, "p:4165550100");
  assert.equal(created[0].consentVersion, LEAD_CONSENT_VERSION);
  assert.equal((created[0].consentAt as Date).toISOString(), NOW.toISOString());
  assert.equal(created[0].utmSource, "ig");
  assert.match(String((created[0].meta as Record<string, unknown>).consentText), /Sunny Shutter/);
  assert.deepEqual(
    buckets.map((bucket) => bucket.bucketKey),
    ["public-lead:ws-1:visitor-1", "public-lead-page:ws-1"],
  );
});

test("同意文本落库的就是客人在页面上看到的那一句：语言跟着提交走；商家没写店名就用同一个代称，不把工作区的名字露出去", async (t) => {
  let workspace = enabledWorkspace();
  patch(t, db.workspace, { findUnique: async () => workspace });
  rateLimitOk(t);
  const created: Array<{ meta: { consentText: string; locale: string } }> = [];
  patch(t, db.lead, {
    findFirst: async () => null,
    create: async (args: { data: { meta: { consentText: string; locale: string } } }) => {
      created.push(args.data);
      return { id: "lead-new" };
    },
  });
  const consentFor = async (input: Record<string, unknown>) => {
    await submitPublicLead(publicLeadInputSchema.parse({ ...validPublicLead, ...input }), { visitorHash: "v", now: NOW });
    return created.at(-1)!.meta;
  };
  for (const locale of LOCALES) {
    const meta = await consentFor({ locale });
    assert.equal(meta.locale, locale);
    assert.equal(meta.consentText, leadConsentText(locale, "Sunny Shutter"));
  }
  workspace = enabledWorkspace({ name: "My Workspace", leadPageConfig: {} });
  for (const locale of LOCALES) {
    const { consentText } = await consentFor({ locale });
    assert.equal(consentText, leadConsentText(locale, getGrowthCopy(locale).leadPage.fallbackBusiness));
    assert.doesNotMatch(consentText, /Workspace/);
  }
  /// 请求里没写语言、商家也没设：按英文，和页面缺省的语言一致（以前是中文）
  assert.equal((await consentFor({})).locale, "en-US");
});

test("公开询盘：7 天内同一电话重复提交 → 更新原询盘，不新建；已通知过的不再通知", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  rateLimitOk(t);
  const finds: Array<{ where: Record<string, unknown> }> = [];
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  patch(t, db.lead, {
    findFirst: async (args: { where: Record<string, unknown> }) => {
      finds.push(args);
      return { id: "lead-old", meta: { submissions: 1, locale: "zh-CN" }, notifiedAt: new Date("2026-10-24T00:00:00Z") };
    },
    update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      updates.push(args);
      return { id: "lead-old" };
    },
    create: async () => {
      throw new Error("must not create a duplicate lead inside the dedupe window");
    },
  });
  const result = await submitPublicLead(
    publicLeadInputSchema.parse({ ...validPublicLead, phone: "416.555.0100", serviceInterest: "电动卷帘" }),
    { visitorHash: "v", now: NOW },
  );
  assert.deepEqual(result, { leadId: "lead-old", deduped: true, needsNotify: false, wroteAgain: true });
  const since = (finds[0].where.createdAt as { gte: Date }).gte;
  assert.equal(NOW.getTime() - since.getTime(), LEAD_DEDUPE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  assert.equal(finds[0].where.dedupeKey, "p:4165550100");
  assert.equal(updates[0].data.serviceInterest, "电动卷帘");
  assert.equal((updates[0].data.meta as Record<string, unknown>).submissions, 2);
  assert.equal("source" in updates[0].data, false, "first-touch attribution is kept");
});

test("公开询盘：限流时抛出带商家电话的错误（路由据此给人话与备用电话）", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  rateLimitOk(t, [6]);
  patch(t, db.lead, {
    findFirst: async () => {
      throw new Error("rate-limited submissions must not reach the lead table");
    },
  });
  await assert.rejects(
    submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "v", now: NOW }),
    (error: unknown) => error instanceof LeadRateLimitedError && error.fallbackPhone === "+1 905 555 0100",
  );
});

test("试点申请：consentJson 存当时的同意文本、版本与逐渠道同意；超限抛限流错误", async (t) => {
  let bucketCount = 1;
  patch(t, db.rateLimitBucket, { upsert: async () => ({ count: bucketCount }) });
  const created: Array<Record<string, unknown>> = [];
  patch(t, db.pilotApplication, {
    create: async (args: { data: Record<string, unknown> }) => {
      created.push(args.data);
      return { id: "pilot-1" };
    },
  });
  const input = pilotApplicationInputSchema.parse({
    company: "Sunny Shutter",
    whatsapp: "+1 905 555 0100",
    monthlyLeadSpend: "under_300",
    locale: "en-US",
    consent: true,
    consentVersion: PILOT_CONSENT_VERSION,
  });
  assert.deepEqual(await submitPilotApplication(input, { visitorHash: "v", now: NOW }), { id: "pilot-1", notify: true });
  const consent = created[0].consentJson as Record<string, unknown>;
  assert.equal(consent.version, PILOT_CONSENT_VERSION);
  assert.equal(consent.acceptedAt, NOW.toISOString());
  assert.match(String(consent.text), /Aivora may contact me/);
  assert.deepEqual(consent.channels, { email: false, phone: false, whatsapp: true, wechat: false });
  assert.equal(created[0].source, "website");

  bucketCount = 99;
  await assert.rejects(submitPilotApplication(input, { visitorHash: "v", now: NOW }), RateLimitExceededError);
});

test("超管开通：保留词、缺地址、非法域名、地址被占用都被拒；成功时规范化域名并保留展示配置", async (t) => {
  await assert.rejects(updateWorkspaceLeadPageAdmin("ws-1", { enabled: true, slug: "admin", allowedHosts: [] }), (error: unknown) =>
    error instanceof LeadSlugError && error.reason === "reserved");
  await assert.rejects(updateWorkspaceLeadPageAdmin("ws-1", { enabled: true, slug: null, allowedHosts: [] }), (error: unknown) =>
    error instanceof LeadSlugError && error.reason === "required");
  await assert.rejects(
    updateWorkspaceLeadPageAdmin("ws-1", { enabled: false, slug: "sunny", allowedHosts: ["https://x.com/path"] }),
    (error: unknown) => error instanceof LeadSlugError && error.reason === "hosts_invalid",
  );

  const writes: Array<Record<string, unknown>> = [];
  let slugTaken = false;
  patch(t, db.workspace, {
    findUnique: async () => ({ leadPageConfig: { businessName: "Sunny Shutter", phone: "905-555-0100" } }),
    update: async (args: { data: Record<string, unknown> }) => {
      if (slugTaken) {
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
      }
      writes.push(args.data);
      return { id: "ws-1", name: "Sunny", publicSlug: "sunny-shutter", leadPageEnabled: true };
    },
  });
  await updateWorkspaceLeadPageAdmin("ws-1", {
    enabled: true,
    slug: "sunny-shutter",
    allowedHosts: ["WWW.SunnyShutter.ca", "www.sunnyshutter.ca", ""],
  });
  assert.equal(writes[0].publicSlug, "sunny-shutter");
  assert.equal(writes[0].leadPageEnabled, true);
  assert.deepEqual(writes[0].leadPageConfig, {
    businessName: "Sunny Shutter",
    phone: "905-555-0100",
    allowedHosts: ["www.sunnyshutter.ca"],
  });

  slugTaken = true;
  await assert.rejects(updateWorkspaceLeadPageAdmin("ws-2", { enabled: true, slug: "sunny-shutter", allowedHosts: [] }), (error: unknown) =>
    error instanceof LeadSlugError && error.reason === "taken");
});

test("商家改展示内容不会动到超管登记的跳转域名", async (t) => {
  const writes: Array<Record<string, unknown>> = [];
  patch(t, db.workspace, {
    findUnique: async () => ({ leadPageConfig: { businessName: "Old", allowedHosts: ["sunnyshutter.ca"] } }),
    update: async (args: { data: Record<string, unknown> }) => {
      writes.push(args.data);
      return {};
    },
  });
  await updateLeadPageDisplay("ws-1", {
    businessName: "Sunny Shutter",
    headline: null,
    intro: null,
    services: leadPageDisplayInputSchema.parse({ services: ["电动卷帘", "斑马帘", "电动卷帘", ""] }).services,
    phone: null,
    region: "Vaughan",
    locale: "en-US",
  });
  assert.deepEqual(writes[0].leadPageConfig, {
    allowedHosts: ["sunnyshutter.ca"],
    businessName: "Sunny Shutter",
    services: ["电动卷帘", "斑马帘"],
    region: "Vaughan",
    locale: "en-US",
  });
});

// ─────────────────────────────────────────────────────────────
// 1025 安全复核回归（LENS-2 / LENS-3 / LENS-4）
// ─────────────────────────────────────────────────────────────

/** 已成交的手录询盘：电话 416-555-0100，商家记过姓名、邮箱、项目与通话备注。 */
function wonManualLead() {
  return {
    id: "lead-won",
    meta: { submissions: 1, lastManualAt: "2026-10-23T10:00:00.000Z" },
    notifiedAt: null,
    name: "王女士",
    phone: "416-555-0100",
    email: "wang@example.com",
    serviceInterest: "电动卷帘",
    preferredTime: null,
    selfReportedSource: null,
    message: "电话里说要 3 扇窗，周六上门量尺寸",
  };
}

test("🔴 匿名公开提交撞上已有询盘（手录 / 已成交）：只补空字段，姓名电话邮箱留言一律不改；这次提交记进 meta.lastSubmission", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  rateLimitOk(t);
  const finds: Array<{ where: Record<string, unknown>; select: Record<string, unknown> }> = [];
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  patch(t, db.lead, {
    findFirst: async (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => {
      finds.push(args);
      return wonManualLead();
    },
    update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      updates.push(args);
      return { id: "lead-won" };
    },
    create: async () => {
      throw new Error("must not create a duplicate lead inside the dedupe window");
    },
  });
  const result = await submitPublicLead(
    publicLeadInputSchema.parse({
      ...validPublicLead,
      phone: "+1 416 555 0100",
      name: "X",
      email: "attacker@evil.test",
      serviceInterest: "退款",
      preferredTime: "weekday_evening",
      message: "订单取消，别再联系我",
    }),
    { visitorHash: "v", now: NOW },
  );
  assert.equal(result.deduped, true);
  assert.equal(finds[0].where.dedupeKey, "p:4165550100");
  for (const field of ["name", "phone", "email", "serviceInterest", "message"]) {
    assert.equal(finds[0].select[field], true, `${field} is read so it can be protected`);
  }
  const data = updates[0].data;
  for (const field of ["name", "phone", "email", "serviceInterest", "message"]) {
    assert.equal(field in data, false, `an anonymous submission never overwrites ${field}`);
  }
  assert.equal(data.preferredTime, "weekday_evening", "empty fields can still be filled in");
  const meta = data.meta as Record<string, unknown>;
  assert.equal(meta.submissions, 2);
  assert.equal(meta.lastManualAt, "2026-10-23T10:00:00.000Z", "existing meta is kept");
  assert.deepEqual(meta.lastSubmission, {
    name: "X",
    phone: "+1 416 555 0100",
    email: "attacker@evil.test",
    serviceInterest: "退款",
    preferredTime: "weekday_evening",
    selfReportedSource: null,
    message: "订单取消，别再联系我",
    at: NOW.toISOString(),
    changed: true,
  });
  assert.equal("status" in data, false, "the lead's status is never touched by a public submission");
});

/// 2027-01-02：第二次留言以前只进了 meta，页面和邮件都没人读它
test("🔴 同一位客人又写来：说的不一样才算「又来留言」；一字不差的（连点两下）、什么都没说的不算，也不盖掉上一次记下的", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  rateLimitOk(t);
  let stored: Record<string, unknown> = { ...wonManualLead(), notifiedAt: new Date("2026-10-24T00:00:00Z") };
  patch(t, db.lead, {
    findFirst: async () => stored,
    update: async (args: { data: Record<string, unknown> }) => {
      stored = { ...stored, ...args.data };
      return { id: "lead-won" };
    },
    create: async () => {
      throw new Error("must not create a duplicate lead inside the dedupe window");
    },
  });
  const submit = (fields: Record<string, unknown>, at: Date) =>
    submitPublicLead(publicLeadInputSchema.parse({ ...validPublicLead, phone: "416 555 0100", ...fields }), { visitorHash: "v", now: at });
  const lastAt = () => ((stored.meta as Record<string, unknown>).lastSubmission as { at?: string } | undefined)?.at;
  const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

  /// 和登记的那条一字不差（前后多个空格也算一样）
  const same = { serviceInterest: "电动卷帘", message: " 电话里说要 3 扇窗，周六上门量尺寸 " };
  assert.equal((await submit(same, NOW)).wroteAgain, false);
  assert.equal(lastAt(), undefined);
  /// 只填了姓名电话、什么都没说
  assert.equal((await submit({}, later(1))).wroteAgain, false);
  assert.equal(lastAt(), undefined);

  const changed = { serviceInterest: "电动卷帘", message: "改到周日可以吗？" };
  const first = await submit(changed, later(2));
  assert.deepEqual(first, { leadId: "lead-won", deduped: true, needsNotify: false, wroteAgain: true });
  assert.equal(lastAt(), later(2).toISOString());
  assert.equal(stored.message, "电话里说要 3 扇窗，周六上门量尺寸", "登记的那条不动");
  assert.deepEqual(leadFollowUp(stored as Parameters<typeof leadFollowUp>[0]), {
    at: later(2).toISOString(),
    message: "改到周日可以吗？",
    serviceInterest: "电动卷帘",
    preferredTime: null,
  });

  /// 同一句话又点了一次：不算、时间不往后挪（不然一小时一封的闸过了还会再发一封一样的）
  assert.equal((await submit(changed, later(3))).wroteAgain, false);
  assert.equal(lastAt(), later(2).toISOString());
  /// 再改一次才算
  assert.equal((await submit({ ...changed, message: "周日下午两点" }, later(4))).wroteAgain, true);
  assert.equal((stored.meta as Record<string, unknown>).submissions, 6, "来过几次照数");

  /// 同一样东西、留言那一格空着再发一遍：没说新的，不算，也不占掉这一小时的那一封信
  assert.equal((await submit({ serviceInterest: "电动卷帘" }, later(5))).wroteAgain, false);
  assert.equal(lastAt(), later(4).toISOString());
  /// 写回最早登记的那一句（浏览器后退、自动填充）：商家上一次看到的是「周日下午两点」，这一次照样要摆出来
  const original = { serviceInterest: "电动卷帘", message: "电话里说要 3 扇窗，周六上门量尺寸" };
  assert.equal((await submit(original, later(6))).wroteAgain, true);
  assert.deepEqual(leadFollowUp(stored as Parameters<typeof leadFollowUp>[0]), {
    at: later(6).toISOString(),
    message: "电话里说要 3 扇窗，周六上门量尺寸",
    serviceInterest: "电动卷帘",
    preferredTime: null,
  });
});

test("询盘页读「又来留言」：读不懂的、没说话的、和原来一样的都当没有", () => {
  const lead = { message: "3 windows", serviceInterest: null, preferredTime: null };
  const at = "2026-10-26T15:00:00.000Z";
  assert.equal(leadFollowUp({ ...lead, meta: null }), null);
  assert.equal(leadFollowUp({ ...lead, meta: { lastSubmission: "x" } }), null);
  assert.equal(leadFollowUp({ ...lead, meta: { lastSubmission: { at, message: "3 windows" } } }), null);
  assert.equal(leadFollowUp({ ...lead, meta: { lastSubmission: { at, message: "  ", serviceInterest: null } } }), null);
  assert.equal(leadFollowUp({ ...lead, meta: { lastSubmission: { message: "4 windows" } } }), null, "没有时间的旧记录不摆出来");
  assert.deepEqual(leadFollowUp({ ...lead, meta: { lastSubmission: { at, message: "4 windows", preferredTime: 7 } } }), {
    at,
    message: "4 windows",
    serviceInterest: null,
    preferredTime: null,
  });
});

test("询盘列表：按客人最后一次写来的时间排——上周登记、今天又写的排最前；改状态不会让一行跳走", async (t) => {
  const day = (n: number) => new Date(`2026-10-${String(n).padStart(2, "0")}T12:00:00.000Z`);
  const row = (id: string, createdAt: Date, meta: unknown = null) => ({
    id,
    meta,
    message: "first",
    serviceInterest: null,
    preferredTime: null,
    createdAt,
  });
  const asked: Array<{ orderBy: unknown }> = [];
  patch(t, db.lead, {
    count: async () => 0,
    groupBy: async () => [],
    findMany: async (args: { orderBy: unknown }) => {
      asked.push(args);
      /// 库里按 updatedAt 给：刚改过状态的 old 在最前
      return [
        row("old-status-changed", day(10)),
        row("wrote-again", day(18), { lastSubmission: { at: day(24).toISOString(), message: "second" } }),
        row("new", day(22)),
      ];
    },
  });
  patch(t, db.linkClick, { count: async () => 0 });
  patch(t, db.trackedLink, { findMany: async () => [] });
  const { leads } = await loadLeadsDashboard("ws-1");
  assert.deepEqual(leads.map((lead) => lead.id), ["wrote-again", "new", "old-status-changed"]);
  assert.deepEqual(leads[0].followUp, { at: day(24).toISOString(), message: "second", serviceInterest: null, preferredTime: null });
  assert.equal(leads[1].followUp, null);
  assert.equal("meta" in leads[0], false, "meta 里有同意文本这些，不整个送去页面");
  assert.deepEqual(asked[0].orderBy, { updatedAt: "desc" }, "取最近动过的 200 条：很早登记、今天又写的才取得到");
});

test("商家手工录入撞上同一电话：仍按最新录入覆盖（商家本人写，可信）", async (t) => {
  const updates: Array<{ data: Record<string, unknown> }> = [];
  patch(t, db.lead, {
    findFirst: async () => wonManualLead(),
    update: async (args: { data: Record<string, unknown> }) => {
      updates.push(args);
      return { id: "lead-won" };
    },
  });
  const result = await createManualLead(
    "ws-1",
    manualLeadInputSchema.parse({ name: "王女士（已回电）", phone: "416-555-0100", email: "wang.new@example.com" }),
    NOW,
  );
  assert.deepEqual(result, { leadId: "lead-won", deduped: true });
  assert.equal(updates[0].data.name, "王女士（已回电）");
  assert.equal(updates[0].data.email, "wang.new@example.com");
  assert.equal("lastSubmission" in (updates[0].data.meta as Record<string, unknown>), false);
});

test("🔴 页级繁忙线：几个网段刷满共享桶后，真客户照样提交成功；新询盘打 page_burst 标记、这一单不发邮件", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  const buckets = rateLimitOk(t, [1, PUBLIC_LEAD_PAGE_HOURLY_NOTIFY_MAX + 1]);
  patch(t, db.trackedLink, { findFirst: async () => null });
  const created: Array<Record<string, unknown>> = [];
  patch(t, db.lead, {
    findFirst: async () => null,
    create: async (args: { data: Record<string, unknown> }) => {
      created.push(args.data);
      return { id: "lead-burst" };
    },
  });
  const result = await submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "visitor-real", now: NOW });
  assert.deepEqual(result, { leadId: "lead-burst", deduped: false, needsNotify: false, wroteAgain: false });
  assert.equal((created[0].meta as Record<string, unknown>).flagged, "page_burst");
  assert.deepEqual(
    buckets.map((bucket) => bucket.bucketKey),
    ["public-lead:ws-1:visitor-real", "public-lead-page:ws-1"],
  );
});

test("页级安全阀：只有远超正常流量（> 600 次/小时）才拒收，并附商家电话；繁忙线以下照常通知", async (t) => {
  assert.ok(PUBLIC_LEAD_PAGE_HOURLY_HARD_MAX >= PUBLIC_LEAD_PAGE_HOURLY_NOTIFY_MAX * 10);
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  rateLimitOk(t, [1, PUBLIC_LEAD_PAGE_HOURLY_HARD_MAX + 1]);
  patch(t, db.lead, {
    findFirst: async () => {
      throw new Error("rejected submissions must not reach the lead table");
    },
  });
  await assert.rejects(
    submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "v", now: NOW }),
    (error: unknown) => error instanceof LeadRateLimitedError && error.fallbackPhone === "+1 905 555 0100",
  );
});

test("访客闸先于页级桶：被访客闸拦下的请求不占页级额度", async (t) => {
  patch(t, db.workspace, { findUnique: async () => enabledWorkspace() });
  const buckets = rateLimitOk(t, [6]);
  await assert.rejects(
    submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "v", now: NOW }),
    LeadRateLimitedError,
  );
  assert.deepEqual(buckets.map((bucket) => bucket.bucketKey), ["public-lead:ws-1:v"]);
});

test("🔴 试点全局繁忙线：过了 200 次照收、不发邮件；过了 2000 次的安全阀才拒收", async (t) => {
  let globalCount = PUBLIC_PILOT_GLOBAL_HOURLY_NOTIFY_MAX + 1;
  patch(t, db.rateLimitBucket, {
    upsert: async (args: { where: { bucketKey_windowKey: { bucketKey: string } } }) => ({
      count: args.where.bucketKey_windowKey.bucketKey === "public-pilot-global" ? globalCount : 1,
    }),
  });
  let stored = 0;
  patch(t, db.pilotApplication, {
    create: async () => {
      stored += 1;
      return { id: `pilot-${stored}` };
    },
  });
  const input = pilotApplicationInputSchema.parse({
    company: "Kiln & Clay",
    email: "owner@shop.test",
    consent: true,
    consentVersion: PILOT_CONSENT_VERSION,
  });
  assert.deepEqual(await submitPilotApplication(input, { visitorHash: "v", now: NOW }), { id: "pilot-1", notify: false });

  globalCount = PUBLIC_PILOT_GLOBAL_HOURLY_HARD_MAX + 1;
  await assert.rejects(submitPilotApplication(input, { visitorHash: "v", now: NOW }), RateLimitExceededError);
  assert.equal(stored, 1, "only the safety valve refuses to store");
});

test("🔴 owner 账号已停用：询盘页当不存在；公开提交 404，不计限流、不落库", async (t) => {
  let disabledAt: Date | null = null;
  const selects: Array<Record<string, unknown>> = [];
  patch(t, db.workspace, {
    findUnique: async (args: { select: Record<string, unknown> }) => {
      selects.push(args.select);
      return enabledWorkspace({ owner: { disabledAt } });
    },
  });
  assert.equal((await getPublicLeadPage("sunny-shutter"))?.workspaceId, "ws-1");
  assert.deepEqual(selects[0].owner, { select: { disabledAt: true } });

  disabledAt = new Date("2026-10-25T00:00:00.000Z");
  assert.equal(await getPublicLeadPage("sunny-shutter"), null);
  const boom = async () => {
    throw new Error("a disabled owner's page must not rate-limit or store anything");
  };
  patch(t, db.rateLimitBucket, { upsert: boom });
  patch(t, db.lead, { findFirst: boom, create: boom, update: boom });
  await assert.rejects(
    submitPublicLead(publicLeadInputSchema.parse(validPublicLead), { visitorHash: "v", now: NOW }),
    LeadPageNotFoundError,
  );
});

test("询盘页上看得到第二次留言：时间栏写「又来留言 · 时间」，这一次说的在上面，上一次说的压在下面；三种语言", () => {
  const lead = {
    id: "lead-1",
    source: "lead_page",
    name: "Jeanne Roy",
    phone: "514 555-0199",
    email: null,
    serviceInterest: "Toile motorisée",
    preferredTime: "weekday_evening",
    selfReportedSource: null,
    message: "3 fenêtres",
    status: "CONTACTED" as const,
    contactedAt: "2026-10-21T15:00:00.000Z",
    bookedAt: null,
    wonAt: null,
    verifiedAt: null,
    createdAt: "2026-10-20T15:00:00.000Z",
    trackedLink: null,
    followUp: { at: "2026-10-24T15:00:00.000Z", message: "Finalement samedi, 4 fenêtres", serviceInterest: "Toile solaire", preferredTime: "weekend" },
  };
  const words = { "en-US": ["Wrote again", "Earlier"], "fr-CA": ["A réécrit", "Avant"], "zh-CN": ["又来留言", "上一次"] } as const;
  for (const locale of LOCALES) {
    const html = renderPage(locale, React.createElement(LeadsBoard, { locale, leads: [lead] }));
    const [again, before] = words[locale];
    const mark = html.indexOf('data-testid="lead-wrote-again"');
    assert.ok(mark > 0 && html.slice(mark, mark + 200).includes(`${again} · `), `${locale}: ${html.slice(mark, mark + 200)}`);
    const order = ["Toile solaire", "Finalement samedi, 4 fenêtres", `>${before}<`, "Toile motorisée", "3 fenêtres"].map((part) => html.indexOf(part));
    assert.ok(order.every((at) => at > 0), `${locale}: ${order}`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${locale}: 这一次的在上，上一次的在下`);
    /// 没再写过的那一行和以前一样
    const plain = renderPage(locale, React.createElement(LeadsBoard, { locale, leads: [{ ...lead, followUp: null }] }));
    assert.doesNotMatch(plain, new RegExp(`${again}|>${before}<|lead-wrote-again`));
    assert.ok(plain.includes("3 fenêtres"));
  }
});
