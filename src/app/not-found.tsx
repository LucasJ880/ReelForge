import type { Metadata } from "next";
import { BrandBar } from "@/components/layout/brand-bar";
import { NotFoundPanel } from "@/components/platform/not-found-panel";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getPlatformCopy(locale).notFound.meta };
}

/**
 * 全局 404：打错的地址都落到这里，用访客的语言。
 * 工作区里的 notFound()（坏的成片编号）由 (platform)/app/not-found.tsx 接住，留在壳层里。
 */
export default async function NotFoundPage() {
  const locale = await getServerLocale();
  return (
    <div className="gate-theme desk-canvas flex min-h-screen flex-col bg-background text-foreground">
      <BrandBar locale={locale} href="/" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <NotFoundPanel locale={locale} />
      </main>
    </div>
  );
}
