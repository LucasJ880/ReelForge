import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/exchange/page-header";
import { LanguageRow, MailRow, PasswordRow, ShopNameRow } from "@/components/platform/account-rows";
import { buttonVariants } from "@/components/ui/button";
import { getAccountCopy } from "@/i18n/account-copy";
import { plural } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { publicHref } from "@/i18n/public-address";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { db } from "@/lib/db";
import { ACCOUNT_HREF } from "@/lib/platform-routes";
import { PILOT_APPLY_HREF } from "@/lib/quota-next-steps";
import { SHOP_NAME_MAX_LENGTH } from "@/lib/services/account-service";
import { loadPulse } from "@/lib/services/exchange-readings";
import { areFilmEmailsOff, filmEmailsEnabled } from "@/lib/services/video-notification-service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: getAccountCopy(await getServerLocale()).tab };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-2 py-5 lg:grid-cols-[11rem_minmax(0,1fr)] lg:py-6">
      <h2 className="text-body font-medium">{label}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/**
 * 账号页：一张纸，几行，每行一个值和能对它做的一件事。
 * 邮箱产品里改不了、数据的副本和删除账号要人工办（docs/ops/privacy-requests.md）：这两行照实写「写信给我们」，不摆做不到的按钮。
 */
export default async function AccountPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(`/login?from=${ACCOUNT_HREF}`);
  const userId = session.user.id;
  const email = session.user.email ?? "";
  const locale = await getServerLocale();
  const copy = getAccountCopy(locale);
  const shell = getPlatformCopy(locale).shell;
  const [workspace, pulse, mailOff] = await Promise.all([
    db.workspace.findUnique({ where: { ownerId: userId }, select: { name: true } }),
    loadPulse(userId),
    /// 表还没建、库抖了一下：按「开着」画，拨开关时接口会说真话
    areFilmEmailsOff(userId).catch(() => false),
  ]);
  const { canMake, limit, plan } = pulse.quota;
  const contact = contactEmail();
  const mailTo = (
    <a href={`mailto:${contact}`} className="break-words text-accent underline underline-offset-4">
      {contact}
    </a>
  );
  const withContact = (text: string) => {
    const [before, after] = text.split("{contact}");
    return <>{before}{mailTo}{after}</>;
  };
  const affiliate = contactAffiliateNote(contact, locale);

  return (
    <div className="x-stack max-w-3xl" data-testid="account-page">
      <PageHeader title={shell.account} primaryAction={null} />
      <div className="x-panel divide-y px-5 md:px-8">
        <Row label={copy.shop.label}>
          <ShopNameRow name={workspace?.name ?? ""} maxLength={SHOP_NAME_MAX_LENGTH} />
        </Row>
        <Row label={copy.email.label}>
          <p className="break-words">{email}</p>
          <p className="mt-1 text-pretty text-meta text-muted-foreground">{withContact(copy.email.change)}</p>
          {/* 这个地址第一次出现的地方就说它是谁的。各占一行：用代码把两句接在一起，中文中间会多出半个空格 */}
          {affiliate ? <p className="mt-1 text-pretty text-meta text-muted-foreground">{affiliate}</p> : null}
          <div className="mt-4">
            {filmEmailsEnabled() ? (
              <MailRow initialOn={!mailOff} />
            ) : (
              <p className="text-pretty text-muted-foreground">{copy.mail.unavailable}</p>
            )}
          </div>
        </Row>
        <Row label={copy.videos.label}>
          <p className="text-pretty">
            {plural(locale, canMake, shell.videosLeft).replace("{limit}", String(limit))}
          </p>
          <p className="mt-1 text-pretty text-meta text-muted-foreground">
            {(plan === "trial" ? copy.videos.free : copy.videos.paid).replace("{limit}", String(limit))}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="max-w-[46ch] text-pretty text-meta text-muted-foreground">{copy.videos.more}</p>
            <Link href={PILOT_APPLY_HREF} className={buttonVariants({ variant: "outline", size: "sm" })}>
              {copy.videos.call}
            </Link>
          </div>
        </Row>
        <Row label={copy.language.label}>
          <LanguageRow />
        </Row>
        <Row label={copy.password.label}>
          <PasswordRow email={email} />
        </Row>
        <Row label={copy.data.label}>
          <p className="text-pretty">{withContact(copy.data.body)}</p>
          <p className="mt-1 text-pretty text-meta text-muted-foreground">{copy.data.keep}</p>
          <Link href={publicHref(null, "/privacy")} className="mt-1 inline-flex min-h-11 items-center text-meta text-muted-foreground underline underline-offset-4 hover:text-foreground">
            {copy.data.privacy}
          </Link>
        </Row>
      </div>
    </div>
  );
}
