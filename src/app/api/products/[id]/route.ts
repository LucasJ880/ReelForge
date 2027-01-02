import { NextResponse } from "next/server";
import { isPathId } from "@/lib/api/path-id";
import { requireAuth } from "@/lib/api-auth";
import { productProfilePatchSchema } from "@/lib/contracts/product-profile";
import {
  ProductProfileImagesError,
  ProductProfileLimitError,
  ProductProfileNotFoundError,
  ProductProfileUnavailableError,
  updateProductProfile,
} from "@/lib/services/product-profile-service";

export const dynamic = "force-dynamic";

/** 改一件商品、归档它（`archived: true`；记录保留，只是不再出现在货架上），或者放回来（`archived: false`）。只能动本人的。 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const parsed = productProfilePatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: "INVALID_INPUT", error: "商品信息不完整：需要名字和至少一张商品图。" }, { status: 400 });
  }
  try {
    if (!isPathId(id)) throw new ProductProfileNotFoundError();
    const product = await updateProductProfile(auth.session.user.id, id, parsed.data);
    return NextResponse.json({ ok: true, product });
  } catch (error) {
    if (error instanceof ProductProfileNotFoundError) {
      return NextResponse.json({ ok: false, code: "NOT_FOUND", error: "找不到这件商品。" }, { status: 404 });
    }
    if (error instanceof ProductProfileUnavailableError) {
      return NextResponse.json({ ok: false, code: "UNAVAILABLE", error: "商品档案暂时用不了，稍后再试。" }, { status: 503 });
    }
    if (error instanceof ProductProfileImagesError) {
      return NextResponse.json({ ok: false, code: "INVALID_IMAGES", error: "有商品图用不了，请重新上传后再保存。" }, { status: 400 });
    }
    if (error instanceof ProductProfileLimitError) {
      return NextResponse.json({ ok: false, code: "LIMIT_REACHED", error: "商品已经存满了，先归档几件不常拍的。" }, { status: 409 });
    }
    console.error("[products:patch]", error);
    return NextResponse.json({ ok: false, code: "INTERNAL_ERROR", error: "没改成功，稍后再试。" }, { status: 500 });
  }
}
