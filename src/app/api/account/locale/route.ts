import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCALES } from "@/i18n/config";
import { requireAuth } from "@/lib/api-auth";
import { customerApiError } from "@/lib/contracts/customer-api";
import { rememberAccountLocale } from "@/lib/services/account-locale-service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ locale: z.enum(LOCALES) });

/**
 * PUT /api/account/locale { locale } —— 登录的人切换了界面语言：账号上也记一份，发给他的邮件用这种语言。
 * 界面本身看的是 cookie，所以没记上也不影响他看到的页面。
 */
export async function PUT(req: Request) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      customerApiError({ code: "VALIDATION_FAILED", message: "不认识这种语言", retryable: false, action: "fix_request" }),
      { status: 400 },
    );
  }
  await rememberAccountLocale(guard.session.user.id, parsed.data.locale);
  return NextResponse.json({ ok: true });
}
