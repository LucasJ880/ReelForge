import { FALLBACK_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { db } from "@/lib/db";
import { isMissingTableError } from "@/lib/prisma-errors";

/**
 * 账号用哪种语言（表 AccountSetting.locale）。界面语言存在浏览器的 cookie 里，发邮件时读不到，所以账号上另记一份。
 *
 * 换设备：登录时把它带进会话，那台设备自己还没有语言 cookie 时 middleware 照它来（见 src/middleware.ts）。
 * 人自己定的（注册时、登录后切换语言、提交一条视频）直接写；只是「看到他在用哪种语言」（登录后打开页面）
 * 只填空着的，绝不改掉他选过的。表还没建是空操作；这里的函数都不抛错：记不下语言不能挡住注册和看页面。
 */

function warnUnlessMissing(action: string, error: unknown) {
  if (!isMissingTableError(error)) console.warn(`[account-locale] ${action} failed:`, (error as Error).name);
}

/** 人自己定下的语言，覆盖以前的。认不出的语言不写。 */
export async function rememberAccountLocale(userId: string, locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  try {
    await db.accountSetting.upsert({ where: { userId }, create: { userId, locale }, update: { locale } });
  } catch (error) {
    warnUnlessMissing("save", error);
  }
}

/** 账号还没有语言时，记下他现在看到的这一种；已经有了就不动。 */
export async function keepFirstAccountLocale(userId: string, locale: Locale): Promise<void> {
  try {
    const setting = await db.accountSetting.findUnique({ where: { userId }, select: { locale: true } });
    if (setting?.locale) return;
    /// 两步都带条件：读完之后他正好自己切了语言，也不会被这里盖掉
    if (setting) await db.accountSetting.updateMany({ where: { userId, locale: null }, data: { locale } });
    else await db.accountSetting.createMany({ data: [{ userId, locale }], skipDuplicates: true });
  } catch (error) {
    warnUnlessMissing("first view", error);
  }
}

/** 账号上记着的语言；没记过、读不了 → null。登录时带进会话：换一台还没选过语言的设备，页面跟着账号走。 */
export async function storedAccountLocale(userId: string): Promise<Locale | null> {
  try {
    const setting = await db.accountSetting.findUnique({ where: { userId }, select: { locale: true } });
    return isLocale(setting?.locale) ? setting.locale : null;
  } catch (error) {
    warnUnlessMissing("read", error);
    return null;
  }
}

/** 给这个账号写邮件用的语言；没记过就用英文。 */
export async function accountLocale(userId: string): Promise<Locale> {
  return (await storedAccountLocale(userId)) ?? FALLBACK_LOCALE;
}
