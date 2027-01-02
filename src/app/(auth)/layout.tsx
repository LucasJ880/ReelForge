import { Card } from "@/components/ui/card";
import { Logo } from "@/components/ui/logo";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { HeroWindow } from "@/components/landing/hero-window";
import { shopSeason } from "@/lib/config/landing-media";
import { PilotCta } from "@/components/auth/pilot-cta";
import { getAuthCopy } from "@/i18n/auth-copy";
import { getGrowthCopy } from "@/i18n/growth-copy";
import type { Locale } from "@/i18n/config";
import { getServerLocale } from "@/i18n/server";
import Link from "next/link";

/// 口号分几段换行：用空格分词的语言，段与段之间留一个可断行的空格；中文直接相接
const PHRASE_GAP: Record<Locale, string> = { "en-US": " ", "fr-CA": " ", "zh-CN": "" };

/**
 * 登录门（2026-10-28 与首页「展厅」同一语言，学 Seedance 2.5 官网 + LibTV）：
 * 左半屏是首页同一幅橱窗（街景是 AI 画的，屏幕上是用 Aivora 做的广告，右下角写明），口号排在下面；
 * 右半屏是中性底上的登录卡片，提交钮是这一屏唯一的实心钮，「申请试点」描边。
 * 窄屏只留表单。登录页不查库。
 */
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getServerLocale();
  const copy = getAuthCopy(locale);
  const landing = getGrowthCopy(locale).landing;
  return (
    <div className="gate-theme relative grid min-h-screen bg-background text-foreground lg:grid-cols-[minmax(0,1.15fr)_minmax(440px,0.85fr)]">
      {/* 注册表单比窗口长：往下填的时候左半屏留在原地 */}
      <div className="sticky top-0 hidden self-start lg:block">
        <section className="show-hero on-media" aria-label={copy.tagline}>
          <HeroWindow alt={landing.showroom.heroAlt} note={landing.showroom.sceneLabel} season={shopSeason()} />
          <div className="absolute inset-x-0 bottom-0 z-[2] space-y-4 px-12 pb-14">
            <h1 className="show-gate-title">
              {copy.titleLead}
              <br />
              {copy.titleAccent.map((part, index) => (
                <span key={part}>
                  {index > 0 ? PHRASE_GAP[locale] : null}
                  <span className="inline-block">{part}</span>
                </span>
              ))}
            </h1>
            <p className="show-lead">{copy.subtitle}</p>
            <p className="show-hero-note">{copy.origin}</p>
          </div>
        </section>
      </div>

      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="flex h-16 items-center justify-between px-4 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={landing.home}
          >
            <Logo size={30} />
            <span className="show-wordmark">AIVORA</span>
          </Link>
          <LanguageSwitcher variant="inline" className="w-auto min-w-32" />
        </header>
        <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
          <div className="w-full max-w-md space-y-6">
            <Card className="w-full min-w-0">{children}</Card>
            <PilotCta label={copy.pilotCta} hint={copy.pilotHint} />
          </div>
        </main>
        <footer className="flex min-h-12 items-center justify-center gap-5 px-4 text-meta text-muted-foreground">
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-foreground">{copy.privacy}</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-foreground">{copy.terms}</Link>
        </footer>
      </div>
    </div>
  );
}
