"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Loader2, Pencil, Plus } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { WorkspacePage } from "@/components/exchange/page-header";
import { ProductForm, productErrorText, sendProduct } from "@/components/products/product-form";
import { PRODUCTS_COPY } from "@/components/products/products-copy";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { StoredPicture } from "@/components/ui/stored-picture";
import type { Locale } from "@/i18n/config";
import { plural } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { PRODUCT_PROFILES_MAX, type ArchivedProduct, type ShelfProduct } from "@/lib/contracts/product-profile";
import { matchesSearch } from "@/lib/library/search";
import { cn } from "@/lib/utils";

/** 拍过、还没存成商品的一单。 */
export type UnsavedProduct = { orderId: string; title: string; thumbnailUrl: string };

/** 商品多过这个数才摆出「找商品」那一格 */
const FILTER_FROM = 12;

const TILE = "size-24 shrink-0 bg-raised object-contain max-sm:rounded-(--radius-lg) sm:aspect-square sm:size-auto sm:w-full";
/// 照片摆多宽，对着下面那排的列数；手机上是左边一小张
const TILE_SIZES = "(min-width: 1024px) 19rem, (min-width: 640px) 45vw, 96px";
const CARD = "x-panel relative flex min-w-0 gap-4 overflow-hidden p-3 sm:flex-col sm:gap-0 sm:p-0";
const CARD_BODY = "flex min-w-0 flex-1 flex-col sm:p-5";

/**
 * 商品：这家店的货架。每件一张照片、名字、拍过几条（点过去是成品库里它的那几条）、「拍一条」。
 * 最后用过的在前；拍过还没存的也摆在同一排，多一颗「存下来」。归档的收在最下面，能放回来。
 */
export function ProductShelf({
  locale,
  shelf,
}: {
  locale: Locale;
  /** null = 商品档案还没开通 */
  shelf: { products: ShelfProduct[]; unsaved: UnsavedProduct[]; archived: ArchivedProduct[] } | null;
}) {
  const copy = PRODUCTS_COPY[locale];
  const { refreshPage } = usePageRefresh();
  const [form, setForm] = useState<{ product: ShelfProduct | null } | null>(null);
  const [archiving, setArchiving] = useState<ShelfProduct | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ failed: boolean; text: string } | null>(null);
  const [query, setQuery] = useState("");

  const products = shelf?.products ?? [];
  const wanted = query.trim();
  const shownProducts = products.filter((product) => matchesSearch(wanted, [product.name, product.sellingPoints]));
  const shownUnsaved = (shelf?.unsaved ?? []).filter((item) => matchesSearch(wanted, [item.title]));
  /// 货架上什么都没有：整页只有一句话和「新建商品」
  const bare = shelf !== null && products.length + shelf.unsaved.length === 0;

  function newProduct() {
    /// 存满了就直说，不打开一张存不了的表单
    if (products.length >= PRODUCT_PROFILES_MAX) setNotice({ failed: true, text: copy.errors.LIMIT_REACHED });
    else setForm({ product: null });
  }

  /** 一次写：做完把这一页重读一遍，结果说在同一处。 */
  async function act(id: string, done: string, run: () => ReturnType<typeof sendProduct>) {
    setBusy(id);
    setNotice(null);
    const result = await run();
    setBusy(null);
    setNotice(result.ok ? { failed: false, text: done } : { failed: true, text: productErrorText(copy, locale, result.code) });
    if (result.ok) refreshPage();
    return result.ok;
  }

  return (
    <WorkspacePage
      nav="products"
      locale={locale}
      subtitle={bare ? copy.empty : copy.subtitle}
      primaryAction={
        shelf ? (
          <Button type="button" onClick={newProduct} data-testid="product-new">
            <Plus aria-hidden />
            {copy.newProduct}
          </Button>
        ) : null
      }
    >
      <div className="flex min-w-0 flex-col gap-6" data-testid="product-shelf">
        {products.length > FILTER_FROM ? (
          <Input
            type="search"
            value={query}
            aria-label={copy.filter}
            placeholder={copy.filter}
            className="max-w-sm"
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}

        <p role="status" className={cn("text-pretty", notice ? (notice.failed ? "text-danger" : "text-foreground") : "sr-only")} data-testid="product-notice">
          {notice?.text}
        </p>

        {!shelf ? (
          <p className="max-w-[56ch] text-pretty text-muted-foreground" data-testid="product-unavailable">{copy.unavailable}</p>
        ) : shownProducts.length + shownUnsaved.length === 0 ? (
          wanted ? (
            <p className="text-muted-foreground">
              {interpolate(copy.filterNone, { q: wanted })}{" "}
              <button type="button" className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setQuery("")}>
                {copy.filterClear}
              </button>
            </p>
          ) : null
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {shownProducts.map((product, index) => {
              const videos = plural(locale, product.videoCount, copy.videos);
              return (
                <li key={product.id} className={CARD} data-testid="product-card">
                  {product.images[0] ? (
                    <StoredPicture src={product.images[0].url} alt="" width={320} height={320} sizes={TILE_SIZES} loading={index < 5 ? "eager" : "lazy"} className={TILE} />
                  ) : (
                    <span className={TILE} aria-hidden />
                  )}
                  <div className={CARD_BODY}>
                    <h2 className="line-clamp-2 text-subhead font-semibold max-sm:pr-11">{product.name}</h2>
                    <p className="mt-1 text-meta text-muted-foreground">
                      {product.images.length === 0 ? (
                        copy.noPhotos
                      ) : product.videoCount > 0 ? (
                        <Link
                          href={`/app/library?product=${encodeURIComponent(product.id)}`}
                          aria-label={interpolate(copy.videosOf, { videos, name: product.name })}
                          className="rounded-(--radius-sm) underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {videos}
                        </Link>
                      ) : (
                        copy.noVideos
                      )}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-3 sm:pt-5">
                      {product.images.length > 0 ? (
                        <Link
                          href={`/app/create?product=${encodeURIComponent(product.id)}`}
                          prefetch={false}
                          aria-label={`${copy.makeVideo} · ${product.name}`}
                          className={buttonVariants({ variant: "outline" })}
                          data-testid="product-make-video"
                        >
                          {copy.makeVideo}
                        </Link>
                      ) : (
                        <Button type="button" variant="outline" aria-label={`${copy.addPhotos} · ${product.name}`} onClick={() => setForm({ product })}>
                          {copy.addPhotos}
                        </Button>
                      )}
                    </div>
                  </div>
                  {/* 编辑在右上角，每件只留一颗大按钮：法语的两颗并排放不下，第二颗会掉到下一行 */}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="absolute right-2 top-2 sm:right-3 sm:top-3"
                    aria-label={`${copy.edit} · ${product.name}`}
                    onClick={() => setForm({ product })}
                  >
                    <Pencil aria-hidden />
                  </Button>
                </li>
              );
            })}
            {shownUnsaved.map((item) => (
              <li key={item.orderId} className={CARD} data-testid="product-unsaved-card">
                <StoredPicture src={item.thumbnailUrl} alt="" width={320} height={320} sizes={TILE_SIZES} className={TILE} />
                <div className={CARD_BODY}>
                  <h2 className="line-clamp-2 text-subhead font-semibold">{item.title}</h2>
                  <p className="mt-1 text-meta text-muted-foreground">{copy.notSaved}</p>
                  <div className="mt-auto flex flex-wrap gap-2 pt-3 sm:pt-5">
                    <Link
                      href={`/app/create?retry=${encodeURIComponent(item.orderId)}`}
                      prefetch={false}
                      aria-label={`${copy.makeVideo} · ${item.title}`}
                      className={buttonVariants({ variant: "outline" })}
                    >
                      {copy.makeVideo}
                    </Link>
                    <Button
                      type="button"
                      variant="ghost"
                      busy={busy === item.orderId}
                      aria-label={`${copy.keep} · ${item.title}`}
                      onClick={() => void act(item.orderId, copy.kept, () => sendProduct("/api/products", "POST", { fromOrderId: item.orderId }))}
                    >
                      {busy === item.orderId ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                      {busy === item.orderId ? copy.keeping : copy.keep}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {shelf && shelf.archived.length > 0 ? (
          <details className="group mt-4 border-t border-border pt-4" data-testid="product-archived">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              <ChevronDown className="size-4 transition-transform duration-fast group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              {copy.archivedTitle}
              <span className="tabular-nums">{shelf.archived.length}</span>
            </summary>
            <ul className="mt-2 divide-y divide-border">
              {shelf.archived.map((item) => (
                <li key={item.id} className="flex min-w-0 items-center gap-3 py-2">
                  {item.imageUrl ? (
                    <StoredPicture src={item.imageUrl} alt="" width={44} height={44} className="size-11 shrink-0 rounded-(--radius-md) bg-raised object-contain" />
                  ) : (
                    <span className="size-11 shrink-0 rounded-(--radius-md) bg-raised" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    busy={busy === item.id}
                    aria-label={`${copy.putBack} · ${item.name}`}
                    onClick={() => void act(item.id, copy.putBackDone, () => sendProduct(`/api/products/${encodeURIComponent(item.id)}`, "PATCH", { archived: false }))}
                  >
                    {copy.putBack}
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {form ? (
        <ProductForm
          key={form.product?.id ?? "new"}
          copy={copy}
          locale={locale}
          product={form.product}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            setNotice({ failed: false, text: copy.saved });
            refreshPage();
          }}
          onArchive={
            form.product
              ? () => {
                  /// 先关表单再问：两个窗口不叠着开
                  setArchiving(form.product);
                  setForm(null);
                }
              : null
          }
        />
      ) : null}

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(next) => (next ? undefined : setArchiving(null))}
        testId="product-archive-confirm"
        busy={busy === archiving?.id}
        title={interpolate(copy.archiveTitle, { name: archiving?.name ?? "" })}
        description={copy.archiveBody}
        confirmLabel={copy.archive}
        cancelLabel={copy.cancel}
        onConfirm={() => {
          if (!archiving) return;
          void act(archiving.id, copy.archived, () => sendProduct(`/api/products/${encodeURIComponent(archiving.id)}`, "PATCH", { archived: true })).then(() =>
            setArchiving(null),
          );
        }}
      />
    </WorkspacePage>
  );
}
