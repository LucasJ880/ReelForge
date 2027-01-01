import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOperator } from "@/lib/api-auth";
import { customerApiError } from "@/lib/contracts/customer-api";
import { selectLogo } from "@/lib/services/logo-service";

const bodySchema = z.object({
  generationId: z.string().min(1),
  url: z.string().url(),
});

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requireOperator();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      customerApiError({ code: "VALIDATION_FAILED", message: "请求参数无效", retryable: false, action: "fix_request" }),
      { status: 400 },
    );
  }
  const payload = parsed.data;

  try {
    const result = await selectLogo({
      deliveryOrderId: id,
      generationId: payload.generationId,
      url: payload.url,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[POST /api/projects/[id]/logo/select]", error);
    return NextResponse.json(
      customerApiError({ code: "INTERNAL_ERROR", message: "没能用上这个标志，请再试一次", retryable: true, action: "retry" }),
      { status: 500 },
    );
  }
}
