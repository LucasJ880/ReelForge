import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { GUIDE_PAGE_COPY } from "@/lib/guide/guide-articles";

/** 每一页指南最后：没找到答案就写信（地址还挂在关联公司域名上时，旁边说明一句），再加一条去服务状态的路。 */
export function GuideContact({ locale }: { locale: Locale }) {
  const copy = GUIDE_PAGE_COPY[locale];
  const email = contactEmail();
  const [before, after] = copy.contact.split("{email}");
  const affiliate = contactAffiliateNote(email, locale);
  return (
    <footer className="space-y-2 border-t border-border pt-6 text-meta text-muted-foreground" data-testid="guide-contact">
      <p className="text-pretty">
        {before}
        <a href={`mailto:${email}`} className="text-foreground underline underline-offset-4">{email}</a>
        {after}
        {affiliate ? ` ${affiliate}` : null}
      </p>
      <p>
        <Link href="/app/status" prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground">
          {copy.status}
        </Link>
      </p>
    </footer>
  );
}
