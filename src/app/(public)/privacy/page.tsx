import type { Metadata } from "next";
import { getPublicPageCopy } from "@/i18n/public-copy";
import { getPublicAddress, getServerLocale } from "@/i18n/server";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { LegalPage } from "../legal-sections";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return getPublicPageCopy(locale).privacy.metadata;
}

export default async function PrivacyPage() {
  const [locale, address] = await Promise.all([getServerLocale(), getPublicAddress()]);
  const copy = getPublicPageCopy(locale).privacy;
  const contact = contactEmail();

  return (
    <LegalPage
      locale={locale}
      address={address}
      copy={copy}
      contact={contact}
      contactNote={contactAffiliateNote(contact, locale)}
      other={{ page: "/terms", label: copy.termsLink }}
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
  );
}
