import { createHmac, timingSafeEqual } from "node:crypto";
import { DeliveryOrderStatus, FinalVideoStatus, Prisma, VideoBriefStatus, VideoJobStatus } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import { getFilmEmailCopy, toEmailLocale, type EmailLocale } from "@/i18n/film-email-copy";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { db } from "@/lib/db";
import { isDemoAccountEmail, isReservedTestEmail } from "@/lib/demo-account";
import { libraryHeadline } from "@/lib/library/display-title";
import { isMissingTableError } from "@/lib/prisma-errors";
import { EMAIL_SENDER_LINE, emailHtml } from "@/lib/services/email-template";
import { appBaseUrl, emailConfig, sendEmail, type EmailMessage } from "@/lib/services/notification-service";
import { CUSTOMER_CANCELLED_CLASS } from "@/lib/services/single-video-cancel-service";

/**
 * 「片子做好了 / 没做成」的邮件（2026-12-31）。一条片要等 10–60 分钟，商家会关掉页面；没有这封信，
 * 做好了他不知道，失败了他也不知道还得再点一次。
 *
 *  - 由自己的定时任务 /api/cron/video-notifications 扫库发，不挂在状态变化上：失败在好几处落库，
 *    扫一遍才不会漏；邮件商慢了也拖不住轮询与合成。
 *  - 一条片「做好了」只发一封（换字幕、重做一段不再发）；「没做成」每失败一轮发一封，
 *    而且要等额度退回满 5 分钟——这样「没有用掉额度」永远是真话，刚点了重试的也不会被打扰。
 *  - 不发给：机器任务（它们走签名回调）、演示 / 测试 / 已停用的账号、自己关掉了这类邮件的账号、自己取消的片。
 *  - 表 VideoNotification 一行一封，唯一键 (片, 结局, 轮次)。先抢占再发，发之前按当时的情况重新判一遍。
 *    发信带去重键：发出去了却没来得及记下来，下一次重发也不会让商家收到两封。
 *  - 表还没建（P2021）整个功能是空操作。开关 VIDEO_EMAIL_NOTIFICATIONS；没配发信时本来就是关的。
 *
 * 日志搜 `[film-email]`，只写编号与分类，不写邮箱与标题。
 */

const LOOKBACK_MS = 24 * 60 * 60_000;
export const FAILED_SETTLE_MS = 5 * 60_000;
const STUCK_SENDING_MS = 10 * 60_000;
const MAX_FILMS_PER_SCAN = 200;
const MAX_EMAILS_PER_TICK = 20;
/**
 * 每次没发出去之后各等几分钟，合起来约 16 小时：邮件商出一次故障常常是几个小时，以前 36 分钟就放弃，
 * 那段时间里做好的片谁也收不到信。最后一次还不行才不再试，并告诉团队。
 */
const RETRY_DELAYS_MIN = [1, 5, 30, 60, 120, 240, 480] as const;
const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;

type Env = NodeJS.ProcessEnv;
export type FilmEmailKind = "READY" | "FAILED";

/* ── 开关与账号设置 ─────────────────────────────────────────────────── */

function signingSecret(env: Env): string | null {
  return env.AUTH_SECRET?.trim() || null;
}

/** 全站会不会发成片邮件：配好了发信（外加站点地址与签名密钥）就发，VIDEO_EMAIL_NOTIFICATIONS=off 是总闸。 */
export function filmEmailsEnabled(env: Env = process.env): boolean {
  const flag = env.VIDEO_EMAIL_NOTIFICATIONS?.trim().toLowerCase();
  if (flag && ["off", "0", "false", "no"].includes(flag)) return false;
  return Boolean(emailConfig(env) && appBaseUrl(env) && signingSecret(env));
}

function canReceive(email: string): boolean {
  return !isDemoAccountEmail(email) && !isReservedTestEmail(email);
}

/** 这个账号会不会真的收到邮件。页面上要写「做好了发邮件给你」之前用它问；拿不准（表没建、库抖动）一律当不会。 */
export async function filmEmailsEnabledFor(
  user: { id: string; email?: string | null },
  env: Env = process.env,
): Promise<boolean> {
  if (!filmEmailsEnabled(env) || !user.email || !canReceive(user.email)) return false;
  try {
    const setting = await db.accountSetting.findUnique({ where: { userId: user.id }, select: { filmEmailsOff: true } });
    return !setting?.filmEmailsOff;
  } catch {
    return false;
  }
}

/* ── 「不再收到这类邮件」的链接（不用登录） ─────────────────────────── */

function offSignature(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(`film-emails-off:${userId}`).digest("base64url");
}

/** 签死在账号上、不过期：半年前的邮件里点出来也得有用。 */
export function filmEmailSettingsUrl(userId: string, locale: EmailLocale, env: Env = process.env): string | null {
  const base = appBaseUrl(env);
  const secret = signingSecret(env);
  if (!base || !secret) return null;
  return `${base}${filmEmailSettingsPath(`${userId}.${offSignature(userId, secret)}`, locale)}`;
}

export function filmEmailSettingsPath(token: string, locale: EmailLocale): string {
  return `/privacy/film-emails?${new URLSearchParams({ t: token, lang: locale })}`;
}

/** 链接里的令牌 → 账号；签名对不上回 null。 */
export function readFilmEmailToken(token: string, env: Env = process.env): string | null {
  const secret = signingSecret(env);
  const split = token.lastIndexOf(".");
  if (!secret || split < 1) return null;
  const userId = token.slice(0, split);
  const given = Buffer.from(token.slice(split + 1));
  const expected = Buffer.from(offSignature(userId, secret));
  return given.length === expected.length && timingSafeEqual(given, expected) ? userId : null;
}

export async function areFilmEmailsOff(userId: string): Promise<boolean> {
  const setting = await db.accountSetting.findUnique({ where: { userId }, select: { filmEmailsOff: true } });
  return setting?.filmEmailsOff ?? false;
}

export async function setFilmEmailsOff(userId: string, off: boolean): Promise<void> {
  await db.accountSetting.upsert({
    where: { userId },
    create: { userId, filmEmailsOff: off },
    update: { filmEmailsOff: off },
  });
}

/* ── 该不该发 ───────────────────────────────────────────────────────── */

const FILM_SELECT = {
  id: true,
  status: true,
  finalVideoUrl: true,
  brandedVideoUrl: true,
  takedownAt: true,
  quotaRefundedAt: true,
  finalVideo: { select: { status: true, startedAt: true } },
  videoJobs: {
    select: { status: true, createdAt: true, availableAt: true, finishedAt: true, replacesJobId: true, submissionErrorClass: true },
  },
  storyboardRun: { select: { machineVideoTask: { select: { id: true } } } },
  contentAngle: {
    select: {
      round: {
        select: {
          deliveryOrder: {
            select: {
              id: true,
              title: true,
              status: true,
              targetLanguage: true,
              createdBy: { select: { id: true, email: true, disabledAt: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.VideoBriefSelect;

export type FilmEmailSubject = Prisma.VideoBriefGetPayload<{ select: typeof FILM_SELECT }>;

const UNFINISHED: readonly VideoJobStatus[] = [VideoJobStatus.QUEUED, VideoJobStatus.RUNNING, VideoJobStatus.PAUSED];

/**
 * 不该发的原因；null = 该发。入队前和真正发出之前判的是同一套。
 * startedAt：这个功能第一次开始跑的时刻，在它之前出的片一律不补发。
 */
export function filmEmailSkipReason(
  kind: FilmEmailKind,
  film: FilmEmailSubject,
  now: Date,
  startedAt: Date,
): string | null {
  const order = film.contentAngle.round.deliveryOrder;
  const owner = order.createdBy;
  if (!owner || owner.disabledAt || !canReceive(owner.email)) return "no_recipient";
  if (film.storyboardRun?.machineVideoTask) return "machine_task";
  if (film.takedownAt || order.status === DeliveryOrderStatus.CANCELLED) return "withdrawn";

  const delivered = Boolean(film.finalVideoUrl || film.brandedVideoUrl);
  if (kind === "READY") {
    if (!delivered) return "not_delivered";
    /// 老片换字幕、重做一段之后成片也会重新变成「做好了」：看原片是什么时候出的，不看成片
    const madeSinceStart = film.videoJobs.some(
      (job) => !job.replacesJobId && job.finishedAt !== null && job.finishedAt >= startedAt,
    );
    return madeSinceStart ? null : "before_start";
  }

  if (delivered) return "delivered";
  /// 点了重试会清掉退款标记，所以「已退款」本身就等于「这一轮失败了，还没人重试」
  if (!film.quotaRefundedAt) return "retried";
  if (film.quotaRefundedAt < startedAt) return "before_start";
  if (now.getTime() - film.quotaRefundedAt.getTime() < FAILED_SETTLE_MS) return "not_settled";
  if (film.status !== VideoBriefStatus.RENDER_FAILED && film.finalVideo?.status !== FinalVideoStatus.FAILED) {
    return "not_failed";
  }
  if (film.videoJobs.some((job) => UNFINISHED.includes(job.status))) return "retried";
  if (film.videoJobs.some((job) => job.submissionErrorClass === CUSTOMER_CANCELLED_CLASS)) return "cancelled";
  /// 很久以前卡住、现在才被收尾退额度的片：人早就不等了，这时来信只会让他摸不着头脑。
  /// 这一轮从哪儿算起：各段开拍和最近一次开始合成里晚的那个（片子拍好几天之后改字幕、重新合成没成，人是在等的）
  const waitedFor = film.quotaRefundedAt.getTime() - LOOKBACK_MS;
  const roundStarts = [...film.videoJobs.map((job) => job.availableAt ?? job.createdAt), film.finalVideo?.startedAt].filter(
    (start): start is Date => start instanceof Date,
  );
  if (roundStarts.length > 0 && roundStarts.every((start) => start.getTime() < waitedFor)) {
    return "too_old";
  }
  return null;
}

/* ── 正文 ───────────────────────────────────────────────────────────── */

/// 网址结尾：全小写、全大写都算
const BARE_ADDRESS = /(?:[\p{L}\p{N}-]+\.)+(?:[a-z]{2,24}|[A-Z]{2,24})(?![\p{L}\p{N}])(?:[/?#:]\S*)?/gu;

/**
 * 片名是商家自己写的字，而注册时没核对过邮箱是不是他的：拿别人的邮箱注册，就能让我们替他寄一行字。
 * 所以片名里的网址不进邮件——收件人不会从我们的信里看到别人塞的链接。其余的字照写。
 * 大小写混着写的（Evil.Com）、紧挨着中文的，分不清是网址还是漏了空格的下一句（「artisanal.Fait à la main」）：
 * 点后面补一个空格，字都还在，邮件软件也不会把它变成链接。
 */
function emailTitle(title: string): string {
  const plain = title
    .replace(/．/gu, ".")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(BARE_ADDRESS, " ")
    .replace(/[^\S\n]+/g, " ")
    .trim();
  /// 补空格放在取标题之后：标题在句末断开，先补会把后半句丢掉
  return libraryHeadline(plain).replace(/(?<=[\p{L}\p{N}])\.(?=\p{L}{2})/gu, ". ") || "Aivora";
}

/** 纯文本和带版式的两份，内容一样。 */
/// 邮件语言（en-CA）写成界面语言（en-US）：信纸上的语言标记和网站用同一套
const INTERFACE_LOCALE: Record<EmailLocale, Locale> = { "en-CA": "en-US", "fr-CA": "fr-CA", "zh-CN": "zh-CN" };

export function filmEmailMessage(args: {
  to: string;
  kind: FilmEmailKind;
  locale: EmailLocale;
  title: string;
  filmUrl: string;
  settingsUrl: string;
  contact: string;
}): EmailMessage {
  const copy = getFilmEmailCopy(args.locale);
  const text = args.kind === "READY" ? copy.ready : copy.failed;
  const title = emailTitle(args.title);
  const body = text.body.replace("{title}", () => title);
  const locale = INTERFACE_LOCALE[args.locale];
  /// 联系邮箱还挂在关联公司域名上时，跟一句说明这是谁的邮箱
  const contact = [copy.footer.contact.replace("{contact}", args.contact), contactAffiliateNote(args.contact, locale)].filter(Boolean).join(" ");
  const html = emailHtml({
    locale,
    heading: text.heading,
    paragraphs: [body],
    action: { label: text.action, url: args.filmUrl },
    footer: [copy.footer.reason, contact, { label: copy.footer.turnOff, url: args.settingsUrl }, EMAIL_SENDER_LINE[locale]],
  });
  return {
    to: [args.to],
    subject: text.subject.replace("{title}", () => title),
    text: [
      text.heading,
      "",
      body,
      "",
      text.action,
      args.filmUrl,
      "",
      "--",
      copy.footer.reason,
      contact,
      "",
      copy.footer.turnOff,
      args.settingsUrl,
      "",
      EMAIL_SENDER_LINE[locale],
    ].join("\n"),
    html,
    replyTo: args.contact,
    headers: { "List-Unsubscribe": `<${args.settingsUrl}>` },
  };
}

/* ── 定时任务 ───────────────────────────────────────────────────────── */

export interface FilmEmailTickResult {
  outcome: "ok" | "disabled" | "no_table";
  queued: number;
  sent: number;
  skipped: number;
  /** 没发出去、还会再试的 */
  retrying: number;
  /** 试满次数、不再试的 */
  failed: number;
}

type TickOptions = {
  now?: Date;
  env?: Env;
  fetchImpl?: typeof fetch;
  /** 过了这个时刻（毫秒）不再开始发新的一封 */
  deadlineMs?: number;
};

/** 第一次开跑的时刻，存成这张表里的一行。 */
async function firstRunAt(now: Date): Promise<Date> {
  const key = { videoBriefId: "-", kind: "START", round: 0 };
  const row = await db.videoNotification.findUnique({
    where: { videoBriefId_kind_round: key },
    select: { createdAt: true },
  });
  if (row) return row.createdAt;
  await db.videoNotification.createMany({
    data: [{ ...key, orderId: "-", userId: "-", state: "SKIPPED", createdAt: now }],
    skipDuplicates: true,
  });
  return now;
}

async function findFilms(where: Prisma.VideoBriefWhereInput): Promise<FilmEmailSubject[]> {
  return db.videoBrief.findMany({ where, select: FILM_SELECT, orderBy: { updatedAt: "desc" }, take: MAX_FILMS_PER_SCAN });
}

async function queueFilmEmails(now: Date, startedAt: Date): Promise<number> {
  const since = new Date(Math.max(now.getTime() - LOOKBACK_MS, startedAt.getTime()));
  const [finished, refunded] = await Promise.all([
    findFilms({ finalVideo: { status: FinalVideoStatus.READY, finishedAt: { gte: since } } }),
    findFilms({ quotaRefundedAt: { gte: since, lte: new Date(now.getTime() - FAILED_SETTLE_MS) } }),
  ]);
  const due = (kind: FilmEmailKind, films: FilmEmailSubject[]) =>
    films.filter((film) => filmEmailSkipReason(kind, film, now, startedAt) === null);
  const row = (kind: FilmEmailKind, film: FilmEmailSubject, round: number) => {
    const order = film.contentAngle.round.deliveryOrder;
    return { videoBriefId: film.id, orderId: order.id, userId: order.createdBy?.id ?? "-", kind, round, createdAt: now, nextAttemptAt: now };
  };

  const rows = due("READY", finished).map((film) => row("READY", film, 0));
  const lost = due("FAILED", refunded);
  const earlier = lost.length
    ? await db.videoNotification.findMany({
        where: { kind: "FAILED", videoBriefId: { in: lost.map((film) => film.id) } },
        select: { videoBriefId: true, createdAt: true },
      })
    : [];
  for (const film of lost) {
    const rounds = earlier.filter((entry) => entry.videoBriefId === film.id);
    /// 这一轮（这一次退款）之后已经建过一封
    if (rounds.some((entry) => film.quotaRefundedAt && entry.createdAt >= film.quotaRefundedAt)) continue;
    rows.push(row("FAILED", film, rounds.length));
  }
  if (rows.length === 0) return 0;
  return (await db.videoNotification.createMany({ data: rows, skipDuplicates: true })).count;
}

type QueuedEmail = { id: string; videoBriefId: string; userId: string; kind: string; round: number; attempts: number; createdAt: Date };

/** 发一封。回 "sent"、"retry"（邮件商没收），或者不发了的原因。 */
async function deliver(
  row: QueuedEmail,
  args: { now: Date; startedAt: Date; env: Env; fetchImpl?: typeof fetch },
): Promise<{ state: "SENT" } | { state: "SKIPPED"; reason: string } | { state: "RETRY"; reason: string }> {
  const kind: FilmEmailKind = row.kind === "READY" ? "READY" : "FAILED";
  const config = emailConfig(args.env);
  const [film, setting] = await Promise.all([
    db.videoBrief.findUnique({ where: { id: row.videoBriefId }, select: FILM_SELECT }),
    db.accountSetting.findUnique({ where: { userId: row.userId }, select: { locale: true, filmEmailsOff: true } }),
  ]);
  if (!film) return { state: "SKIPPED", reason: "gone" };
  if (setting?.filmEmailsOff) return { state: "SKIPPED", reason: "opted_out" };
  const reason = filmEmailSkipReason(kind, film, args.now, args.startedAt);
  if (reason) return { state: "SKIPPED", reason };
  /// 排队期间又重试、又失败了一轮：那一轮有自己的一封
  if (kind === "FAILED" && film.quotaRefundedAt && film.quotaRefundedAt > row.createdAt) {
    return { state: "SKIPPED", reason: "newer_round" };
  }

  const order = film.contentAngle.round.deliveryOrder;
  const locale = toEmailLocale(setting?.locale) ?? toEmailLocale(order.targetLanguage) ?? "en-CA";
  const settingsUrl = filmEmailSettingsUrl(row.userId, locale, args.env);
  if (!config || !settingsUrl || !order.createdBy) return { state: "RETRY", reason: "not_configured" };
  const sent = await sendEmail(
    {
      ...filmEmailMessage({
        to: order.createdBy.email,
        kind,
        locale,
        title: order.title,
        filmUrl: `${appBaseUrl(args.env)}/app/library/${order.id}`,
        settingsUrl,
        contact: contactEmail(args.env),
      }),
      idempotencyKey: `aivora-${film.id}-${kind}-${row.round}`,
    },
    config,
    args.fetchImpl,
  );
  return sent ? { state: "SENT" } : { state: "RETRY", reason: "provider_refused" };
}

/**
 * 最近这段时间里有几封成片邮件试到最后也没发出去。站外拨测盯的 /api/health?check=scheduler 据此回 503：
 * 邮件服务停了，「邮件发不出去」这件事本身没法靠邮件告诉团队。表没建算 0。
 * 之后又有信发出去了就不再数：服务已经好了，或者只是那一个地址收不了信。
 */
export async function countFilmEmailsGivenUp(since: Date): Promise<number> {
  try {
    const delivered = await db.videoNotification.findFirst({
      where: { state: "SENT", sentAt: { gte: since } },
      orderBy: { sentAt: "desc" },
      select: { sentAt: true },
    });
    return await db.videoNotification.count({ where: { state: "FAILED", claimedAt: { gte: delivered?.sentAt ?? since } } });
  } catch (error) {
    if (isMissingTableError(error)) return 0;
    throw error;
  }
}

/**
 * 有信试了约 16 小时也没发出去：告诉团队（一小时最多一条，不按片子各响一次）。这一条不走邮件（ops-alert-service），
 * 没配群机器人时只进错误日志，所以另有上面那个数给站外拨测看。发不出告警只记日志。
 */
async function alertGivenUp(reason: string): Promise<void> {
  try {
    const { sendOpsAlert } = await import("./ops-alert-service");
    await sendOpsAlert({
      kind: "film_email_given_up",
      dedupeKey: "film-email-given-up",
      title: "成片邮件试了约 16 小时还是发不出去，已经放弃",
      lines: [
        `最后一次的原因：${reason}`,
        "这些商家不会收到「做好了 / 没做成」的信，片子本身不受影响。先看邮件服务的状态和 RESEND_API_KEY、EMAIL_FROM",
        "这条告警不发邮件；没配 OPS_ALERT_WEBHOOK_URL 的话只有日志里这一行，站外拨测的 /api/health?check=scheduler 会回 503 满 24 小时",
        "日志搜 [film-email] gave up 能看到是哪几条片",
      ],
    });
  } catch (error) {
    console.warn("[film-email] could not alert the team (ignored):", (error as Error).message);
  }
}

/** 每分钟一轮：找出该发的排进队，再把到点的发出去。表没建 / 没开通时是空操作。 */
export async function runFilmEmailTick(options: TickOptions = {}): Promise<FilmEmailTickResult> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const result: FilmEmailTickResult = { outcome: "ok", queued: 0, sent: 0, skipped: 0, retrying: 0, failed: 0 };
  if (!filmEmailsEnabled(env)) return { ...result, outcome: "disabled" };
  try {
    const startedAt = await firstRunAt(now);
    result.queued = await queueFilmEmails(now, startedAt);
    /// 抢到了却没写回结果（实例中途没了）：过十分钟放回队里，去重键保证不会收到两封
    await db.videoNotification.updateMany({
      where: { state: "SENDING", claimedAt: { lt: new Date(now.getTime() - STUCK_SENDING_MS) } },
      data: { state: "PENDING", nextAttemptAt: now },
    });
    const due = await db.videoNotification.findMany({
      where: { state: "PENDING", nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: "asc" },
      take: MAX_EMAILS_PER_TICK,
      select: { id: true, videoBriefId: true, userId: true, kind: true, round: true, attempts: true, createdAt: true },
    });
    for (const row of due) {
      if (options.deadlineMs && Date.now() >= options.deadlineMs) break;
      const attempt = row.attempts + 1;
      const claimed = await db.videoNotification.updateMany({
        where: { id: row.id, state: "PENDING", attempts: row.attempts },
        data: { state: "SENDING", attempts: attempt, claimedAt: now },
      });
      if (claimed.count !== 1) continue;
      const outcome = await deliver(row, { now, startedAt, env, fetchImpl: options.fetchImpl }).catch((error: unknown) => ({
        state: "RETRY" as const,
        reason: error instanceof Error ? error.name : "error",
      }));
      const settle = (data: Prisma.VideoNotificationUpdateManyMutationInput) =>
        db.videoNotification.updateMany({ where: { id: row.id, state: "SENDING", attempts: attempt }, data });
      if (outcome.state === "SENT") {
        await settle({ state: "SENT", sentAt: now, lastError: null });
        result.sent += 1;
      } else if (outcome.state === "SKIPPED") {
        await settle({ state: "SKIPPED", lastError: outcome.reason });
        result.skipped += 1;
      } else if (attempt < MAX_ATTEMPTS) {
        const waitMin = RETRY_DELAYS_MIN[attempt - 1];
        await settle({ state: "PENDING", nextAttemptAt: new Date(now.getTime() + waitMin * 60_000), lastError: outcome.reason });
        result.retrying += 1;
      } else {
        await settle({ state: "FAILED", lastError: outcome.reason });
        result.failed += 1;
        console.warn("[film-email] gave up", { briefId: row.videoBriefId, kind: row.kind, reason: outcome.reason });
        await alertGivenUp(outcome.reason);
      }
    }
    return result;
  } catch (error) {
    if (isMissingTableError(error)) return { ...result, outcome: "no_table" };
    throw error;
  }
}
