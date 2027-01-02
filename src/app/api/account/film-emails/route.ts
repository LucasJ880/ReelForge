import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-auth";
import { setFilmEmailsOff } from "@/lib/services/video-notification-service";
import { accountFailure, readLimitedJson } from "../_shared";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ on: z.boolean() });

/**
 * PUT /api/account/film-emails { on } —— 片子做好了 / 没做成，要不要发邮件给我。
 * 和邮件里的退订链接写的是同一格（AccountSetting.filmEmailsOff）。写一个布尔值，重复写结果一样，不另设限速。
 */
export async function PUT(req: NextRequest) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;

  const read = await readLimitedJson(req);
  const parsed = read.ok ? bodySchema.safeParse(read.body) : null;
  if (!parsed?.success) return accountFailure("INVALID_INPUT", "请求参数不合法", 400);

  await setFilmEmailsOff(guard.session.user.id, !parsed.data.on);
  return NextResponse.json({ ok: true, on: parsed.data.on });
}
