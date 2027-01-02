import Link from "next/link";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";

const TITLE: Record<Locale, string> = {
  "en-US": "Start from a product",
  "fr-CA": "Partir d'un produit",
  "zh-CN": "从一件商品开始",
};

/** 拍过、存过的商品：点一下，照片和介绍都带进来。 */
export interface ProductShortcut {
  id: string;
  href: string;
  title: string;
  thumbnailUrl: string;
}

/** 回头客的第一行：只在表单还空着的时候摆。 */
export function ProductRow({ products, locale }: { products: readonly ProductShortcut[]; locale: Locale }) {
  return (
    <nav aria-labelledby="create-products-title" data-testid="create-product-row" className="space-y-2">
      <h2 id="create-products-title" className="text-meta font-medium text-muted-foreground">{TITLE[locale]}</h2>
      <ul className="-mx-1 flex gap-1 overflow-x-auto pb-1">
        {products.map((product) => (
          <li key={product.id} className="w-24 shrink-0">
            <Link
              href={product.href}
              className="group block rounded-(--radius-lg) p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <StoredPicture
                src={product.thumbnailUrl}
                alt=""
                width={96}
                height={96}
                loading="eager"
                className="aspect-square w-full rounded-(--radius-md) border border-border bg-sunken object-cover transition-opacity duration-fast group-hover:opacity-90 motion-reduce:transition-none"
              />
              <span className="mt-1.5 line-clamp-2 text-pretty text-meta text-foreground">{product.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
