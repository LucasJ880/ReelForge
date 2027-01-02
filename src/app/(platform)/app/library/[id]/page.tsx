import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Music, Send } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { AiGeneratedLabel } from "@/components/compliance/ai-generated-label";
import { LocalTime } from "@/components/exchange/local-time";
import { StatusTick } from "@/components/exchange/status-tick";
import { Tag } from "@/components/exchange/tag";
import { finishingSummary, type FinishingBrand } from "@/components/finishing/finishing-value";
import { BackToLibrary } from "@/components/library/back-to-library";
import { CancelVideoButton } from "@/components/library/cancel-video-button";
import { ChangeForm } from "@/components/library/change-form";
import { DatedSubtitleDownload, DatedVideoDownload } from "@/components/library/dated-downloads";
import { FilmFold } from "@/components/library/film-fold";
import { FilmPlayer } from "@/components/library/film-player";
import { FilmCancelled, FilmProblem } from "@/components/library/film-problem";
import { FILM_TITLE_ID, FilmStatus } from "@/components/library/film-status";
import { FilmWaiting } from "@/components/library/film-waiting";
import { MakeAnotherForm } from "@/components/library/make-another-form";
import { MakingProcessTimeline } from "@/components/library/making-process-timeline";
import { PageFollower } from "@/components/library/page-follower";
import { AiLabelNote, PostVideoPanel } from "@/components/library/post-video-panel";
import { ReportContentButton } from "@/components/library/report-content-button";
import { SegmentRedoPanel } from "@/components/library/segment-redo-panel";
import { ShareVideoButton } from "@/components/library/share-video-button";
import { CheckProgressButton, RetryVideoButton } from "@/components/library/video-actions";
import { VideoFeedbackPanel } from "@/components/library/video-feedback-panel";
import { Button } from "@/components/ui/button";
import { DOUYIN_KIT_COPY } from "@/i18n/douyin-kit-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { filmCreditText, filmProblemText, getFilmPageCopy } from "@/i18n/film-page-copy";
import { plural, sentenceGap, sentences } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";
import { libraryRowState } from "@/lib/exchange/state-vocab";
import { concurrentWaitCount } from "@/lib/library/concurrent-wait";
import { firstSentence } from "@/lib/library/display-title";
import { libraryGroupName } from "@/lib/library/group-rows";
import { buildFilmPost } from "@/lib/library/post-text";
import { loadProductionCounts, loadTightFilmingAllowance, loadVideoQuota } from "@/lib/services/exchange-readings";
import { isQuotaExemptSession } from "@/lib/services/quota-service";
import { getUnifiedLibraryItem, loadShopName } from "@/lib/services/unified-library-service";
import { getVideoFeedback } from "@/lib/services/video-feedback-service";
import { filmEmailsEnabledFor } from "@/lib/services/video-notification-service";
import { listShopBrands } from "@/lib/services/workspace-brand-package-service";
import { spokenText } from "@/lib/video-generation/burned-text";
import { filmFileName } from "@/lib/video-generation/film-file-name";
import { SEGMENT_REDO_NOTE_MAX } from "@/lib/video-generation/segment-redo";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/// 标签页的标题和页面要的是同一条片：一次打开只查一遍
const loadFilm = cache((userId: string, id: string) => getUnifiedLibraryItem(userId, id));

/** 标签页写这条片现在怎么样了、叫什么（「做好了 · 粗陶马克杯」）：开着几条分得清，状态变了标题跟着变。 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [session, { id }, locale] = await Promise.all([getServerSession(authOptions), params, getServerLocale()]);
  const item = session?.user?.id ? await loadFilm(session.user.id, id) : null;
  const copy = getPlatformCopy(locale);
  return { title: item ? `${copy.library.statuses[item.status]} · ${libraryGroupName(item)} · Aivora` : copy.notFound.meta };
}

/// 片子占多宽（电脑上这一栏就这么宽，旁边的字紧跟着它）：高度留给标题以下的那一屏，宽度照片子自己的比例算。
/// 手机上竖片占屏高的一半多一点：标题折到三行，下载、分享也还在第一屏里。横着拿的手机屏很矮：片子占满屏高，字在右边。
const FILM_SHAPE: Record<string, { size: string; ratio: string }> = {
  "16:9": {
    size: "[--film-hand:100%] [--film-desk:min(44rem,calc((100svh-15rem)*16/9))] squat:[--film-desk:min(50vw,calc((100svh-2rem)*16/9))]",
    ratio: "aspect-video",
  },
  "1:1": {
    size: "[--film-hand:min(100%,54svh)] [--film-desk:clamp(14rem,calc(100svh-15rem),36rem)] squat:[--film-desk:calc(100svh-2rem)]",
    ratio: "aspect-square",
  },
};
const FILM_VERTICAL = {
  size: "[--film-hand:min(100%,calc(54svh*9/16))] [--film-desk:clamp(12rem,calc((100svh-15rem)*9/16),29rem)] squat:[--film-desk:calc((100svh-2rem)*9/16)]",
  ratio: "aspect-[9/16]",
};

/**
 * 一条视频的页面，照人接下来要做的事排：
 * 做好了 —— 片子和「拿去用」（下载、分享、发布文案）并排，下面问一句怎么样，再往下是三条路（换字幕、重拍、再做一条），最后是折着的详细信息。
 * 正在做 —— 开场画面摆在片子将来的位置；没做成、取消了 —— 一句怎么回事、一颗按钮。
 * 服务端会拒绝的动作不出现在这里。
 */
export default async function PlatformLibraryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const { id } = await params;
  if (!session?.user?.id) redirect(`/login?from=/app/library/${id}`);
  /// 图文帖没有视频详情页；老链接一律送回成品库，不 404。
  if (id.startsWith("post-")) redirect("/app/library");
  const userId = session.user.id;
  const item = await loadFilm(session.user.id, id);
  if (!item) notFound();
  const locale = await getServerLocale();
  const copy = getPlatformCopy(locale).library;
  const film = getFilmPageCopy(locale);
  const more = getLibraryCopy(locale);
  const text = more.video;
  const supportEmail = contactEmail();
  const name = libraryGroupName(item);
  /// 这一页的大标题写完整的第一句，折行，不截；截短的那个名字只用在卡片、标签页和文件名上
  const heading = item.product?.name ?? firstSentence(item.title);
  const canAct = Boolean(item.briefId) && !item.isShowcase;
  const making = item.status === "planning" || item.status === "generating" || item.status === "assembling" ? item.status : null;
  /// 正在换新的一版（字幕、落款）时旧成片照样能看能发
  const finished = item.status === "ready" || item.restitchInFlight;
  const ready = finished && Boolean(item.videoUrl);
  const waiting = making !== null && !item.videoUrl;
  /// 取消服务一次只动正在进行的那一件：整条还在做 → 取消这条；成片已经有了 → 停掉重拍，或停掉正在合成的新一版
  const cancelCopy = item.canCancel
    ? copy.cancelFilm
    : canAct && item.redoInFlight
      ? copy.cancelRedo
      : canAct && item.restitchInFlight
        ? copy.cancelRestitch
        : null;
  const cancel = cancelCopy ? (
    <CancelVideoButton
      orderId={item.id}
      tone={cancelCopy === copy.cancelRestitch ? "default" : "danger"}
      copy={{ ...cancelCopy, done: copy.cancelDone, failed: copy.cancelFailed }}
    />
  ) : null;
  const canMakeAnother = canAct && item.source === "order" && finished;
  const canRate = canAct && ready;
  const canChange = Boolean(canAct && item.briefId && item.videoUrl && item.restitchDefaults);
  const canRedo = Boolean(canAct && item.briefId && item.segments.some((segment) => segment.canRedo));
  const showsRedo = Boolean(canAct && item.briefId && item.segments.some((segment) => segment.canRedo || segment.redo !== "none"));
  const redoFailed = item.segments.find((segment) => segment.redo === "failed") ?? null;
  const wholeFilm = item.segments.length === 1;
  /// 在这一栏里订的改动（换字幕、落款）正在合成。重拍出来的新画面最后也要合成一遍：那是另一栏的事，不算在这里
  const changing = item.restitchInFlight && !item.redoInFlight;

  const [generating, emailed, filmingLeft, videosUsedUp, feedback, brands, shopName] = await Promise.all([
    /// 只在这条正在生成时才查「同时在生成几条」（与壳层同一个读数）
    item.status === "generating" && !item.isShowcase ? loadProductionCounts(userId).then((counts) => counts.generating) : null,
    /// 「做好了会发邮件」只对真收得到的账号说
    making !== null && filmEmailsEnabledFor({ id: userId, email: session.user.email ?? null }),
    /// 重拍和新片用的是同一份总量：它比这个月还能做的新片更紧的时候，按下去之前先说还剩几次（宽裕时不说：
    /// 旁边的侧栏写着「还剩 3 条」，这里再写一个更大的数只会叫人糊涂）。内部账号不限量；查不到就不说，不挡这一页
    showsRedo && !isQuotaExemptSession(session) ? loadTightFilmingAllowance(userId).catch(() => null) : null,
    /// 和创作页「用完了」同一个判断；查不到就当还有，创作页自己会再说一遍
    canMakeAnother && !isQuotaExemptSession(session)
      ? loadVideoQuota(userId).then((quota) => (quota.limit > 0 && quota.used >= quota.limit) || quota.filmingUsedUp).catch(() => false)
      : false,
    /// 评价读不到（表还没建、库抖动）不挡这一页
    canRate && item.briefId ? getVideoFeedback(item.briefId).catch(() => null) : null,
    /// 落款、发布文案里的店名只用商家自己存的品牌；读不到就不预填
    ready && canAct ? listShopBrands(userId).catch(() => []) : [],
    canChange ? loadShopName(userId).catch(() => "") : "",
  ]);
  const concurrent = concurrentWaitCount({ status: item.status, generating });
  const redoLeft = filmingLeft === null
    ? null
    : filmingLeft > 0
      ? plural(locale, filmingLeft, copy.redoLeft)
      : CUSTOMER_ERROR_COPY[locale].FILMING_LIMIT_REACHED;
  const finishingBrands: FinishingBrand[] = brands.map((brand) => ({
    id: brand.id,
    name: brand.name,
    brandName: brand.brandName,
    cta: brand.closingLine ?? "",
    logoUrl: brand.logo?.url ?? null,
    logoAssetId: brand.logo?.assetId ?? null,
    isDefault: brand.isDefault,
  }));

  /// 抖音的发布包要中文标题和话题、角标成片：只在中文界面里给，而且是中文片，或者当初就是给抖音做的片
  const canPost = canMakeAnother && ready;
  const madeForDouyin = locale === "zh-CN" && item.targetPlatform === "douyin";
  const offerDouyinKit = canPost && locale === "zh-CN" && (madeForDouyin || item.speech.language === "zh-CN");
  /// 片尾已经写了谁家的，文案就跟着片子写；没写片尾的用店里存的那个
  const signature = item.signoff?.enabled ? { brandName: item.signoff.brandName, cta: item.signoff.cta ?? null } : brands[0] ? { brandName: brands[0].brandName, cta: brands[0].closingLine } : null;
  const post = canPost && !madeForDouyin
    ? buildFilmPost({
        ...item.speech,
        brandName: signature?.brandName ?? null,
        cta: signature?.cta ?? null,
        productName: item.product?.name ?? null,
        description: item.description,
      })
    : null;
  const postText = post ? [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n") : "";
  const lines = item.speech.lines.map((line) => spokenText(line, item.speech.language));
  /// 存进手机、转给别人时靠名字认是哪一条：商品、语言、片长；哪天做的由浏览器按商家的时区接在后面（useFileName）。
  /// 和成品库那一格下载下来的是同一个名字
  const file = {
    fileStem: item.durationSec
      ? filmFileName({ title: name, brandName: item.signoff?.brandName, durationSec: item.durationSec, language: item.speech.language })
      : `aivora-video-${item.id}`,
    madeAt: item.madeAt.toISOString(),
  };
  const filmShape = FILM_SHAPE[item.aspectRatio ?? ""] ?? FILM_VERTICAL;
  const vertical = filmShape === FILM_VERTICAL;
  const hasFullBrief = !item.isShowcase && item.description.replace(/\s+/gu, " ").trim() !== name;

  /// 页面开着的时候换了样子要说的那句话；`state` 变了才说
  const state = waiting ? `making:${making}` : item.videoUrl ? `video:${item.videoUrl}` : item.status;
  const failure = item.status === "failed" && item.failureCause
    ? { cause: item.failureCause, retryBlocked: item.retryBlocked, creditReturned: item.creditReturned, at: item.endedAt }
    : null;
  const say = waiting
    ? making === "assembling" ? sentences(locale, film.waiting.finishing, copy.waitingAssembling) : film.waiting.making
    : item.status === "ready"
      ? text.became.ready
      : failure
        ? sentences(locale, text.became.failed, filmProblemText(locale, failure).happened, filmCreditText(locale, failure))
        : item.status === "cancelled"
          ? text.became.cancelled
          : "";

  const problem = failure ? (
    <FilmProblem videoId={item.id} briefId={canAct ? item.briefId : null} {...failure} contactEmail={supportEmail} locale={locale} />
  ) : null;

  const gap = sentenceGap(locale);
  /// 标题下面那一处：这条片身上正在发生、或者刚发生的事（新的一版在做、上次改动没成、重拍没成）
  const notice = item.videoUrl && item.restitchInFlight ? (
    <p role="status" className="flex items-start gap-2 text-pretty text-body text-accent" data-testid="reassembling-notice">
      <span className="x-live mt-2 shrink-0" aria-hidden />
      {copy.restitchInFlight}
    </p>
  ) : item.videoUrl && canAct && item.redoInFlight ? (
    <p role="status" className="flex items-start gap-2 text-pretty text-body text-accent" data-testid="refilming-notice">
      <span className="x-live mt-2 shrink-0" aria-hidden />
      {copy.redoInFlight}
    </p>
  ) : item.changeFailed ? (
    <p role="status" className="text-pretty text-body text-danger" data-testid="change-failed-notice">
      {copy.changeFailed}{gap}
      <a href="#change" className="text-accent underline underline-offset-4">{copy.restitchTitle}</a>
    </p>
  ) : redoFailed && canRedo ? (
    <p role="status" className="text-pretty text-body text-danger" data-testid="redo-failed-notice">
      {sentences(locale, redoFailed.redoCause && film.problem.remakeHappened[redoFailed.redoCause], copy.redoFailed)}{gap}
      <a href="#again" className="text-accent underline underline-offset-4">{copy.redoRetry}</a>
    </p>
  ) : null;

  return (
    <div className="x-stack min-w-0">
      <PageFollower watching={making !== null || item.restitchInFlight || item.redoInFlight} intervalMs={item.restitchInFlight ? 6_000 : 15_000} />
      <FilmStatus state={state} say={say} />
      <header className="flex min-w-0 flex-col gap-2">
        {/* 手机上底部的「成品库」就是回去的路，不再占一行把片子往下推 */}
        <div className="max-md:hidden squat:hidden"><BackToLibrary label={copy.back} /></div>
        <h1 id={FILM_TITLE_ID} tabIndex={-1} className="line-clamp-2 max-w-[44rem] text-balance text-title font-semibold outline-none squat:line-clamp-1 squat:max-w-none" title={heading}>{heading}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta tabular-nums text-muted-foreground" data-testid="library-detail-meta">
          <StatusTick entity="item" state={libraryRowState(item.status)} locale={locale} />
          {item.isShowcase ? <Tag title={copy.showcaseHint}>{copy.showcaseBadge}</Tag> : null}
          {item.durationSec ? <span>{copy.seconds.replace("{n}", String(item.durationSec))}</span> : null}
          {item.speech.lines.length > 0 ? <span>{more.languages[item.speech.language].name}</span> : null}
          <LocalTime iso={item.madeAt.toISOString()} locale={locale} variant="date" />
          {/* AI 生成的标注写在这一行，不压在画面上：压在画面上的那一枚下载下来就没有了，反倒叫人问文件里有没有 */}
          {item.videoUrl ? <AiGeneratedLabel className="bg-transparent p-0 font-normal" /> : null}
        </p>
        {notice}
        {notice && cancel ? <div>{cancel}</div> : null}
      </header>

      {item.videoUrl ? (
        <section
          id="film"
          tabIndex={-1}
          aria-label={copy.view}
          className={cn("grid min-w-0 scroll-mt-6 outline-none gap-x-14 gap-y-5 beside:grid-cols-[minmax(0,var(--film-desk))_minmax(0,34rem)]", filmShape.size)}
        >
          {/* 只有一列时（手机、竖着的平板）这一层不算数（contents）：片子、拿去用的那几样、评价，照这个顺序往下排 */}
          <div className="contents min-w-0 flex-col gap-4 beside:flex">
            <div className={cn("relative w-(--film-hand) max-w-full justify-self-center overflow-hidden rounded-(--radius-lg) bg-active beside:w-full", filmShape.ratio)} data-testid="library-player">
              {/* 带 key：成片地址一换就是一台新的播放器，不沿用浏览器里那条旧的 */}
              <FilmPlayer key={item.videoUrl} src={item.videoUrl} poster={item.thumbnailUrl ?? undefined} title={heading} playLabel={text.play} fallback={copy.cannotPlay} />
            </div>
            {canRate && item.briefId ? (
              <div className="order-last beside:order-none">
                <VideoFeedbackPanel
                  briefId={item.briefId}
                  initial={feedback}
                  copy={copy.feedback}
                  /// 不满意之后按原因指到这一页上真能做的那一栏（做不了的不出现）
                  nextTargets={{ restitch: canChange ? "#change" : null, redo_segment: canRedo ? "#again" : null, make_another: canMakeAnother ? "#another" : null }}
                />
              </div>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-6" data-testid="film-use">
            <div className="flex flex-col gap-3">
              {canAct ? (
                <p className="order-last max-w-[64ch] text-pretty text-body text-muted-foreground beside:order-none" data-testid="film-check">
                  {sentences(locale, text.check, canRedo && wholeFilm && text.checkRemake)}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2" data-testid="film-delivery">
                <ShareVideoButton
                  videoUrl={item.videoUrl}
                  {...file}
                  copy={film.share}
                  download={<DatedVideoDownload videoUrl={item.videoUrl} {...file} label={copy.download} variant="outline" />}
                  downloadInstead={<DatedVideoDownload videoUrl={item.videoUrl} {...file} label={copy.download} />}
                />
              </div>
            </div>
            {/* 失败了但还留着能放的片：片子照样在，说明和下一步放旁边 */}
            {problem}
            {post ? <PostVideoPanel text={postText} language={item.speech.language} title={text.postTitle} copy={film.post} /> : null}
            {canPost && !madeForDouyin ? (
              <div className="flex flex-col gap-1">
                <AiLabelNote copy={film.post} how={text.labelHow} />
                {item.aiLabelInFile ? <p className="max-w-[64ch] text-pretty text-meta text-muted-foreground" data-testid="ai-label-in-file">{text.labelInFile}</p> : null}
              </div>
            ) : null}
            {/* 抖音发布包：带「AI生成」角标的成片 + 封面 + 标题正文话题 + 发布登记 */}
            {offerDouyinKit ? (
              <div className="flex flex-col items-start gap-2" data-testid="douyin-kit-entry">
                <h2 className="text-subhead font-semibold">{DOUYIN_KIT_COPY.entry.title}</h2>
                <p className="text-pretty text-body text-muted-foreground">{DOUYIN_KIT_COPY.entry.hint}</p>
                <Button render={<Link href={`/app/library/${item.id}/douyin`} />} variant="outline">
                  <Send aria-hidden />
                  {DOUYIN_KIT_COPY.entry.action}
                </Button>
              </div>
            ) : null}
            {/* 授权配乐（CC BY）的署名跟着交付走，发布时照抄即可 */}
            {item.bgmAttribution ? (
              <p className="flex max-w-[64ch] items-start gap-2 text-meta text-muted-foreground" data-testid="bgm-attribution">
                <Music className="mt-0.5 size-3.5 shrink-0 text-tertiary" aria-hidden />
                <span className="min-w-0">
                  <span className="mr-2 font-medium">{copy.musicCredit}</span>
                  <span className="break-words">{item.bgmAttribution}</span>
                </span>
              </p>
            ) : null}
            {/* 老的多段片：成片有了，但里面有段没做成，还能补 */}
            {canAct && item.briefId && item.status === "ready" && item.canRetry ? (
              <RetryVideoButton briefId={item.briefId} contactEmail={supportEmail} variant="outline" />
            ) : null}
          </div>
        </section>
      ) : waiting ? (
        <FilmWaiting
          stage={making}
          title={name}
          frameUrl={item.frameUrl}
          aspectRatio={item.aspectRatio}
          progress={item.progress}
          elapsedMinutes={item.elapsedMinutes}
          waitingMinutes={item.waitingMinutes}
          concurrent={concurrent}
          followState={item.followState}
          emailed={emailed}
          lines={lines}
          linesLanguage={item.speech.language}
          locale={locale}
          cancel={cancel}
          /// 「问一下进度」问的是出片那一步，等得比平时久了才摆
          check={canAct && item.briefId && item.waitingMinutes !== null ? <CheckProgressButton briefId={item.briefId} /> : null}
        />
      ) : problem ? (
        problem
      ) : item.status === "cancelled" ? (
        <FilmCancelled videoId={item.id} creditReturned={item.creditReturned} at={item.endedAt} contactEmail={supportEmail} locale={locale} />
      ) : (
        <p className="text-body text-muted-foreground">{copy.processing}</p>
      )}

      <div className="border-t border-border empty:hidden">
          {canChange && item.briefId && item.videoUrl && item.restitchDefaults ? (
            <FilmFold id="change" title={copy.restitchTitle} note={text.ways.changeCost} open={changing}>
              <div className="flex flex-col gap-4">
                <p className="max-w-2xl text-pretty text-body text-muted-foreground">
                  {sentences(locale, copy.restitchHint, item.brandedVideoUrl && copy.restitchRepackageHint)}
                </p>
                <ChangeForm
                  briefId={item.briefId}
                  locale={locale}
                  defaults={item.restitchDefaults}
                  spokenLanguage={item.speech.language}
                  brands={finishingBrands}
                  shopName={shopName}
                  aiLabelInFile={item.aiLabelInFile}
                  picture={item.frameUrl}
                  aspectRatio={item.aspectRatio === "16:9" || item.aspectRatio === "1:1" ? item.aspectRatio : "9:16"}
                  firstLine={item.speech.lines[0] ?? null}
                  videoUrl={item.videoUrl}
                  updating={changing}
                  remakingNote={item.redoInFlight ? copy.redoInFlightHint : null}
                  changeFailed={item.changeFailed}
                  copy={{
                    submit: copy.restitchSubmit,
                    submitting: copy.restitchSubmitting,
                    updating: copy.restitchUpdating,
                    started: copy.restitchStarted,
                    done: copy.restitchDone,
                    watch: copy.restitchWatch,
                    failed: copy.restitchFailed,
                    changeFailed: copy.changeFailed,
                    nothingChanged: text.ways.nothingChanged,
                  }}
                />
              </div>
            </FilmFold>
          ) : null}
          {showsRedo && item.briefId ? (
            <FilmFold id="again" title={wholeFilm ? copy.redoWholeTitle : copy.redoTitle} note={text.ways.againCost} open={item.redoInFlight || redoFailed !== null}>
              <SegmentRedoPanel
                videoId={item.id}
                briefId={item.briefId}
                segments={item.segments}
                redoInFlight={item.redoInFlight}
                left={redoLeft}
                exhausted={filmingLeft === 0}
                noteMax={SEGMENT_REDO_NOTE_MAX}
                contactEmail={supportEmail}
                copy={{
                  /// 整条片一次生成的只有一段：说「整条重拍」
                  hint: wholeFilm ? copy.redoWholeHint : copy.redoHint,
                  segmentLabel: wholeFilm ? copy.redoWholeLabel : copy.redoSegmentLabel,
                  seconds: copy.seconds,
                  pick: wholeFilm ? copy.redoWholePick : copy.redoPick,
                  noteLabel: copy.redoNoteLabel,
                  notePlaceholder: copy.redoNotePlaceholder,
                  submit: copy.redoSubmit,
                  submitting: copy.redoSubmitting,
                  started: copy.redoStarted,
                  back: copy.redoBack,
                  running: copy.redoRunning,
                  adopting: copy.redoAdopting,
                  failed: copy.redoFailed,
                  cancelled: copy.redoCancelled,
                  retry: copy.redoRetry,
                  retrying: copy.redoRetrying,
                  rewrite: copy.redoRewrite,
                  contact: copy.redoContact,
                  inFlightHint: copy.redoInFlightHint,
                  submitFailed: copy.redoSubmitFailed,
                }}
              />
            </FilmFold>
          ) : null}
          {canMakeAnother ? (
            <FilmFold id="another" title={text.ways.another} note={text.ways.anotherCost}>
              <MakeAnotherForm videoId={item.id} language={item.speech.language} videosLeft={!videosUsedUp} locale={locale} copy={text.ways} languages={more.languages} />
            </FilmFold>
          ) : null}

      {/* 最底下，折着：写了什么、说了什么、文件里带着什么、哪天做的、编号；没做成和取消的还有做到了哪一步 */}
      {item.isShowcase || waiting ? null : (
          <FilmFold id="details" title={text.details.title}>
            <dl className="flex max-w-2xl flex-col gap-5 text-body" data-testid="library-brief">
              {hasFullBrief ? (
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{copy.detailBrief}</dt>
                  <dd className="mt-1 whitespace-pre-wrap text-pretty">{item.description}</dd>
                </div>
              ) : null}
              {lines.length > 0 ? (
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{text.details.lines}</dt>
                  <dd className="mt-1">
                    <ol lang={item.speech.language} className="flex list-decimal flex-col gap-1 pl-5">
                      {lines.map((line, index) => <li key={index} className="text-pretty">{line}</li>)}
                    </ol>
                  </dd>
                </div>
              ) : null}
              {ready && item.restitchDefaults ? (
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{text.details.carries}</dt>
                  <dd className="mt-1">
                    {finishingSummary(
                      {
                        captionsEnabled: item.restitchDefaults.captions.enabled,
                        captionStyle: item.restitchDefaults.captions.style,
                        captionPosition: item.restitchDefaults.captions.position,
                        cornerLogo: item.restitchDefaults.cornerLogo,
                        signoffEnabled: Boolean(item.restitchDefaults.signoff?.enabled),
                        signoffBrand: item.restitchDefaults.signoff?.brandName ?? "",
                        signoffCta: item.restitchDefaults.signoff?.cta ?? "",
                        signoffLogo: Boolean(item.restitchDefaults.signoff?.logo),
                        aiLabel: item.aiLabelInFile,
                        platform: null,
                      },
                      { hasLogo: true, vertical },
                      locale,
                    )}
                  </dd>
                </div>
              ) : null}
              {ready ? null : (
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{text.details.steps}</dt>
                  <dd className="mt-2"><MakingProcessTimeline steps={item.makingProcess} locale={locale} /></dd>
                </div>
              )}
              <div className="flex flex-wrap gap-x-10 gap-y-3">
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{text.details.made}</dt>
                  <dd className="mt-1 tabular-nums"><LocalTime iso={item.madeAt.toISOString()} locale={locale} variant="datetime" /></dd>
                </div>
                <div>
                  <dt className="text-meta font-medium text-muted-foreground">{film.problem.idLabel}</dt>
                  <dd className="mt-1 select-all break-all">{item.id}</dd>
                </div>
              </div>
            </dl>
            {item.subtitleFileUrl || (canAct && item.briefId && item.videoUrl) ? (
              <div className="-ml-3 mt-4 flex flex-wrap gap-2" data-testid="library-report">
                {item.subtitleFileUrl ? <DatedSubtitleDownload subtitleFileUrl={item.subtitleFileUrl} {...file} label={copy.downloadSubtitles} /> : null}
                {/* 举报是合规入口，不是做片流程里的一步；没有片子就没有可举报的 */}
                {canAct && item.briefId && item.videoUrl ? <ReportContentButton briefId={item.briefId} /> : null}
              </div>
            ) : null}
          </FilmFold>
      )}
      </div>
    </div>
  );
}
