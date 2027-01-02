import { NextResponse } from "next/server";
import { requireOperator } from "@/lib/api-auth";
import { loadPublicVideoRouteOptions } from "@/lib/services/video-route-options-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 出片线路的套餐、单价、余额够不够：只给内部员工看（和旁边的 ops-credits 一样）。里面有供应商的名字和我们的成本，
 * 商家看不到；原始余额谁也不给。
 */
export async function GET() {
  const guard = await requireOperator();
  if (!guard.ok) return guard.response;

  const payload = await loadPublicVideoRouteOptions({ internalStaff: true, timeoutMs: 3_000 });
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}
