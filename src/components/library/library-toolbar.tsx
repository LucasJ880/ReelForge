"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, ThumbsUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SelectPill } from "@/components/ui/select-pill";
import type { LibraryCopy } from "@/i18n/library-copy";
import { libraryHref, type LibraryFilters } from "@/lib/library/library-view";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { cn } from "@/lib/utils";

/// 别的页面按「/」是到这里来：带着这个锚点打开，光标就落在搜索框里
export const LIBRARY_SEARCH_ID = "library-search";

const PILL =
  "inline-flex h-(--control-height) shrink-0 items-center gap-1.5 rounded-(--radius-pill) border px-3.5 text-body transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none";

function pill(active: boolean) {
  return cn(PILL, active ? "border-foreground bg-foreground text-background" : "border-border-strong bg-surface text-foreground hover:bg-raised");
}

function typingSomewhere(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/**
 * 成品库的搜索和筛选。搜了什么、筛了什么都在网址里：搜索框里写着正在搜的词，后退、刷新、另开一页都还在。
 * 只摆用得上的：商品不到两件、语言只有一种、还没有满意的片，那一样就不出现。
 */
export function LibraryToolbar({
  filters,
  products,
  languages,
  hasLiked,
  copy,
}: {
  filters: LibraryFilters;
  products: ReadonlyArray<{ key: string; name: string; count: number }>;
  languages: readonly SpokenLanguage[];
  hasLiked: boolean;
  copy: LibraryCopy;
}) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const go = (change: Partial<LibraryFilters>) => router.push(libraryHref(filters, change), { scroll: false });

  useEffect(() => {
    if (window.location.hash === `#${LIBRARY_SEARCH_ID}`) field.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || typingSomewhere(event.target)) return;
      event.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:justify-end" data-testid="library-toolbar">
      <form role="search" action="/app/library" className="relative w-full min-w-0 sm:w-64">
        {filters.product ? <input type="hidden" name="product" value={filters.product} /> : null}
        {filters.language ? <input type="hidden" name="lang" value={filters.language} /> : null}
        {filters.liked ? <input type="hidden" name="liked" value="1" /> : null}
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-tertiary" aria-hidden />
        <Input
          /// 搜的词变了（点了「看全部」）就换一个框，里面写的跟着网址走
          key={filters.q}
          ref={field}
          id={LIBRARY_SEARCH_ID}
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder={copy.search}
          aria-label={copy.search}
          aria-keyshortcuts="/"
          enterKeyHint="search"
          autoComplete="off"
          className="rounded-(--radius-pill) pl-10"
        />
      </form>
      {/* 手机上商品和语言并排成两个下拉，一共两行；电脑上语言是一排药丸 */}
      {products.length > 1 ? (
        <SelectPill
          aria-label={copy.product}
          shown={products.find(({ key }) => key === filters.product)?.name ?? copy.product}
          value={filters.product ?? ""}
          onChange={(event) => go({ product: event.target.value || null })}
          className="min-w-0 max-w-64 max-sm:flex-1"
        >
          <option value="">{copy.allProducts}</option>
          {products.map(({ key, name, count }) => (
            <option key={key} value={key}>{`${name} (${count})`}</option>
          ))}
        </SelectPill>
      ) : null}
      {languages.length > 1 ? (
        <>
          <SelectPill
            aria-label={copy.language}
            shown={filters.language ? copy.languages[filters.language].name : copy.language}
            value={filters.language ?? ""}
            onChange={(event) => go({ language: (event.target.value || null) as SpokenLanguage | null })}
            className="min-w-0 max-sm:flex-1 sm:hidden"
          >
            <option value="">{copy.allLanguages}</option>
            {languages.map((language) => (
              <option key={language} value={language}>{copy.languages[language].name}</option>
            ))}
          </SelectPill>
          <div role="group" aria-label={copy.language} className="flex flex-wrap gap-1.5 max-sm:hidden">
            {languages.map((language) => {
              const active = filters.language === language;
              return (
                <Link key={language} href={libraryHref(filters, { language: active ? null : language })} scroll={false} aria-pressed={active} role="button" className={pill(active)}>
                  {copy.languages[language].name}
                </Link>
              );
            })}
          </div>
        </>
      ) : null}
      {hasLiked || filters.liked ? (
        <Link href={libraryHref(filters, { liked: !filters.liked })} scroll={false} role="button" aria-pressed={filters.liked} className={pill(filters.liked)}>
          <ThumbsUp className="size-4" aria-hidden />
          {copy.liked}
        </Link>
      ) : null}
    </div>
  );
}
