import type { Metadata } from "next";
import Link from "next/link";
import { MonoTag } from "@/components/exchange/mono-tag";
import { publicHref } from "@/i18n/public-address";
import { getPublicPageCopy } from "@/i18n/public-copy";
import { getPublicAddress, getServerLocale } from "@/i18n/server";
import { contactEmail } from "@/lib/config/contact";
import { LEGAL_LINK, LegalSections } from "../legal-sections";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return getPublicPageCopy(locale).privacy.metadata;
}

export default async function PrivacyPage() {
  const [locale, address] = await Promise.all([getServerLocale(), getPublicAddress()]);
  const copy = getPublicPageCopy(locale).privacy;

  return (
    <article className="mx-auto max-w-3xl space-y-8 px-5 py-12 text-body sm:py-16">
      <header className="space-y-3 border-b border-border pb-7">
        <h1 className="x-display">{copy.title}</h1>
        <MonoTag className="px-2 text-meta normal-case">{copy.versionLabel}</MonoTag>
        <p className="text-muted-foreground">{copy.intro}</p>
      </header>

      <LegalSections
        contact={contactEmail()}
        sections={[
          copy.information,
          copy.purpose,
          copy.processors,
          copy.retention,
          copy.security,
          copy.rights,
          copy.complaints,
          copy.cookies,
          copy.contact,
        ]}
      />

      <nav className="flex flex-wrap gap-x-6 border-t border-border pt-4">
        <Link href={publicHref(address, "/terms")} className={`flex min-h-11 items-center ${LEGAL_LINK}`}>
          {copy.termsLink}
        </Link>
        <Link href="/login" className={`flex min-h-11 items-center ${LEGAL_LINK}`}>
          {copy.signInLink}
        </Link>
      </nav>
    </article>
  );
}
