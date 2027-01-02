import Link from "next/link";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { Logo } from "@/components/ui/logo";
import type { Locale } from "@/i18n/config";
import { getPublicPageCopy } from "@/i18n/public-copy";

/** 法务页和 404 页顶上那一条：点标识回首页，右边换语言。 */
export function BrandBar({ locale, href }: { locale: Locale; href: string }) {
  return (
    <header className="flex h-16 items-center justify-between px-4 sm:px-8">
      <Link
        href={href}
        aria-label={getPublicPageCopy(locale).home}
        className="flex h-11 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Logo height={24} />
      </Link>
      <LanguageSwitcher variant="inline" className="w-auto min-w-32" />
    </header>
  );
}
