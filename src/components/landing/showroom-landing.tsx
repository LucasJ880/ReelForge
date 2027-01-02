import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { AiGeneratedLabel } from "@/components/compliance/ai-generated-label";
import { PilotApplicationForm } from "@/components/leads/pilot-application-form";
import type { Locale } from "@/i18n/config";
import { quoted } from "@/i18n/format";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { publicHref } from "@/i18n/public-address";
import { getPublicAddress } from "@/i18n/server";
import { LANDING_PROOF_VIDEOS, LANDING_SCRIPT_SAMPLE, torontoSeason } from "@/lib/config/landing-media";
import { HeroDesk } from "./hero-desk";
import { ShowFilm } from "./show-film";

/**
 * 公开首页。一屏之内要说清三件事：这是做什么的、在加拿大设计开发、怎么试。
 *
 *  - 第一屏：窗边的一张木桌（AI 画的，画面边上写明），桌上的手机放着用 Aivora 做的广告；
 *    旁边一句话标题、一段说明和两颗按钮（免费试做 → 注册 / 看样片）。
 *  - 画廊（浅色）：先看片（给关联方 SunnyShutter 做的三条），再讲四步怎么做、一个从商品图到成片的真实例子，
 *    最后把该知道的说清楚（在哪里开发和处理、用了哪些模型、AI 会出错、东西归谁）。
 *  - 最后（深色）：申请 30 天试点的表单 + 页脚。
 * 界面只有墨色和白，颜色留给照片和片子。
 */
export async function ShowroomLanding({
  locale,
  fallbackEmail,
  accountEmail = null,
}: {
  locale: Locale;
  fallbackEmail: string | null;
  /** 登录着过来申请试点的人：右上角给回工作台的路，申请表先填好邮箱 */
  accountEmail?: string | null;
}) {
  const copy = getGrowthCopy(locale).landing;
  const show = copy.showroom;
  const sample = show.scriptSample;
  /// 站内链接跟着当前地址的语言走（/fr 上的「隐私政策」去 /fr/privacy）
  const address = await getPublicAddress();

  return (
    <div className="showroom min-h-screen">
      <header className="show-nav">
        <Link href={publicHref(address, "/")} aria-label={copy.home} className="show-home">
          <Logo size={28} />
          <span className="show-wordmark">AIVORA</span>
        </Link>
        {/* 页内的跳转也用 Link：原生的锚点会留下一条 Next 不认的历史记录，去了登录页再按返回就停在原地。
            法文的三个链接，加上语言和登录，要 790px 才排得下 */}
        <nav aria-label={show.nav.label} className="hidden items-center min-[800px]:flex">
          <Link href="#samples" className="show-nav-link">
            {show.nav.samples}
          </Link>
          <Link href="#how" className="show-nav-link">
            {show.nav.how}
          </Link>
          <Link href="#pilot-apply" className="show-nav-link">
            {show.nav.apply}
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          {/* 手机上只留地球图标，名字在 aria-label 里 */}
          <LanguageSwitcher className="show-nav-link w-auto gap-2 max-sm:[&>span]:hidden" />
          <Link href={accountEmail ? "/app/library" : "/login"} className="show-nav-link" data-filled="true">
            {accountEmail ? copy.backToVideos : copy.signIn}
          </Link>
        </div>
      </header>

      <main>
        <section className="show-hero" aria-labelledby="hero-title">
          <div className="show-hero-copy">
            <h1 id="hero-title" className="show-title">
              {show.heroTitle}
            </h1>
            <p className="show-lead">{show.heroLead}</p>
            <div className="show-cta-row">
              {/* 全页唯一的实心主行动（LENS-10） */}
              <Link href="/register" className="show-button" data-primary="true">
                {copy.trial}
              </Link>
              <Link href="#samples" className="show-button">
                {show.ctaSamples}
              </Link>
            </div>
            <p className="show-hero-note">{show.heroNote}</p>
          </div>
          <HeroDesk alt={show.heroAlt} note={show.sceneLabel} season={torontoSeason()} />
        </section>

        <div className="show-canvas">
          <section id="samples" className="show-section show-samples" aria-labelledby="samples-title">
            <div>
              <h2 id="samples-title" className="show-section-title">
                {show.samplesTitle}
              </h2>
              <p>{show.samplesBody}</p>
            </div>
            <ul className="show-films">
              {LANDING_PROOF_VIDEOS.map(({ kind, film }) => (
                <li key={kind}>
                  <ShowFilm film={film} label={show.samples[kind].title} />
                  <h3 className="show-caption">
                    <AiGeneratedLabel compact />
                    {show.samples[kind].title}
                  </h3>
                  <p>{show.samples[kind].body}</p>
                </li>
              ))}
            </ul>
          </section>

          <section id="how" className="show-section" aria-labelledby="how-title">
            <h2 id="how-title" className="show-section-title">
              {show.stepsTitle}
            </h2>
            <ol className="show-steps">
              {show.steps.map((step, index) => (
                <li key={step.title}>
                  <h3 className="show-item-title">
                    {index + 1}. {step.title}
                  </h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>

            <div className="show-example" data-testid="landing-script-sample">
              <div className="show-example-head">
                <h3 className="show-item-title">{show.exampleTitle}</h3>
                <p>{show.exampleBody}</p>
              </div>
              <div className="show-example-pics">
                <figure>
                  <div>
                    {LANDING_SCRIPT_SAMPLE.productImages.map((url, index) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={url} src={url} alt={sample.inputAlts[index]} width={320} height={480} loading="lazy" />
                    ))}
                  </div>
                  <figcaption className="show-caption">
                    <AiGeneratedLabel compact />
                    {sample.inputs}
                  </figcaption>
                </figure>
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={LANDING_SCRIPT_SAMPLE.openingFrame} alt={sample.frameAlt} width={540} height={960} loading="lazy" />
                  <figcaption className="show-caption">
                    <AiGeneratedLabel compact />
                    {sample.frame}
                  </figcaption>
                </figure>
              </div>
              <div className="show-script">
                <h4 className="show-item-title">{sample.head}</h4>
                <p>{sample.meta}</p>
                <ol>
                  {sample.shots.map((shot) => (
                    <li key={shot.time}>
                      <span className="show-script-time">{shot.time}</span>
                      <p>{shot.action}</p>
                      <p data-spoken={shot.line !== null}>{shot.line ? quoted(locale, shot.line) : sample.noLine}</p>
                    </li>
                  ))}
                </ol>
              </div>
              <figure className="show-example-film">
                <ShowFilm film={LANDING_SCRIPT_SAMPLE.film[locale]} label={sample.film} />
                <figcaption className="show-caption">
                  <AiGeneratedLabel compact />
                  {sample.film}
                </figcaption>
                <p>{sample.filmNote}</p>
              </figure>
            </div>
          </section>

          <section className="show-section show-trust" aria-labelledby="trust-title">
            <h2 id="trust-title" className="show-section-title">
              {show.trustTitle}
            </h2>
            <ul>
              {show.trust.map((item) => (
                <li key={item.title}>
                  <h3 className="show-item-title">{item.title}</h3>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section id="pilot-apply" aria-labelledby="pilot-apply-title" className="gate-theme show-section show-apply">
          <div>
            <h2 id="pilot-apply-title" className="show-section-title">
              {copy.applyTitle}
            </h2>
            <p className="show-lead">{copy.applyLead}</p>
            <ol>
              {copy.applyNext.map((item, index) => (
                <li key={item}>
                  <span>{index + 1}</span>
                  {item}
                </li>
              ))}
            </ol>
            <p>
              {copy.applySelf}{" "}
              <Link href="/register" className="show-link">
                {copy.trial}
              </Link>
            </p>
          </div>
          <div className="x-panel min-w-0">
            <PilotApplicationForm locale={locale} fallbackEmail={fallbackEmail} accountEmail={accountEmail} />
          </div>
        </section>
      </main>

      <footer className="show-foot">
        <nav aria-label={copy.footerNav}>
          <Link href={publicHref(address, "/privacy")}>{copy.privacy}</Link>
          <Link href={publicHref(address, "/terms")}>{copy.terms}</Link>
          {fallbackEmail ? <a href={`mailto:${fallbackEmail}`}>{copy.contact}</a> : null}
        </nav>
        <p>{copy.footerOrigin}</p>
        <p>{copy.footerAi}</p>
        <p>© {new Date().getFullYear()} Aivora</p>
      </footer>
    </div>
  );
}
