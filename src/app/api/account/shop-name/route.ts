import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-auth";
import { renameShop } from "@/lib/services/account-service";
import { accountFailure, readLimitedJson } from "../_shared";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ name: z.string() });

/**
 * PUT /api/account/shop-name { name } —— 改店名。
 *
 *   200 { ok: true, name }                    —— name 是存下来的样子（首尾空白去掉了）
 *   400 { ok: false, code: "INVALID_NAME" }   —— 空的，或超过 80 个字
 *   429 { ok: false, code: "RATE_LIMITED" }
 */
export async function PUT(req: NextRequest) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;

  const read = await readLimitedJson(req);
  const parsed = read.ok ? bodySchema.safeParse(read.body) : null;
  if (!parsed?.success) return accountFailure("INVALID_NAME", "请求参数不合法", 400);

  const result = await renameShop(guard.session.user.id, parsed.data.name);
  if (result.ok) return NextResponse.json({ ok: true, name: result.name });
  return result.reason === "rate_limited"
    ? accountFailure("RATE_LIMITED", "改得太频繁", 429, { "Retry-After": "3600" })
    : accountFailure("INVALID_NAME", "店名不能为空，最多 80 个字", 400);
}
