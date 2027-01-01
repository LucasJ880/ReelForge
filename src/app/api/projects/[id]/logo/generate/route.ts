import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOperator } from "@/lib/api-auth";
import { customerApiError } from "@/lib/contracts/customer-api";
import {
  LOGO_STYLE_KEYS,
  generateLogoCandidates,
} from "@/lib/services/logo-service";

const bodySchema = z.object({
  businessName: z.string().min(1).max(120),
  industry: z.string().max(120).optional().nullable(),
  style: z.enum(LOGO_STYLE_KEYS).optional().nullable(),
  colors: z.string().max(120).optional().nullable(),
  slogan: z.string().max(200).optional().nullable(),
  iconIdea: z.string().max(200).optional().nullable(),
  language: z.string().max(10).optional().nullable(),
  count: z.number().int().min(1).max(4).optional(),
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
    const result = await generateLogoCandidates({
      deliveryOrderId: id,
      businessName: payload.businessName,
      industry: payload.industry ?? null,
      style: payload.style ?? null,
      colors: payload.colors ?? null,
      slogan: payload.slogan ?? null,
      iconIdea: payload.iconIdea ?? null,
      language: payload.language ?? null,
      count: payload.count,
    });
    return NextResponse.json(result);
  } catch (error) {
    /// 原始报错（出图服务的原话、数据库报错）只进日志
    console.error("[POST /api/projects/[id]/logo/generate]", error);
    return NextResponse.json(
      customerApiError({ code: "INTERNAL_ERROR", message: "标志没有生成出来，请再试一次", retryable: true, action: "retry" }),
      { status: 500 },
    );
  }
}
