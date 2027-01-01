import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { MapPin } from "lucide-react";
import { CallButton } from "@/components/leads/call-button";
import { LeadCaptureForm } from "@/components/leads/lead-capture-form";
import { LOCALE_LABELS, LOCALE_TAG, PUBLISHED_LOCALES, isLocale, type Locale } from "@/i18n/config";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { localizedPath } from "@/i18n/public-address";
import { getServerLocale } from "@/i18n/server";
import { getPublicLeadPage as loadPublicLeadPage, type PublicLeadPage } from "@/lib/services/lead-service";
import { TRACKED_LINK_CODE_RE, leadPagePath } from "@/lib/services/tracked-link-service";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/// generateMetadata 与页面同一次请求只查一次库
const getPublicLeadPage = cache(loadPublicLeadPage);

type Query = Record<string, string | string[] | undefined>;
type PageProps = { params: Promise<{ slug: string }>; searchParams: Promise<Query> };

/**
 * 询盘页语言：访客在这一页上选的（?lang=）→ 商家设的默认语言 → 和全站一样（cookie → 浏览器 → 英文）。
 * 商家设的排在 cookie 前面：客人多半没用过 Aivora，带着 cookie 来的往往是商家自己，设成法文再打开看，就该是法文。
 */
async function resolveLocale(page: PublicLeadPage, query: Query): Promise<Locale> {
  const chosen = single(query.lang);
  return isLocale(chosen) ? chosen : (page.config.locale ?? (await getServerLocale()));
}

function single(value: string | string[] | undefined, max = 100): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = await getPublicLeadPage(slug);
  if (!page) return { title: getPlatformCopy(await getServerLocale()).notFound.meta, robots: { index: false } };
  const copy = getGrowthCopy(await resolveLocale(page, await searchParams)).leadPage;
  return {
    title: [page.businessName, page.config.headline ?? copy.metaTitle].filter(Boolean).join(" · "),
    description: page.config.intro ?? copy.defaultIntro,
  };
}

/** 换语言是几条普通链接：追踪码和 utm 一起带着；语言写在网址里，把网址转给别人，对方看到的也是这种语言。 */
function LanguageLinks({ slug, query, current, label }: { slug: string; query: Query; current: Locale; label: string }) {
  const hrefIn = (locale: Locale) => {
    const kept = Object.entries(query).flatMap(([key, value]) => {
      const text = single(value);
      return text && key !== "lang" ? [[key, text]] : [];
    });
    return `${leadPagePath(slug)}?${new URLSearchParams([...kept, ["lang", locale]])}`;
  };
  return (
    <nav aria-label={label} className="-mr-2 flex shrink-0 items-center">
      {PUBLISHED_LOCALES.map((locale) => (
        <Link
          key={locale}
          href={hrefIn(locale)}
          scroll={false}
          prefetch={false}
          lang={LOCALE_TAG[locale].html}
          aria-current={locale === current ? "true" : undefined}
          className={cn(
            "flex h-(--control-height) items-center rounded-(--radius-md) px-2 text-meta focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            locale === current ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {LOCALE_LABELS[locale]}
        </Link>
      ))}
    </nav>
  );
}

/**
 * 商家询盘页 /l/[slug]（计划 6.2 / D4）：只对超管开通的工作区可见，其余一律 404。
 * 页面是商家的门面：标题、介绍、服务项、电话；Aivora 只在页脚署名。
 *
 * 刻意不放在 (public) 路由组里：那里的 loading.tsx 会让页面在 Suspense 里流式输出，
 * notFound() 时响应头已经发出，只能回 200 + 404 界面。放在根下才是真正的 HTTP 404。
 */
export default async function LeadPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const page = await getPublicLeadPage(slug);
  if (!page) notFound();
  const query = await searchParams;
  const locale = await resolveLocale(page, query);
  const growth = getGrowthCopy(locale);
  const copy = growth.leadPage;
  const business = page.businessName ?? copy.fallbackBusiness;
  const code = single(query.t, 32);
  const phone = page.config.phone ?? null;
  const services = page.config.services ?? [];

  return (
    /// 整页的 html lang 跟着访客的浏览器，这一页的语言由商家定：在这里写明，读屏才不会用英语念法文
    <div
      lang={LOCALE_TAG[locale].html}
      className="gate-theme desk-canvas relative flex min-h-screen flex-col bg-background text-foreground"
    >
      <header className="x-pane relative z-10 flex h-14 items-center justify-between gap-3 border-b px-4 sm:px-8">
        <span className="min-w-0 truncate font-heading text-subhead font-medium">{page.businessName ?? ""}</span>
        <LanguageLinks slug={page.slug} query={query} current={locale} label={copy.language} />
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-start gap-10 px-4 py-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:gap-14 lg:py-16">
        <section className="min-w-0 space-y-6">
          <h1 className="x-display text-[clamp(2rem,4.4vw,3.75rem)]">{page.config.headline ?? copy.defaultHeadline}</h1>
          <p className="max-w-[52ch] text-body leading-relaxed text-muted-foreground">{page.config.intro ?? copy.defaultIntro}</p>
          {phone ? <CallButton phone={phone} label={copy.callUs} size="lg" /> : null}
          {services.length || page.config.region ? (
            <dl className="x-wall grid-cols-1 sm:grid-cols-2">
              {services.length ? (
                <div className="min-w-0 space-y-2 px-5 py-4">
                  <dt className="x-label">{copy.services}</dt>
                  <dd>
                    <ul className="flex flex-wrap gap-1.5">
                      {services.map((service) => (
                        <li key={service} className="rounded-(--radius-sm) border border-border px-2 py-0.5 text-meta">
                          {service}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ) : null}
              {page.config.region ? (
                <div className="min-w-0 space-y-2 px-5 py-4">
                  <dt className="x-label">{copy.region}</dt>
                  <dd className="flex items-center gap-2 text-body">
                    <MapPin className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
                    {page.config.region}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </section>

        <div className="x-panel min-w-0">
          <LeadCaptureForm
            locale={locale}
            slug={page.slug}
            business={business}
            services={services}
            phone={phone}
            trackedCode={code && TRACKED_LINK_CODE_RE.test(code) ? code : null}
            utm={{
              source: single(query.utm_source),
              medium: single(query.utm_medium),
              campaign: single(query.utm_campaign),
            }}
          />
        </div>
      </main>

      <footer className="x-pane relative z-10 flex min-h-12 flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t px-4 py-2 text-meta text-muted-foreground">
        <span>{copy.poweredBy}</span>
        <Link href={localizedPath(locale, "/privacy")} prefetch={false} className="hover:text-foreground">
          {copy.privacy}
        </Link>
      </footer>
    </div>
  );
}
