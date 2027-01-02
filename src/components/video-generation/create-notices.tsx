"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { QuotaNextSteps } from "@/components/quota/quota-next-steps";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { UNFINISHED_KEPT_DAYS, UNFINISHED_KEPT_MS } from "@/lib/create/unfinished-kept";
import type { CreateNotice } from "@/lib/create/create-notice";
import { sessionExpiredLoginUrl } from "@/lib/exchange/pulse";

interface NoticeCopy {
  usedUp: string;
  filmingUsedUp: string;
  scriptsUsedUp: string;
  prepare: string;
  signIn: string;
  library: string;
  contact: string;
}

const COPY: Record<Locale, NoticeCopy> = {
  "zh-CN": {
    usedUp: "这个月的 {limit} 条用完了，{date}会有新的 {limit} 条。做好的视频都在成品库里。",
    filmingUsedUp: "这个月新做和重拍的次数用完了，{date}又有新的。做好的视频都在成品库里。",
    scriptsUsedUp: "这个月的 {limit} 份脚本用完了，{date}会有新的 {limit} 份。做好的视频和写好的脚本都在成品库里。",
    prepare: "现在可以先把脚本备好，它会留 {days} 天。",
    signIn: "重新登录",
    library: "去成品库看",
    contact: "写信给我们",
  },
  "en-US": {
    usedUp: "You’ve used your {limit} videos for this month. On {date} you get {limit} more. Your finished videos stay in your library.",
    filmingUsedUp: "You’ve reached this month’s limit for new videos and remakes together. It starts over on {date}. Your finished videos stay in your library.",
    scriptsUsedUp: "You’ve used your {limit} scripts for this month. On {date} you get {limit} more. Your videos and the scripts you have are in your library.",
    prepare: "You can get a script ready now. It is kept for {days} days.",
    signIn: "Sign in again",
    library: "Open your library",
    contact: "Email us",
  },
  "fr-CA": {
    usedUp: "Vous avez utilisé vos {limit}\u00a0vidéos du mois. Le {date}, vous en aurez {limit} de plus. Vos vidéos terminées restent dans votre bibliothèque.",
    filmingUsedUp: "Vous avez atteint la limite du mois, vidéos refaites comprises. Le compte repart le {date}. Vos vidéos terminées restent dans votre bibliothèque.",
    scriptsUsedUp: "Vous avez utilisé vos {limit}\u00a0scénarios du mois. Le {date}, vous en aurez {limit} de plus. Vos vidéos et vos scénarios sont dans votre bibliothèque.",
    prepare: "Vous pouvez préparer un scénario dès maintenant. Il est gardé {days}\u00a0jours.",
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
    <div role="alert" className="flex items-start gap-2 text-meta text-danger" data-testid="create-notice">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-pretty">{notice.text}</p>
        {notice.help === "sign_in" ? <SignInLink label={copy.signIn} /> : null}
        {notice.help === "library" ? <LibraryLink locale={locale} /> : null}
        {notice.help === "contact" && contactEmail ? <a href={`mailto:${contactEmail}`} className={LINK_CLASS}>{copy.contact}</a> : null}
        {notice.help === "plan" ? <QuotaNextSteps locale={locale} contactEmail={contactEmail} /> : null}
      </div>
    </div>
  );
}

/** 去成品库的那条链接：这一步做不下去时的出路（脚本开着时，手机底部那排导航是收起来的）。 */
export function LibraryLink({ locale }: { locale: Locale }) {
  return <Link href="/app/library" className={LINK_CLASS}>{COPY[locale].library}</Link>;
}

/** 这个月一条也开不了拍了。先用完的是视频条数，还是能拍的总量（重拍也算）。 */
export interface UsedUp {
  kind: "videos" | "filming" | "scripts";
  limit: number;
  /** 新的条数哪天来：下个月 1 日（和计数一样按 UTC 的月份算） */
  newOn: string;
}

const USED_UP_SENTENCE = { videos: "usedUp", filming: "filmingUsedUp", scripts: "scriptsUsedUp" } as const;

/** 用完了的那句话：页面最上面说一次，最后那颗按钮的位置上再说一次。 */
export function usedUpText(usedUp: UsedUp, locale: Locale): string {
  const copy = COPY[locale];
  const date = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(usedUp.newOn));
  return interpolate(copy[USED_UP_SENTENCE[usedUp.kind]], { limit: usedUp.limit, date });
}

/** 现在备一份脚本，留到新的条数来的那天还在不在。 */
export function scriptKeepsUntil(newOn: string, now = Date.now()): boolean {
  return new Date(newOn).getTime() - now <= UNFINISHED_KEPT_MS;
}

/**
 * 这个月不能再开拍了：一进来就在最上面说清楚，哪天有新的、现在还能做什么。
 * 不让人写完脚本、挑好画面，才在最后一颗按钮上撞墙。
 */
export function UsedUpNotice({
  usedUp,
  canWrite,
  locale,
  contactEmail,
}: {
  usedUp: UsedUp;
  /** 这个月还写得了脚本 */
  canWrite: boolean;
  locale: Locale;
  contactEmail: string | null;
}) {
  const prepare = canWrite && scriptKeepsUntil(usedUp.newOn);
  return (
    <div className="space-y-2 border-l-2 border-gold pl-4" data-testid="used-up-notice">
      <p className="max-w-[64ch] text-pretty text-body text-foreground">
        {usedUpText(usedUp, locale)}
        {prepare ? ` ${interpolate(COPY[locale].prepare, { days: UNFINISHED_KEPT_DAYS })}` : null}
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
