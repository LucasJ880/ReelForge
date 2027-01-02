"use client";

import { BrandBar } from "@/components/layout/brand-bar";
import { ErrorNotice } from "@/components/layout/error-notice";
import { useTranslation } from "@/i18n/useTranslation";

/** 公开页面出错：和 404 同一个样子，顶上还能回首页、换语言。 */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  const { locale } = useTranslation();
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <BrandBar locale={locale} href="/" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <ErrorNotice error={error} />
      </main>
    </div>
  );
}
