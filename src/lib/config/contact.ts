/**
 * 对外联系邮箱的唯一来源：隐私与条款页、出错页、「联系支持」、试点申请提醒邮件的收件人都从这里取。
 *
 * 正式做法：在部署环境里配 AIVORA_CONTACT_EMAIL（Aivora 自己域名上、确实有人收信的地址；旧名字 NEXT_PUBLIC_PRIVACY_EMAIL 仍然认）。
 * 没配时用下面这个：创始人 2026-10-25 指定的邮箱。它是另一家公司的域名，但真的有人看，先保证客户的来信不丢——
 * 更早写过的 privacy@aivora.ai 没有对应的邮箱，客户写信会退回。域名上的邮箱建好、确认收得到信之后，
 * 除了配环境变量，也把这里换掉：根布局出错时的那一页（global-error）在浏览器里画，读不到环境变量，只会显示这一个。
 */
export const DEFAULT_CONTACT_EMAIL = "lucas@sunnyshutter.ca";

export function contactEmail(env: NodeJS.ProcessEnv = process.env): string {
  return env.AIVORA_CONTACT_EMAIL?.trim() || env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL;
}

/** 试点申请等内部提醒的收件人：默认就是对外联系人（创始人）。 */
export function founderNotifyEmail(env: NodeJS.ProcessEnv = process.env): string {
  return env.AIVORA_FOUNDER_EMAIL?.trim() || contactEmail(env);
}

const AFFILIATE_NOTE = {
  "en-US": "SunnyShutter is our affiliate; your message reaches the Aivora team.",
  "fr-CA": "Pour l'instant, cette adresse appartient au domaine de SunnyShutter, une entreprise affiliée à Aivora.",
  "zh-CN": "SunnyShutter 是我们的关联公司，现在先用它的邮箱收信。",
} as const;

/**
 * 联系邮箱还挂在关联公司的域名上时，旁边要写的那一句：不然商家会以为自己的来信交给了一家卖窗帘的。
 * 换成 Aivora 自己域名的邮箱之后回 null，页面上那一句跟着消失。
 */
export function contactAffiliateNote(email: string, locale: keyof typeof AFFILIATE_NOTE): string | null {
  return email.toLowerCase().endsWith("@sunnyshutter.ca") ? AFFILIATE_NOTE[locale] : null;
}
