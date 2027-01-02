import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { GUIDE_GROUPS, GUIDE_PAGE_COPY, guideArticles } from "@/lib/guide/guide-articles";
import { guideFacts } from "@/lib/guide/guide-facts";
import { GuideContact } from "./guide-contact";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${GUIDE_PAGE_COPY[await getServerLocale()].title} · Aivora` };
}

/** 指南首页：商家会问的问题，分三组，一题一行，点开就是答案。别的什么都不摆。 */
export default async function GuidePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/guide");
  const locale = await getServerLocale();
  const copy = GUIDE_PAGE_COPY[locale];
  const articles = guideArticles(locale, await guideFacts(session.user.id));

  return (
    <div className="x-stack max-w-2xl" data-testid="guide-page">
      <h1 className="x-display">{copy.title}</h1>
      {GUIDE_GROUPS.map((group) => (
        <section key={group} aria-labelledby={`guide-${group}`} className="space-y-2">
          <h2 id={`guide-${group}`} className="text-title font-semibold">{copy.groups[group]}</h2>
          <ul className="divide-y divide-border border-t border-border">
            {articles.filter((article) => article.group === group).map((article) => (
              <li key={article.slug}>
                <Link
                  href={`/app/guide/${article.slug}`}
                  prefetch={false}
                  className="flex min-h-12 items-center py-2.5 text-pretty underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {article.question}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <GuideContact locale={locale} />
    </div>
  );
}
