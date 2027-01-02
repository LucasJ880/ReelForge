import Link from "next/link";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";

const TITLE: Record<Locale, string> = {
  "en-US": "Start from a product",
  "fr-CA": "Partir d’un produit",
  "zh-CN": "从一件商品开始",
};

/** 拍过、存过的商品：点一下，照片和介绍都带进来。 */
export interface ProductShortcut {
  id: string;
  href: string;
  title: string;
  thumbnailUrl: string;
}

/** 回头客的第一行，一行高：名字在图旁边。只在表单还空着的时候摆。 */
export function ProductRow({ products, locale }: { products: readonly ProductShortcut[]; locale: Locale }) {
  return (
    <nav aria-labelledby="create-products-title" data-testid="create-product-row" className="flex min-h-14 items-center gap-3">
      <h2 id="create-products-title" className="shrink-0 text-meta font-medium text-muted-foreground">{TITLE[locale]}</h2>
      <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
        {products.map((product) => (
          <li key={product.id} className="shrink-0">
            <Link
              href={product.href}
              /// 同一页换个参数：不用在后台先取一遍
              prefetch={false}
              className="flex items-center gap-2 rounded-(--radius-lg) pr-2 hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <StoredPicture
                src={product.thumbnailUrl}
                alt=""
                width={44}
                height={44}
                loading="eager"
                className="size-11 rounded-(--radius-md) border border-border bg-sunken object-cover"
              />
              <span className="max-w-36 truncate text-meta text-foreground">{product.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
