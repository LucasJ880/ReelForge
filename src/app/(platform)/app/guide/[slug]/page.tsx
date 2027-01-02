import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { GUIDE_PAGE_COPY, guideArticle } from "@/lib/guide/guide-articles";
import { guideFacts } from "@/lib/guide/guide-facts";
import { GuideContact } from "../guide-contact";

type Params = { params: Promise<{ slug: string }> };

async function load({ params }: Params) {
  const session = await getServerSession(authOptions);
  const [{ slug }, locale] = await Promise.all([params, getServerLocale()]);
  if (!session?.user?.id) redirect(`/login?from=/app/guide/${encodeURIComponent(slug)}`);
  return { locale, article: guideArticle(slug, locale, await guideFacts(session.user.id)) };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { article } = await load(props);
  return article ? { title: `${article.question} · Aivora`, description: article.answer } : {};
}

/** 指南的一题：问题是标题，答案是最前面那一段，往下每段一件事，最后是能直接去做的那一步。 */
export default async function GuideArticlePage(props: Params) {
  const { locale, article } = await load(props);
  if (!article) notFound();
  const copy = GUIDE_PAGE_COPY[locale];

  return (
    <article className="x-stack max-w-2xl" data-testid="guide-article">
      <div className="space-y-4">
        <Link href="/app/guide" prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 text-meta text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          {copy.back}
        </Link>
        {/* 标题不在「faut-il」「qu'est-ce」的连字符后面折行 */}
        <h1 className="x-display">{article.question.replace(/-(?=\p{L})/gu, "-\u2060")}</h1>
        <p className="max-w-[62ch] text-subhead text-pretty" data-testid="guide-answer">{article.answer}</p>
      </div>
      <div className="space-y-4">
        {article.more.map((paragraph) => (
          <p key={paragraph} className="max-w-[62ch] text-pretty text-muted-foreground">{paragraph}</p>
        ))}
      </div>
      {article.action ? (
        <p>
          <Link href={article.action.href} prefetch={false} className={buttonVariants({ variant: "outline" })}>
            {article.action.label}
            <ArrowRight aria-hidden />
          </Link>
        </p>
      ) : null}
      <GuideContact locale={locale} />
    </article>
  );
}
