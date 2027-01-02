import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { workspaceNavTitle } from "@/components/exchange/page-header";
import { ProductShelf } from "@/components/products/product-shelf";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { stripHookAngle } from "@/lib/create/hook-angles";
import { stripProductSize } from "@/lib/create/product-size";
import { libraryDisplayTitle } from "@/lib/library/display-title";
import { loadProductShelf } from "@/lib/services/product-profile-service";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `${workspaceNavTitle("products", await getServerLocale())} · Aivora` };
}

/**
 * 商品：这家店的货架。档案表还没建时如实说明，不装成「你还没有商品」；
 * 读取失败不吞（那会让「坏了」看起来像「你什么都没有」），交给上层的错误页。
 */
export default async function ProductsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/products");
  const locale = await getServerLocale();
  const shelf = await loadProductShelf(session.user.id, locale);
  return (
    <ProductShelf
      locale={locale}
      shelf={
        shelf.available
          ? {
              products: shelf.products,
              archived: shelf.archived,
              unsaved: shelf.unsaved.map((source) => ({
                orderId: source.orderId,
                /// 去掉我们补的「开头方向」和「尺寸」那两行，再和成品库用同一种标题
                title: libraryDisplayTitle(stripProductSize(stripHookAngle(source.prompt))),
                thumbnailUrl: source.thumbnailUrl,
              })),
            }
          : null
      }
    />
  );
}
