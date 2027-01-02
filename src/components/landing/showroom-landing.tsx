import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { AiGeneratedLabel } from "@/components/compliance/ai-generated-label";
import type { Locale } from "@/i18n/config";
import { quoted } from "@/i18n/format";
import { fillGrowth, getGrowthCopy } from "@/i18n/growth-copy";
import { publicHref } from "@/i18n/public-address";
import { getPublicAddress } from "@/i18n/server";
import { contactAffiliateNote } from "@/lib/config/contact";
import { LANDING_PROOF_VIDEOS, LANDING_SCRIPT_SAMPLE, torontoSeason } from "@/lib/config/landing-media";
import { QUOTA_LIMITS } from "@/lib/config/quota-tiers";
import { HeroDesk } from "./hero-desk";
import { PilotInvite } from "./pilot-invite";
import { ShowFilm } from "./show-film";
import { ShowReach } from "./show-reach";

/// 脚本只摆开头两个镜头，其余的折在下面
const SHOTS_SHOWN = 2;

/**
 * 公开首页。给被别的工具许过太多愿的店主看：出来的是什么、要花多少工夫、多少钱、哪里会出岔子、背后是谁，照这个顺序。
 *
 *  - 第一屏：窗边的一张木桌（AI 画的，画面边上写明），桌上的手机放着用 Aivora 做的广告；
 *    旁边一句话标题、一段说明和两颗按钮（免费试做 → 注册 / 看样片）。
 *  - 往下还是同一面墙：三条样片（给关联方 SunnyShutter 做的，一大两小，点了才放）→ 一张白纸上从头到尾摆一个例子
 *    → 两行价目 → 该知道的几件事 → 联系方式和「约个电话」（点了才摊开申请表）→ 页脚。
 *  - 主按钮在样片和例子后面各回来一次；第一屏滚走以后，窗口顶上一直有登录和主按钮（ShowReach）。
 * 界面只有墨色和白，颜色留给照片和片子。
 */
export async function ShowroomLanding({
  locale,
  fallbackEmail,
  accountEmail = null,
  pilotOpen = false,
}: {
  locale: Locale;
  fallbackEmail: string | null;
  /** 登录着过来申请试点的人：右上角给回工作台的路，申请表先填好邮箱 */
  accountEmail?: string | null;
  /** 从工作台「条数用完」点过来：申请表直接摊开 */
  pilotOpen?: boolean;
}) {
  const growth = getGrowthCopy(locale);
  const copy = growth.landing;
  const show = copy.showroom;
  const sample = show.scriptSample;
  /// 站内链接跟着当前地址的语言走（/fr 上的「隐私政策」去 /fr/privacy）
  const address = await getPublicAddress();
  const free = { n: QUOTA_LIMITS.trial.VIDEO_DISPATCH };
  const account = accountEmail ? { href: "/app/library", label: copy.backToVideos } : { href: "/login", label: copy.signIn };
  const affiliate = fallbackEmail ? contactAffiliateNote(fallbackEmail, locale) : null;
  const [writeBefore, writeAfter] = show.contactWrite.split("{email}");

  /// 登录着来看申请表的人不用再注册：大按钮带他回去做视频，字和右上角那个一样
  const trial = (
    <Link href={accountEmail ? "/app/create" : "/register"} className="show-button" data-primary="true">
      {accountEmail ? copy.backToVideos : copy.trial}
    </Link>
  );
  /// 主按钮在样片和例子后面再出现一次，旁边一句话说清不要钱（已经有账号的人不用再听）
  const trialAgain = (
    <p className="show-again">
      {trial}
      {accountEmail ? null : <span>{fillGrowth(show.trialNote, free)}</span>}
    </p>
  );
  const shot = (item: (typeof sample.shots)[number]) => (
    <li key={item.time}>
      <span>{item.time}</span>
      <p>{item.action}</p>
      <p data-spoken={item.line !== null}>{item.line ? quoted(locale, item.line) : sample.noLine}</p>
    </li>
  );

  return (
    <div className="showroom min-h-screen">
      <header className="show-nav">
        <Link href={publicHref(address, "/")} aria-label={copy.home} className="show-home">
          <Logo height={24} />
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
          <Link href={account.href} className="show-nav-link" data-filled="true">
            {account.label}
          </Link>
        </div>
        {/* 放在顶栏里：读屏把它算在页眉这一块 */}
        <ShowReach>
          <Link href={publicHref(address, "/")} aria-label={copy.home} className="show-home">
            <Logo height={22} />
          </Link>
          <Link href={account.href} className="show-nav-link">
            {account.label}
          </Link>
          {trial}
        </ShowReach>
      </header>

      <main>
        <section className="show-hero" aria-labelledby="hero-title">
          <div className="show-hero-copy">
            <h1 id="hero-title" className="show-title">
              {show.heroTitle}
            </h1>
            <p className="show-lead">{show.heroLead}</p>
            <div className="show-cta-row">
              {trial}
              <Link href="#samples" className="show-button">
                {show.ctaSamples}
              </Link>
            </div>
            <p className="show-hero-note">{show.heroNote}</p>
          </div>
          <HeroDesk alt={show.heroAlt} note={show.sceneLabel} season={torontoSeason()} />
        </section>

        <section id="samples" className="show-section show-samples" aria-labelledby="samples-title">
          <div className="show-words">
            <h2 id="samples-title" className="show-section-title">
              {show.samplesTitle}
            </h2>
            <p>{show.samplesBody}</p>
          </div>
          <ul className="show-films">
            {LANDING_PROOF_VIDEOS.map(({ kind, film }) => (
              <li key={kind}>
                <div className="show-frame">
                  <ShowFilm film={film} label={show.samples[kind].title} play={show.play} />
                  <AiGeneratedLabel compact />
                </div>
                <h3 className="show-caption">{show.samples[kind].title}</h3>
                <p>{show.samples[kind].body}</p>
              </li>
            ))}
          </ul>
          {trialAgain}
        </section>

        <section id="how" className="show-section" aria-labelledby="how-title">
          <div className="show-words">
            <h2 id="how-title" className="show-section-title">
              {show.exampleTitle}
            </h2>
            <p>{show.exampleBody}</p>
          </div>
          <div className="show-sheet show-example" data-testid="landing-script-sample">
            <ol>
              <li data-stage="photos">
                <h3 className="show-item-title">{show.stages.photos.title}</h3>
                <div className="show-prints">
                  {LANDING_SCRIPT_SAMPLE.productImages.map((url, index) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={url} src={url} alt={sample.inputAlts[index]} width={320} height={480} loading="lazy" />
                  ))}
                  <AiGeneratedLabel compact />
                </div>
                <p>{show.stages.photos.body}</p>
              </li>
              <li data-stage="words">
                <h3 className="show-item-title">{show.stages.words.title}</h3>
                <blockquote>{quoted(locale, show.stages.words.typed)}</blockquote>
                <p>{show.stages.words.body}</p>
              </li>
              <li data-stage="script">
                <h3 className="show-item-title">{show.stages.script.title}</h3>
                <p>{sample.meta}</p>
                <ol className="show-script">{sample.shots.slice(0, SHOTS_SHOWN).map(shot)}</ol>
                <details>
                  <summary>{fillGrowth(sample.allShots, { n: sample.shots.length })}</summary>
                  <ol className="show-script" start={SHOTS_SHOWN + 1}>
                    {sample.shots.slice(SHOTS_SHOWN).map(shot)}
            </ol>
              </details>
              <p>{show.stages.script.body}</p>
            </li>
            <li data-stage="frame">
              <h3 className="show-item-title">{show.stages.frame.title}</h3>
              <div className="show-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={LANDING_SCRIPT_SAMPLE.openingFrame} alt={sample.frameAlt} width={540} height={960} loading="lazy" />
                <AiGeneratedLabel compact />
              </div>
              <p>{show.stages.frame.body}</p>
            </li>
            <li data-stage="film">
              <h3 className="show-item-title">{show.stages.film.title}</h3>
              <div className="show-frame">
                <ShowFilm film={LANDING_SCRIPT_SAMPLE.film[locale]} label={show.stages.film.title} play={show.play} />
                <AiGeneratedLabel compact />
              </div>
              <p>{show.stages.film.body}</p>
            </li>
            </ol>
            <p>{sample.filmNote}</p>
          </div>
          {trialAgain}
        </section>

        <section className="show-section show-split" aria-labelledby="cost-title">
          <h2 id="cost-title" className="show-section-title">
            {show.costTitle}
          </h2>
          <dl className="show-sheet show-prices">
            {(["free", "team"] as const).map((key) => (
              <div key={key}>
                <dt>{fillGrowth(show.cost[key].name, free)}</dt>
                <dd>{show.cost[key].price}</dd>
                <dd>
                  {fillGrowth(show.cost[key].body, free)}
                  {key === "team" ? (
                    <>
                      {" "}
                      <Link href="#pilot-apply" className="show-link">
                        {growth.pilotForm.submit}
                      </Link>
                    </>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="show-section show-split" aria-labelledby="trust-title">
          <h2 id="trust-title" className="show-section-title">
            {show.trustTitle}
          </h2>
          <ul className="show-facts">
            {show.trust.map((item) => (
              <li key={item.title}>
                <h3 className="show-item-title">{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="pilot-apply" className="show-section show-split" aria-labelledby="pilot-apply-title">
          <h2 id="pilot-apply-title" className="show-section-title">
            {show.contactTitle}
          </h2>
          <div className="show-contact">
            <p>{show.contactBody}</p>
            {fallbackEmail ? (
              <p>
                {writeBefore}
                <a href={`mailto:${fallbackEmail}`} className="show-link">
                  {fallbackEmail}
                </a>
                {writeAfter}
                {affiliate ? <span>{affiliate}</span> : null}
              </p>
            ) : null}
            <PilotInvite
              locale={locale}
              fallbackEmail={fallbackEmail}
              accountEmail={accountEmail}
              privacyHref={publicHref(address, "/privacy")}
              startOpen={pilotOpen}
            />
          </div>
        </section>
      </main>

      <footer className="show-foot">
        <div>
          <p>{copy.footerOrigin}</p>
          <p>{copy.footerAi}</p>
        </div>
        <nav aria-label={copy.footerNav}>
          <Link href={publicHref(address, "/privacy")}>{copy.privacy}</Link>
          <Link href={publicHref(address, "/terms")}>{copy.terms}</Link>
          {fallbackEmail ? <a href={`mailto:${fallbackEmail}`}>{copy.contact}</a> : null}
          <LanguageSwitcher variant="inline" className="w-auto border-0 bg-transparent px-0 hover:bg-transparent hover:underline" />
        </nav>
        <p>© {new Date().getFullYear()} Aivora</p>
      </footer>
    </div>
  );
}
