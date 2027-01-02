"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { QuotaNextSteps } from "@/components/quota/quota-next-steps";
import type { Locale } from "@/i18n/config";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import type { CreateNotice } from "@/lib/create/create-notice";
import { sessionExpiredLoginUrl } from "@/lib/exchange/pulse";

const COPY: Record<Locale, { videosUsedUp: string; signIn: string; library: string; contact: string }> = {
  "zh-CN": {
    videosUsedUp: "这个月的条数用完了，下个月 1 日重新开始算。",
    signIn: "重新登录",
    library: "去成品库看",
    contact: "写信给我们",
  },
  "en-US": {
    videosUsedUp: "You've used all your videos for this month. You get new ones on the 1st.",
    signIn: "Sign in again",
    library: "Open your library",
    contact: "Email us",
  },
  "fr-CA": {
    videosUsedUp: "Vous avez utilisé toutes vos vidéos du mois. Vous en aurez de nouvelles le 1er\u00a0du mois prochain.",
    signIn: "Se reconnecter",
    library: "Ouvrir votre bibliothèque",
    contact: "Nous écrire",
  },
};

const LINK_CLASS =
  "-my-2 inline-flex min-h-11 shrink-0 items-center rounded-(--radius-sm) font-medium text-foreground underline underline-offset-4 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9";

/** 大按钮旁边的提醒：刚才没成的是什么、能去哪里。 */
export function CreateNotices({ notice, locale, contactEmail }: { notice: CreateNotice | null; locale: Locale; contactEmail: string | null }) {
  const copy = COPY[locale];
  if (!notice) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-(--radius-md) border border-danger bg-danger-soft px-3 py-2 text-meta text-danger" data-testid="create-notice">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-pretty">{notice.text}</p>
        {notice.help === "sign_in" ? <SignInLink label={copy.signIn} /> : null}
        {notice.help === "library" ? <Link href="/app/library" className={LINK_CLASS}>{copy.library}</Link> : null}
        {notice.help === "contact" && contactEmail ? <a href={`mailto:${contactEmail}`} className={LINK_CLASS}>{copy.contact}</a> : null}
        {notice.help === "plan" ? <QuotaNextSteps locale={locale} contactEmail={contactEmail} /> : null}
      </div>
    </div>
  );
}

/**
 * 这个月不能再开拍了：提交前就把真实的下一步摆出来，不让人写完脚本、挑好画面才在提交时撞墙（审计 A7）。
 * 它要占好几行，不放进手机上钉在底部的那一条里：会把开场画面挡住。
 */
export function UsedUpNotice({
  usedUp,
  locale,
  contactEmail,
}: {
  /** 先用完的是哪一样：视频条数，还是能拍的总量（重拍也算） */
  usedUp: "videos" | "filming";
  locale: Locale;
  contactEmail: string | null;
}) {
  return (
    <div className="space-y-2 rounded-(--radius-md) border border-border bg-gold-soft px-3 py-2" data-testid="quota-exhausted-notice">
      <p className="text-meta font-medium text-gold">
        {usedUp === "videos" ? COPY[locale].videosUsedUp : CUSTOMER_ERROR_COPY[locale].FILMING_LIMIT_REACHED}
      </p>
      <QuotaNextSteps locale={locale} contactEmail={contactEmail} />
    </div>
  );
}

/** 登录完回到这一页：写的东西在草稿里，回来还在。 */
function SignInLink({ label }: { label: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <a href={sessionExpiredLoginUrl(pathname, search ? `?${search}` : "")} className={LINK_CLASS}>
      {label}
    </a>
  );
}
