import type { Locale } from "@/i18n/config";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { RequestRefused } from "@/lib/create/round-request";

/**
 * 创作页上的一次失败：说一句话，再给一个用得上的去处。
 * 「再试一次」不在这里——大按钮就在旁边，它永远做下一步。
 */
export interface CreateNotice {
  text: string;
  /** 去哪里能往下走：重新登录 / 额度用完怎么办 / 去成品库看这条片 / 写信给我们；没有就只说话 */
  help: "sign_in" | "plan" | "library" | "contact" | null;
}

interface FailurePayload {
  code?: string;
  reason?: string;
  /** 提交出片的失败带着服务端给的下一步（见 contracts/customer-api） */
  action?: string;
}

/// 先看错误码，再看服务端给的下一步
const HELP: Readonly<Record<string, CreateNotice["help"]>> = {
  AUTH_REQUIRED: "sign_in",
  QUOTA_EXCEEDED: "plan",
  STORYBOARD_LIMIT_REACHED: "plan",
  /// 试用账号合起来的当日上限：和这家店自己用了多少无关，只给「联系我们」
  TRIAL_DAILY_LIMIT: "contact",
  TRIAL_ACCOUNT_DAILY_LIMIT: "contact",
  /// 已经在做了、或者还在核对有没有开始做：别再交一次，去成品库看
  STORYBOARD_IN_DISPATCH: "library",
  STORYBOARD_ALREADY_USED: "library",
  FILM_NOT_ACCEPTED: "library",
  SUBMISSION_ACK_UNKNOWN: "library",
  refresh_status: "library",
  INTERNAL_ERROR: "contact",
  /// 提交被打断、额度已退回：再点一次就行，不用写信
  DISPATCH_INTERRUPTED: null,
  contact_support: "contact",
};

/** 接口明确说没成。 */
export function noticeFromPayload(payload: FailurePayload | null, locale: Locale, fallback: string): CreateNotice {
  const known = [payload?.reason, payload?.code, payload?.action].find((key) => key !== undefined && Object.hasOwn(HELP, key));
  return { text: customerErrorText(payload, locale, fallback), help: known ? HELP[known] : null };
}

/** catch 到的任何东西。 */
export function noticeFromError(error: unknown, locale: Locale, fallback: string): CreateNotice {
  return error instanceof RequestRefused
    ? noticeFromPayload(error.payload, locale, fallback)
    : { text: customerExceptionText(error, locale, fallback), help: null };
}
