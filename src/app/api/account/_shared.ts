import { NextResponse } from "next/server";
import type { AccountErrorCode } from "@/i18n/account-copy";

export { readLimitedJson } from "@/app/api/public/_shared";

/** 账号页几个接口共用的失败体：code 稳定，页面按自己的语言说话；error 是给日志看的中文。 */
export function accountFailure(code: AccountErrorCode, error: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ ok: false, code, error }, { status, headers });
}
