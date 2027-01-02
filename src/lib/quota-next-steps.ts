/**
 * 额度用完之后的真实下一步（2026-10-25 审计 A7）。
 *
 * 之前额度用完写「可在『用量与账单』查看额度，或下月再试」：那个页面早就没了（重定向到创作页），
 * 结账接口也没有界面——试用账号只剩「下月再试」，是死路。现在只给两条真能走的路：
 *  1. 申请试点：公开首页的试点申请表，叫法和那张表一样。带 pilot 参数，登录着的人才看得到首页（平时会被送回工作台）；
 *  2. 联系我们：对外联系邮箱——只在服务端用 contactEmail()（src/lib/config/contact.ts）取值，
 *     再以 props 传给客户端组件；客户端拿不到邮箱时不出这个入口，不猜地址。
 *
 * 纯常量与纯函数：不读 process.env、不 import 任何服务端模块，客户端组件可以直接用。
 */
import type { Locale } from "@/i18n/config";

export const PILOT_APPLY_HREF = "/?pilot=1#pilot-apply";

type QuotaNextStepsCopy = {
  /** 两个入口前的引导语。额度用完这个事实，由用到它的页面写在上面一行。 */
  lead: string;
  pilot: string;
  contact: string;
  /** 「联系我们」那封信的主题：带上额度用完，收信的人一眼认出。 */
  mailSubject: string;
};

export const QUOTA_NEXT_STEPS: Record<Locale, QuotaNextStepsCopy> = {
  "en-US": {
    lead: "If you need more before then:",
    pilot: "Work with our team for 30 days",
    contact: "Contact us",
    mailSubject: "Aivora · I've used all my videos for this month",
  },
  "fr-CA": {
    lead: "Pour en créer plus d'ici là\u00a0:",
    pilot: "Demander un projet pilote de 30\u00a0jours",
    contact: "Nous écrire",
    mailSubject: "Aivora · J'ai utilisé toutes mes vidéos du mois",
  },
  "zh-CN": {
    lead: "想现在就接着做：",
    pilot: "一起试 30 天",
    contact: "写信给我们",
    mailSubject: "Aivora · 本月条数用完了",
  },
};

export function quotaContactHref(email: string, locale: Locale): string {
  return `mailto:${email.trim()}?subject=${encodeURIComponent(QUOTA_NEXT_STEPS[locale].mailSubject)}`;
}
