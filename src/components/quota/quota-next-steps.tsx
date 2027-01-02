import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { contactAffiliateNote } from "@/lib/config/contact";
import { PILOT_APPLY_HREF, QUOTA_NEXT_STEPS, quotaContactHref } from "@/lib/quota-next-steps";

/// 360px 宽的手机上，法语那颗按钮和邮箱各自都比提醒框宽：折行，不伸到框外面去
const WRAPS = "h-auto min-h-(--control-height) max-w-full py-1.5 text-left whitespace-normal";

/**
 * 额度用完时的两个真实入口（2026-10-25 审计 A7）：申请试点（首页那张申请表）与联系我们。
 *
 * 邮箱由服务端页面用 contactEmail()（src/lib/config/contact.ts）取好、以 props 传进来——
 * 客户端组件不读环境变量、不 import 服务端模块（铁律 #5）。没拿到邮箱就只给试点入口，不猜地址。
 * 没有 hooks，服务端 / 客户端组件里都能直接用。
 */
export function QuotaNextSteps({
  locale,
  contactEmail,
}: {
  locale: Locale;
  contactEmail?: string | null;
}) {
  const copy = QUOTA_NEXT_STEPS[locale];
  const email = contactEmail?.trim() || null;
  const affiliate = email && contactAffiliateNote(email, locale);
  return (
    <div className="flex flex-wrap items-center gap-2 text-meta" data-testid="quota-next-steps">
      <span className="text-muted-foreground">{copy.lead}</span>
      <Button render={<Link href={PILOT_APPLY_HREF} />} variant="outline" size="xs" className={WRAPS}>
        {copy.pilot}
        <ArrowRight aria-hidden />
      </Button>
      {email ? (
        <Button render={<a href={quotaContactHref(email, locale)} />} variant="ghost" size="xs" className={WRAPS}>
          <Mail aria-hidden />
          <span className="min-w-0">
            {copy.contact}{" "}
            <span className="text-meta wrap-anywhere text-muted-foreground">{email}</span>
          </span>
        </Button>
      ) : null}
      {affiliate ? <p className="basis-full text-pretty text-muted-foreground">{affiliate}</p> : null}
    </div>
  );
}
