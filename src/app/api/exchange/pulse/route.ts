import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-auth";
import { customerApiError } from "@/lib/contracts/customer-api";
import { loadPulse } from "@/lib/services/exchange-readings";

export const dynamic = "force-dynamic";

/**
 * GET /api/exchange/pulse —— 壳层脉搏（市场状态、导轨徽标、生产带、月度额度）。
 * 只读本人数据；壳层在页面可见时每 30 秒拉一次，提交 / 取消后主动拉。
 * 失败返回 500 而不是全零：全零会被壳层读成「空闲」。
 */
export async function GET() {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  try {
    /// 脉搏里只有数字，没有要按界面语言取的文字（生产带与批次名 2026-11-17 已删）
    const pulse = await loadPulse(guard.session.user.id);
    return NextResponse.json(pulse, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[GET /api/exchange/pulse]", error);
    return NextResponse.json(
      customerApiError({ code: "INTERNAL_ERROR", message: "暂时读不到实时读数", retryable: true, action: "retry" }),
      { status: 500 },
    );
  }
}
