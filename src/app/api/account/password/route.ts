import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authRequiredResponse, requireAuth } from "@/lib/api-auth";
import { SIGN_IN_WINDOW_MINUTES } from "@/lib/services/sign-in-throttle-service";
import { changeAccountPassword } from "@/lib/services/account-service";
import { clientIpFromHeaders } from "@/lib/services/tracked-link-service";
import { accountFailure, readLimitedJson } from "../_shared";

export const dynamic = "force-dynamic";

/// 长度由 service 按密码规则判（→ WEAK_PASSWORD）；体积上限挡住超大请求体
const bodySchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string() });

/**
 * POST /api/account/password { currentPassword, newPassword } —— 登录着换密码。
 *
 *   200 { ok: true }                            —— 换好了；别的设备一分钟内退出，这台设备由页面拿新密码重新登录
 *   400 { ok: false, code: "WRONG_PASSWORD" }   —— 现在的密码不对（和登录输错记在同一份限速里）
 *   400 { ok: false, code: "WEAK_PASSWORD" | "SAME_PASSWORD" | "INVALID_INPUT" }
 *   401                                         —— 没登录，或账号已经不在
 *   429 { ok: false, code: "SIGN_IN_THROTTLED" } —— 输错太多次
 */
export async function POST(req: NextRequest) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;

  const read = await readLimitedJson(req);
  const parsed = read.ok ? bodySchema.safeParse(read.body) : null;
  if (!parsed?.success) return accountFailure("INVALID_INPUT", "请求参数不合法", 400);

  const result = await changeAccountPassword({
    userId: guard.session.user.id,
    ...parsed.data,
    ip: clientIpFromHeaders(req.headers),
  });
  if (result.ok) return NextResponse.json({ ok: true });
  switch (result.reason) {
    case "weak_password":
      return accountFailure("WEAK_PASSWORD", "密码至少 8 位，最多 128 位", 400);
    case "same_password":
      return accountFailure("SAME_PASSWORD", "新密码和现在的一样", 400);
    case "wrong_password":
      return accountFailure("WRONG_PASSWORD", "现在的密码不对", 400);
    case "throttled":
      return accountFailure("SIGN_IN_THROTTLED", "输错太多次", 429, { "Retry-After": String(SIGN_IN_WINDOW_MINUTES * 60) });
    case "account_gone":
      /// 登录着的时候账号被停用了：和没登录一个答复，页面去登录页，不是叫人「检查填的内容」
      return authRequiredResponse();
  }
}
