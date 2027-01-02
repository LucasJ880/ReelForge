import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { HeroDesk } from "@/components/landing/hero-desk";
import { torontoSeason } from "@/lib/config/landing-media";
import { getAuthCopy } from "@/i18n/auth-copy";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { getServerLocale } from "@/i18n/server";

/**
 * 登录、注册、找回密码共用的版式，和首页是同一间屋子。
 * 电脑上：左边是首页那张窗边木桌（照片和手机里的广告都是 AI 做的，画面下沿写明），墙上只有首页那一句话；右边一张白纸，放表单。
 * 手机和矮窗口上只有标识和表单，按钮不用滚就看得到。每一页的 h1 在表单上，任何宽度都在。这一层不查库。
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const locale = await getServerLocale();
  const copy = getAuthCopy(locale);
  const landing = getGrowthCopy(locale).landing;
  const home = (className: string) => (
    <Link href="/" aria-label={landing.home} className={`h-11 items-center ${className}`}>
      <Logo height={24} />
    </Link>
  );
  return (
    <div className="grid min-h-dvh bg-background text-foreground gate:grid-cols-[minmax(0,1.1fr)_minmax(30rem,0.9fr)]">
      {/* 注册表单比窗口长的时候，左边留在原地 */}
      <div className="show-gate sticky top-0 hidden self-start gate:block">
        <section className="show-hero" aria-label={landing.showroom.heroTitle}>
          <div className="show-hero-copy">
            {home("flex")}
            <p className="show-gate-line">{landing.showroom.heroTitle}</p>
          </div>
          <HeroDesk alt={landing.showroom.heroAlt} note={landing.showroom.sceneLabel} season={torontoSeason()} lazy />
        </section>
      </div>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 px-4 sm:px-8">
          {home("flex gate:invisible")}
          <LanguageSwitcher variant="inline" />
        </header>
        <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-6 sm:px-8 gate:items-center gate:pt-0">
          <div className="x-sheet w-full max-w-md space-y-6">
            {/* 表单都要脚本才画得出来：没开脚本的人不能只看到「正在打开」转个不停 */}
            <noscript>
              <p role="alert" className="text-pretty">{copy.noScript}</p>
              <style>{'[data-route-state="loading"] { display: none }'}</style>
            </noscript>
            {children}
          </div>
        </main>
        <footer className="flex min-h-12 shrink-0 items-center justify-center gap-5 px-4 text-meta text-muted-foreground">
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-foreground">{copy.privacy}</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-foreground">{copy.terms}</Link>
        </footer>
      </div>
    </div>
  );
}
