import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Tag } from "@/components/exchange/tag";
import { buttonVariants } from "@/components/ui/button";
import { getServerLocale } from "@/i18n/server";
import { GUIDE_PAGE_COPY, guideArticles, type GuideArticle, type GuidePageCopy } from "@/lib/guide/guide-articles";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const copy = GUIDE_PAGE_COPY[await getServerLocale()];
  return { title: `${copy.title} · Aivora`, description: copy.subtitle };
}

/**
 * 使用指南首页（2026-10-28，CEO 要的 user guide；学 LibTV「学院」）：
 * 一张上手主卡 + 全部教程卡片墙，每张卡写阅读时长与涉及功能。
 */
export default async function GuidePage() {
  const locale = await getServerLocale();
  const copy = GUIDE_PAGE_COPY[locale];
  const [featured, ...rest] = guideArticles(locale);

  return (
    <div className="x-stack" data-testid="guide-page">
      <header className="space-y-2">
        <h1 className="x-display">{copy.title}</h1>
        <p className="max-w-[64ch] text-pretty text-muted-foreground">{copy.subtitle}</p>
      </header>

      {featured ? (
        <Link
          href={`/app/guide/${featured.slug}`}
          prefetch={false}
          className="x-panel grid overflow-hidden transition-colors duration-fast hover:border-border-strong md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
        >
          <span className="relative block aspect-video overflow-hidden bg-sunken">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={featured.cover} alt="" className="absolute inset-0 size-full object-cover" />
          </span>
          <div className="flex min-w-0 flex-col gap-4 p-6 md:p-8">
            <h2 className="text-title font-semibold leading-snug">{featured.title}</h2>
            <p className="text-body leading-relaxed text-muted-foreground">{featured.summary}</p>
            <ArticleMeta article={featured} copy={copy} />
            <span className={cn(buttonVariants(), "mt-auto self-start")}>
              {copy.read}
              <ArrowRight aria-hidden />
            </span>
          </div>
        </Link>
      ) : null}

      <section aria-labelledby="guide-all" className="space-y-4">
        <h2 id="guide-all" className="text-subhead font-semibold">
          {copy.all}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rest.map((article) => (
            <li key={article.slug} className="min-w-0">
              <Link href={`/app/guide/${article.slug}`} prefetch={false} className="x-panel flex h-full flex-col overflow-hidden transition-colors duration-fast hover:border-border-strong">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={article.cover} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
                <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
                  <h3 className="text-subhead font-semibold leading-snug">{article.title}</h3>
                  <p className="text-meta leading-relaxed text-muted-foreground">{article.summary}</p>
                  <ArticleMeta article={article} copy={copy} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ArticleMeta({ article, copy }: { article: GuideArticle; copy: GuidePageCopy }) {
  return (
    <div className="mt-auto space-y-2">
      <p className="text-meta tabular-nums text-tertiary">{copy.minutes.replace("{n}", String(article.minutes))}</p>
      <p className="flex flex-wrap items-center gap-1.5 text-meta text-tertiary">
        <span>{copy.features}</span>
        {article.features.map((feature) => (
          <Tag key={feature}>{feature}</Tag>
        ))}
      </p>
    </div>
  );
}
