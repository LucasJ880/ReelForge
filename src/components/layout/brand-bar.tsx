import Link from "next/link";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { Logo } from "@/components/ui/logo";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";

/** 法务页、404 页和出错页顶上那一条：点标识回首页，右边换语言。出错页在浏览器里画，所以这里不引服务端的东西。 */
export function BrandBar({ locale, href }: { locale: Locale; href: string }) {
  return (
    <header className="flex h-16 items-center justify-between px-4 sm:px-8">
      <Link
        href={href}
        aria-label={getPlatformCopy(locale).shell.home}
        className="flex h-11 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Logo height={24} />
      </Link>
      <LanguageSwitcher variant="inline" />
    </header>
  );
}
