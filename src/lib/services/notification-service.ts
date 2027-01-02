import { after } from "next/server";
import { db } from "@/lib/db";
import type { Locale } from "@/i18n/config";
import { fillGrowth, getGrowthCopy, labelFor } from "@/i18n/growth-copy";
import { getInquiryEmailCopy } from "@/i18n/inquiry-email-copy";
import { getPasswordResetCopy } from "@/i18n/password-reset-copy";
import { contactAffiliateNote, contactEmail, founderNotifyEmail } from "@/lib/config/contact";
import { accountLocale } from "@/lib/services/account-locale-service";
import { EMAIL_SENDER_LINE, emailHtml } from "@/lib/services/email-template";
import { markCapability } from "@/lib/services/capability-status-service";
import { leadFollowUp } from "@/lib/services/lead-service";
import { RateLimitExceededError, bumpRateLimit, hourlyWindowKey, releaseRateLimit } from "@/lib/services/rate-limit-service";

/**
 * 新询盘 / 试点申请 / 密码重置的邮件（计划 D8；密码重置为 1025 整合轮），以及全站共用的发信函数 sendEmail。
 * 「片子做好了 / 没做成」的邮件在 video-notification-service.ts（自己的定时任务、去重与重试），只借这里的 sendEmail。
 *
 *  - 配了 RESEND_API_KEY + EMAIL_FROM 才发邮件：直接调 Resend REST，不引 SDK。
 *  - 没配就只打一行日志（站内角标兜底）；发信 key 与域名 DNS 是创始人提供的外部依赖。
 *  - 发送成功才写 notifiedAt（条件更新，重复调用不重复写）；任何失败都只记日志、绝不抛出——
 *    表单提交永远不被邮件拖住（路由里用 runAfterResponse 在响应之后跑）。
 *  - 每封信两份：纯文本，和同样内容的一张版（email-template.ts）。
 *  - 一封信只用一种语言：询盘用商家账号记下的语言（没记过用英文），密码重置用他申请时那个页面的语言；
 *    给创始人的两封内部信用英文。
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 8_000;

export type NotifyOutcome =
  | { sent: true }
  | { sent: false; reason: "not_configured" | "already_notified" | "not_found" | "send_failed" | "nothing_new" | "too_soon" | "owner_disabled" };

type EmailConfig = { apiKey: string; from: string };

export function emailConfig(env: NodeJS.ProcessEnv = process.env): EmailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

export function founderEmail(env: NodeJS.ProcessEnv = process.env): string {
  return founderNotifyEmail(env);
}

/**
 * 邮件里链接的站点根地址：只认部署配置（APP_BASE_URL / NEXT_PUBLIC_APP_URL / Vercel 生产域名），
 * 从不取请求的 Host 头——否则伪造 Host 就能让重置邮件里的链接指向别人的站点。
 */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = (env.APP_BASE_URL || env.NEXT_PUBLIC_APP_URL)?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null;
}

/** 主题行不能带换行（邮件头注入），也别太长。 */
export function safeSubject(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 140);
}

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  /** 额外的邮件头（如 List-Unsubscribe）；值里的换行一律清掉，防邮件头注入 */
  headers?: Record<string, string>;
  /** 同一封信重试时用同一个键，Resend 24 小时内只发一次（Idempotency-Key，最长 256 字符） */
  idempotencyKey?: string;
}

export async function sendEmail(
  message: EmailMessage,
  config: EmailConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const response = await fetchImpl(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey.slice(0, 256) } : {}),
    },
    body: JSON.stringify({
      from: config.from,
      to: message.to,
      subject: safeSubject(message.subject),
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      ...(message.headers
        ? {
            headers: Object.fromEntries(
              Object.entries(message.headers).map(([name, value]) => [name, value.replace(/[\r\n]+/g, " ")]),
            ),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  /// 上一次其实已经收下、只是我们没等到回音，而这次的正文有一点不同：同一个键换了内容会回 409。那封信已经在路上了
  if (message.idempotencyKey && response.status === 409 && (await resendErrorName(response)) === "invalid_idempotent_request") {
    return true;
  }
  if (!response.ok) {
    /// 不把 Resend 的响应体整段打进日志（可能回显收件人）；状态码足够排查
    console.warn("[notify] resend rejected", { status: response.status });
  }
  /// C4 · 「邮件通知」实时回写：发出去了 → 正常；key 无效 / 发信域名未验证（401/403）→ 暂停。
  /// 422（某个收件人地址不合法）是这一封信的问题，不改能力状态。
  if (response.ok) {
    await markCapability("email", "success", { detail: { provider: "resend" } });
  } else if (response.status === 401 || response.status === 403) {
    await markCapability("email", { error: { status: response.status } }, { detail: { provider: "resend" } });
  }
  return response.ok;
}

async function resendErrorName(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
  return typeof body?.name === "string" ? body.name : null;
}

/** 只留有内容的几项：没填的不占一行 */
function filled(entries: Array<[string, string | null | undefined]>): Array<[string, string]> {
  return entries.filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()));
}

function lines(entries: Array<[string, string]>, template = "{label}: {value}"): string {
  return entries.map(([label, value]) => fillGrowth(template, { label, value })).join("\n");
}

type NotifyDeps = { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; now?: Date };

/**
 * 新询盘 → 只发给商家（工作区 owner）。访客同意的是「这家店可以联系我」，所以姓名、电话、留言
 * 不抄送给任何别的人（2026-12-31 起取消给创始人的密送）。
 * owner 账号被停用时不发给他，改给创始人一条不带任何个人信息的提醒：某个工作区有询盘等人处理。
 */
export function notifyNewLead(leadId: string, deps: NotifyDeps = {}): Promise<NotifyOutcome> {
  return notifyLead(leadId, "new", deps);
}

/**
 * 同一位客人 7 天内又填了一次表、说的和上次不一样（改了预约、多问一句）→ 再给商家发一封，正文是这一次说的。
 * 一条询盘一小时最多一封：表单是公开的，知道电话的任何人都能再填一次，不能拿它往商家邮箱里灌信。
 */
export function notifyLeadWroteAgain(leadId: string, deps: NotifyDeps = {}): Promise<NotifyOutcome> {
  return notifyLead(leadId, "again", deps);
}

async function notifyLead(leadId: string, kind: "new" | "again", deps: NotifyDeps): Promise<NotifyOutcome> {
  const env = deps.env ?? process.env;
  const wroteAgainBucket = `lead-wrote-again:${leadId}`;
  /// 「又来留言」这一小时的那一封，是这一次占下的才记在这里：没发出去要还回去，不然这一小时里客人再写什么商家都收不到
  let heldHour: string | null = null;
  let sent = false;
  try {
    const config = emailConfig(env);
    if (!config) {
      console.info("[notify] 未配置 RESEND_API_KEY / EMAIL_FROM，跳过新询盘邮件", { leadId });
      return { sent: false, reason: "not_configured" };
    }
    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        meta: true,
        name: true,
        phone: true,
        email: true,
        serviceInterest: true,
        preferredTime: true,
        selfReportedSource: true,
        message: true,
        source: true,
        notifiedAt: true,
        trackedLink: { select: { label: true, channel: true } },
        workspace: { select: { name: true, owner: { select: { id: true, email: true, disabledAt: true } } } },
      },
    });
    if (!lead) return { sent: false, reason: "not_found" };
    const again = kind === "again" ? leadFollowUp(lead) : null;
    if (kind === "again") {
      if (!again) return { sent: false, reason: "nothing_new" };
      if (lead.workspace.owner.disabledAt) return { sent: false, reason: "owner_disabled" };
      const hour = hourlyWindowKey(deps.now ?? new Date());
      const claimed = await bumpRateLimit(wroteAgainBucket, hour, 1).then(
        () => true,
        (error: unknown) => {
          if (error instanceof RateLimitExceededError) return false;
          throw error;
        },
      );
      if (!claimed) return { sent: false, reason: "too_soon" };
      heldHour = hour;
    } else {
      if (lead.notifiedAt) return { sent: false, reason: "already_notified" };
      if (lead.workspace.owner.disabledAt) return await noticeInquiryWaiting(lead, config, env, deps);
    }
    /// 又来留言的那一封：要什么、什么时候、留言都是这一次说的
    const request = again ?? lead;

    const locale = await accountLocale(lead.workspace.owner.id);
    const copy = getInquiryEmailCopy(locale);
    const words = getGrowthCopy(locale);
    const source = lead.trackedLink
      ? [words.sources.tracked_link, lead.trackedLink.label, labelFor(words.channels, lead.trackedLink.channel)]
          .filter(Boolean)
          .join(" · ")
      : labelFor(words.sources, lead.source);
    const base = appBaseUrl(env);
    const heading = again
      ? fillGrowth(copy.againHeading, { name: lead.name, business: lead.workspace.name })
      : fillGrowth(copy.heading, { business: lead.workspace.name });
    const rows = filled([
      [copy.name, lead.name],
      [copy.phone, lead.phone],
      [copy.email, lead.email],
      [copy.request, request.serviceInterest],
      [copy.preferredTime, labelFor(words.preferredTimes, request.preferredTime)],
      [copy.heardFrom, labelFor(words.selfReported, lead.selfReportedSource)],
      [copy.source, source],
      [copy.message, request.message],
    ]);
    const reply = lead.email ? fillGrowth(copy.replyReaches, { email: lead.email }) : copy.replyReachesNobody;
    const text = [heading, "", lines(rows, copy.line), "", reply, ...(base ? ["", copy.open, `${base}/app/leads`] : []), "", EMAIL_SENDER_LINE[locale]].join("\n");
    const html = emailHtml({
      locale,
      heading,
      paragraphs: [],
      rows,
      action: base ? { label: copy.button, url: `${base}/app/leads` } : undefined,
      after: [reply],
      footer: [copy.footer, EMAIL_SENDER_LINE[locale]],
    });

    sent = await sendEmail(
      {
        to: [lead.workspace.owner.email],
        subject: [fillGrowth(again ? copy.againSubject : copy.subject, { name: lead.name }), request.serviceInterest].filter(Boolean).join(" · "),
        text,
        html,
        /// 不拿我们自己的邮箱兜底：回信里带着客人的姓名、电话和留言，不该到我们这里
        ...(lead.email ? { replyTo: lead.email } : {}),
      },
      config,
      deps.fetchImpl,
    );
    if (!sent) return { sent: false, reason: "send_failed" };
    if (!again) await db.lead.updateMany({ where: { id: lead.id, notifiedAt: null }, data: { notifiedAt: deps.now ?? new Date() } });
    return { sent: true };
  } catch (error) {
    console.warn(`[notify] ${kind === "again" ? "wrote-again" : "new lead"} email failed`, {
      leadId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, reason: "send_failed" };
  } finally {
    if (heldHour && !sent) await releaseRateLimit(wroteAgainBucket, heldHour).catch(() => undefined);
  }
}

/** owner 已停用：只告诉创始人「有一条询盘在等人处理」，不写访客的任何信息（在后台按编号看）。 */
async function noticeInquiryWaiting(
  lead: { id: string; workspace: { name: string } },
  config: EmailConfig,
  env: NodeJS.ProcessEnv,
  deps: NotifyDeps,
): Promise<NotifyOutcome> {
  const ok = await sendEmail(
    {
      to: [founderEmail(env)],
      subject: `Inquiry waiting: ${lead.workspace.name}`,
      text: [
        `A new inquiry is waiting in workspace "${lead.workspace.name}", whose owner account is disabled. Nobody was notified.`,
        "",
        `Inquiry id: ${lead.id}`,
      ].join("\n"),
    },
    config,
    deps.fetchImpl,
  );
  if (!ok) return { sent: false, reason: "send_failed" };
  await db.lead.updateMany({ where: { id: lead.id, notifiedAt: null }, data: { notifiedAt: deps.now ?? new Date() } });
  return { sent: true };
}

/** 试点申请 → 创始人（AIVORA_FOUNDER_EMAIL，没配就是对外联系邮箱）。 */
export async function notifyPilotApplication(applicationId: string, deps: NotifyDeps = {}): Promise<NotifyOutcome> {
  const env = deps.env ?? process.env;
  try {
    const config = emailConfig(env);
    if (!config) {
      console.info("[notify] 未配置 RESEND_API_KEY / EMAIL_FROM，跳过试点申请邮件", { applicationId });
      return { sent: false, reason: "not_configured" };
    }
    const application = await db.pilotApplication.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        name: true,
        company: true,
        email: true,
        phone: true,
        whatsapp: true,
        wechat: true,
        website: true,
        industry: true,
        city: true,
        monthlyLeadSpend: true,
        message: true,
        locale: true,
        source: true,
        notifiedAt: true,
      },
    });
    if (!application) return { sent: false, reason: "not_found" };
    if (application.notifiedAt) return { sent: false, reason: "already_notified" };

    const en = getGrowthCopy("en-US");
    const who = application.company ?? application.name ?? application.email ?? application.phone ?? "—";
    const base = appBaseUrl(env);
    const heading = `Call request: ${who}`;
    /// 城市、网站、广告花费 2027-01-02 起表单不再问；以前的申请重发时照样带上
    const rows = filled([
      ["Shop", application.company],
      ["Sells", application.industry],
      ["Name", application.name],
      ["Email", application.email],
      ["Phone", application.phone],
      ["WhatsApp", application.whatsapp],
      ["WeChat", application.wechat],
      ["City", application.city],
      ["Website", application.website],
      ["Monthly ad spend", labelFor(en.spend, application.monthlyLeadSpend)],
      ["Message", application.message],
      ["Page language", application.locale],
      ["Source", application.source],
    ]);
    const text = [heading, "", lines(rows), ...(base ? ["", `${base}/app/leads`] : [])].join("\n");
    const html = emailHtml({
      locale: "en-US",
      heading,
      paragraphs: [],
      rows,
      action: base ? { label: "Open the applications", url: `${base}/app/leads` } : undefined,
      footer: ["Sent by the form on the Aivora home page."],
    });

    const ok = await sendEmail(
      { to: [founderEmail(env)], subject: heading, text, html },
      config,
      deps.fetchImpl,
    );
    if (!ok) return { sent: false, reason: "send_failed" };
    await db.pilotApplication.updateMany({
      where: { id: application.id, notifiedAt: null },
      data: { notifiedAt: deps.now ?? new Date() },
    });
    return { sent: true };
  } catch (error) {
    console.warn("[notify] pilot application email failed", {
      applicationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, reason: "send_failed" };
  }
}

/** 密码重置邮件（纯文本）：用他申请时那个页面的语言写。 */
export function passwordResetEmailMessage(input: {
  link: string;
  locale: Locale;
  expiresInMinutes: number;
  contact: string;
}): { subject: string; text: string; html: string } {
  const copy = getPasswordResetCopy(input.locale).email;
  const action = copy.action.replace("{minutes}", String(input.expiresInMinutes));
  /// 联系邮箱还挂在关联公司域名上时，跟一句说明这是谁的邮箱；最后一行说这是谁写来的
  const help = [copy.help.replace("{contact}", input.contact), contactAffiliateNote(input.contact, input.locale)].filter(Boolean).join(" ");
  const footer = [help, EMAIL_SENDER_LINE[input.locale]];
  return {
    subject: copy.subject,
    text: [copy.intro, "", action, input.link, "", copy.ignore, ...footer].join("\n"),
    html: emailHtml({
      locale: input.locale,
      heading: copy.subject,
      paragraphs: [copy.intro, action],
      action: { label: copy.button, url: input.link },
      after: [copy.ignore],
      footer,
    }),
  };
}

/**
 * 发密码重置邮件。与其它通知同一规矩：没配发信只记日志，任何失败都只记日志、绝不抛出；
 * 日志里不写收件人、不写链接（链接里就是令牌）。
 */
export async function sendPasswordResetEmail(
  input: { to: string; link: string; locale: Locale; expiresInMinutes: number },
  deps: NotifyDeps = {},
): Promise<NotifyOutcome> {
  const env = deps.env ?? process.env;
  try {
    const config = emailConfig(env);
    if (!config) {
      console.info("[notify] 未配置 RESEND_API_KEY / EMAIL_FROM，跳过密码重置邮件");
      return { sent: false, reason: "not_configured" };
    }
    const message = passwordResetEmailMessage({
      link: input.link,
      locale: input.locale,
      expiresInMinutes: input.expiresInMinutes,
      contact: contactEmail(env),
    });
    const ok = await sendEmail({ to: [input.to], ...message }, config, deps.fetchImpl);
    return ok ? { sent: true } : { sent: false, reason: "send_failed" };
  } catch (error) {
    console.warn("[notify] password reset email failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, reason: "send_failed" };
  }
}

/**
 * 在响应发出之后再跑（Vercel 上函数会等它跑完）；不在请求作用域里（脚本、测试）就直接异步跑。
 * 任务本身吞掉异常，这里只兜底。
 */
export function runAfterResponse(task: () => Promise<unknown>): void {
  const guarded = () => task().catch(() => undefined);
  try {
    after(guarded);
  } catch {
    void guarded();
  }
}
