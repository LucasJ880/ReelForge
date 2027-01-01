import { after } from "next/server";
import { db } from "@/lib/db";
import type { Locale } from "@/i18n/config";
import { fillGrowth, getGrowthCopy, labelFor } from "@/i18n/growth-copy";
import { getInquiryEmailCopy } from "@/i18n/inquiry-email-copy";
import { getPasswordResetCopy } from "@/i18n/password-reset-copy";
import { contactEmail, founderNotifyEmail } from "@/lib/config/contact";
import { accountLocale } from "@/lib/services/account-locale-service";
import { markCapability } from "@/lib/services/capability-status-service";

/**
 * 新询盘 / 试点申请 / 密码重置的邮件（计划 D8；密码重置为 1025 整合轮），以及全站共用的发信函数 sendEmail。
 * 「片子做好了 / 没做成」的邮件在 video-notification-service.ts（自己的定时任务、去重与重试），只借这里的 sendEmail。
 *
 *  - 配了 RESEND_API_KEY + EMAIL_FROM 才发邮件：直接调 Resend REST，不引 SDK。
 *  - 没配就只打一行日志（站内角标与每日汇总兜底）；发信 key 与域名 DNS 是创始人提供的外部依赖。
 *  - 发送成功才写 notifiedAt（条件更新，重复调用不重复写）；任何失败都只记日志、绝不抛出——
 *    表单提交永远不被邮件拖住（路由里用 runAfterResponse 在响应之后跑）。
 *  - 这里的三种正文只用纯文本：不带样式，也就不会把颜色字面量带进源码。
 *  - 给客户的信只用一种语言：询盘用商家账号记下的语言（没记过用英文），密码重置用他申请时那个页面的语言。
 *    给创始人的两封是内部信，中英都写。
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 8_000;

export type NotifyOutcome =
  | { sent: true }
  | { sent: false; reason: "not_configured" | "no_recipient" | "already_notified" | "not_found" | "send_failed" };

type EmailConfig = { apiKey: string; from: string };

export function emailConfig(env: NodeJS.ProcessEnv = process.env): EmailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

export function founderEmail(env: NodeJS.ProcessEnv = process.env): string | null {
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

function lines(entries: Array<[string, string | null | undefined]>, template = "{label}: {value}"): string {
  return entries
    .filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()))
    .map(([label, value]) => fillGrowth(template, { label, value }))
    .join("\n");
}

type NotifyDeps = { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; now?: Date };

/**
 * 新询盘 → 只发给商家（工作区 owner）。访客同意的是「这家店可以联系我」，所以姓名、电话、留言
 * 不抄送给任何别的人（2026-12-31 起取消给创始人的密送）。
 * owner 账号被停用时不发给他，改给创始人一条不带任何个人信息的提醒：某个工作区有询盘等人处理。
 */
export async function notifyNewLead(leadId: string, deps: NotifyDeps = {}): Promise<NotifyOutcome> {
  const env = deps.env ?? process.env;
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
    if (lead.notifiedAt) return { sent: false, reason: "already_notified" };

    if (lead.workspace.owner.disabledAt) return await noticeInquiryWaiting(lead, config, env, deps);

    const locale = await accountLocale(lead.workspace.owner.id);
    const copy = getInquiryEmailCopy(locale);
    const words = getGrowthCopy(locale);
    const source = lead.trackedLink
      ? [words.sources.tracked_link, lead.trackedLink.label, labelFor(words.channels, lead.trackedLink.channel)]
          .filter(Boolean)
          .join(" · ")
      : labelFor(words.sources, lead.source);
    const base = appBaseUrl(env);
    const text = [
      fillGrowth(copy.heading, { business: lead.workspace.name }),
      "",
      lines(
        [
          [copy.name, lead.name],
          [copy.phone, lead.phone],
          [copy.email, lead.email],
          [copy.request, lead.serviceInterest],
          [copy.preferredTime, labelFor(words.preferredTimes, lead.preferredTime)],
          [copy.heardFrom, labelFor(words.selfReported, lead.selfReportedSource)],
          [copy.source, source],
          [copy.message, lead.message],
        ],
        copy.line,
      ),
      "",
      lead.email ? fillGrowth(copy.replyReaches, { email: lead.email }) : copy.replyReachesNobody,
      ...(base ? ["", copy.open, `${base}/app/leads`] : []),
    ].join("\n");

    const ok = await sendEmail(
      {
        to: [lead.workspace.owner.email],
        subject: [fillGrowth(copy.subject, { name: lead.name }), lead.serviceInterest].filter(Boolean).join(" · "),
        text,
        /// 不拿我们自己的邮箱兜底：回信里带着客人的姓名、电话和留言，不该到我们这里
        ...(lead.email ? { replyTo: lead.email } : {}),
      },
      config,
      deps.fetchImpl,
    );
    if (!ok) return { sent: false, reason: "send_failed" };
    await db.lead.updateMany({ where: { id: lead.id, notifiedAt: null }, data: { notifiedAt: deps.now ?? new Date() } });
    return { sent: true };
  } catch (error) {
    console.warn("[notify] new lead email failed", {
      leadId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, reason: "send_failed" };
  }
}

/** owner 已停用：只告诉创始人「有一条询盘在等人处理」，不写访客的任何信息（在后台按编号看）。 */
async function noticeInquiryWaiting(
  lead: { id: string; workspace: { name: string } },
  config: EmailConfig,
  env: NodeJS.ProcessEnv,
  deps: NotifyDeps,
): Promise<NotifyOutcome> {
  const founder = founderEmail(env);
  if (!founder) return { sent: false, reason: "no_recipient" };
  const ok = await sendEmail(
    {
      to: [founder],
      subject: `有询盘等人处理 Inquiry waiting: ${lead.workspace.name}`,
      text: [
        `工作区「${lead.workspace.name}」收到一条新询盘，但它的负责人账号已停用，没有通知到任何人。`,
        `A new inquiry is waiting in workspace "${lead.workspace.name}", whose owner account is disabled. Nobody was notified.`,
        "",
        `询盘编号 / Inquiry id: ${lead.id}`,
      ].join("\n"),
    },
    config,
    deps.fetchImpl,
  );
  if (!ok) return { sent: false, reason: "send_failed" };
  await db.lead.updateMany({ where: { id: lead.id, notifiedAt: null }, data: { notifiedAt: deps.now ?? new Date() } });
  return { sent: true };
}

/** 试点申请 → 创始人（AIVORA_FOUNDER_EMAIL）。没配收件人就只记日志。 */
export async function notifyPilotApplication(applicationId: string, deps: NotifyDeps = {}): Promise<NotifyOutcome> {
  const env = deps.env ?? process.env;
  try {
    const config = emailConfig(env);
    if (!config) {
      console.info("[notify] 未配置 RESEND_API_KEY / EMAIL_FROM，跳过试点申请邮件", { applicationId });
      return { sent: false, reason: "not_configured" };
    }
    const founder = founderEmail(env);
    if (!founder) {
      console.info("[notify] 未配置 AIVORA_FOUNDER_EMAIL，跳过试点申请邮件", { applicationId });
      return { sent: false, reason: "no_recipient" };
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
    const text = [
      "试点申请 / Pilot application",
      "",
      lines([
        ["称呼 / Name", application.name],
        ["公司 / Business", application.company],
        ["行业 / Industry", application.industry],
        ["城市 / City", application.city],
        ["邮箱 / Email", application.email],
        ["电话 / Phone", application.phone],
        ["WhatsApp", application.whatsapp],
        ["微信 / WeChat", application.wechat],
        ["网站 / Website", application.website],
        ["获客月花费 / Monthly spend", labelFor(en.spend, application.monthlyLeadSpend)],
        ["留言 / Message", application.message],
        ["语言 / Locale", application.locale],
        ["来源 / Source", application.source],
      ]),
      "",
      base ? `${base}/app/leads` : "",
    ]
      .join("\n")
      .trim();

    const ok = await sendEmail(
      { to: [founder], subject: `试点申请 Pilot application: ${who}`, text },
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
}): { subject: string; text: string } {
  const copy = getPasswordResetCopy(input.locale).email;
  return {
    subject: copy.subject,
    text: [
      copy.intro,
      "",
      copy.action.replace("{minutes}", String(input.expiresInMinutes)),
      input.link,
      "",
      copy.ignore,
      copy.help.replace("{contact}", input.contact),
    ].join("\n"),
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
    const ok = await sendEmail({ to: [input.to], subject: message.subject, text: message.text }, config, deps.fetchImpl);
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
