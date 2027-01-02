import type { Metadata } from "next";
import { getPublicPageCopy } from "@/i18n/public-copy";
import { getPublicAddress, getServerLocale } from "@/i18n/server";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { LegalPage } from "../legal-sections";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return getPublicPageCopy(locale).terms.metadata;
}

export default async function TermsPage() {
  const [locale, address] = await Promise.all([getServerLocale(), getPublicAddress()]);
  const copy = getPublicPageCopy(locale).terms;
  const contact = contactEmail();

  return (
    <LegalPage
      locale={locale}
      address={address}
      copy={copy}
      contact={contact}
      contactNote={contactAffiliateNote(contact, locale)}
      other={{ page: "/privacy", label: copy.privacyLink }}
      sections={[
        copy.account,
        copy.inputs,
        copy.output,
        copy.prohibited,
        copy.plans,
        copy.liability,
        copy.ending,
        copy.language,
        copy.contact,
      ]}
    />
  );
}
