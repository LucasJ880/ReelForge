/**
 * 把接口的失败变成客户看得懂的一句话：全站唯一出口。
 *
 * 不直接显示服务端回的 `error` 文字——那是中文的，也可能带内部说法；网络断了的 `Failed to fetch` 同理。
 * 客户端安全。
 */
import { CUSTOMER_ERROR_COPY, type CustomerErrorTextCode } from "@/i18n/error-copy";
import type { Locale } from "@/i18n/config";

function known(code: unknown): CustomerErrorTextCode | null {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(CUSTOMER_ERROR_COPY["zh-CN"], code)
    ? (code as CustomerErrorTextCode)
    : null;
}

/** 失败的接口返回：先认细分原因 `reason`，再认 `code`，都不认得用 fallback（调用处自己的那句）。 */
export function customerErrorText(payload: unknown, locale: Locale, fallback: string): string {
  const body = payload !== null && typeof payload === "object" ? (payload as { code?: unknown; reason?: unknown }) : {};
  const code = known(body.reason) ?? known(body.code);
  return code ? CUSTOMER_ERROR_COPY[locale][code] : fallback;
}

/** 带着错误码往上抛，界面 catch 到之后仍能按语言说话。 */
export class CustomerFacingError extends Error {
  constructor(
    readonly code: CustomerErrorTextCode,
    readonly status: number | null = null,
  ) {
    super(code);
    this.name = "CustomerFacingError";
  }
}

/** catch 到的任何东西 → 一句话。浏览器自己的网络错误（TypeError）和到点没答复（TimeoutError）说成「网络断了」。 */
export function customerExceptionText(error: unknown, locale: Locale, fallback: string): string {
  if (error instanceof CustomerFacingError) return CUSTOMER_ERROR_COPY[locale][error.code];
  if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) {
    return CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR;
  }
  return fallback;
}
