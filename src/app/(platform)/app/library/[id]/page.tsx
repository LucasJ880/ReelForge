import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, ChevronRight, CopyPlus, Languages, Music, Send } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { getUnifiedLibraryItem } from "@/lib/services/unified-library-service";
import { Button } from "@/components/ui/button";
import { CheckProgressButton, RetryVideoButton } from "@/components/library/video-actions";
import { RestitchForm } from "@/components/library/restitch-form";
import { SegmentRedoPanel } from "@/components/library/segment-redo-panel";
import { SEGMENT_REDO_NOTE_MAX } from "@/lib/video-generation/segment-redo";
import { CancelVideoButton } from "@/components/library/cancel-video-button";
import { AiGeneratedLabel } from "@/components/compliance/ai-generated-label";
import { ReportContentButton } from "@/components/library/report-content-button";
import { VideoFeedbackPanel } from "@/components/library/video-feedback-panel";
import { getVideoFeedback } from "@/lib/services/video-feedback-service";
import { filmEmailsEnabledFor } from "@/lib/services/video-notification-service";
import { listWorkspaceBrandPackagesForUser } from "@/lib/services/workspace-brand-package-service";
import { VideoDownloadLink } from "@/components/library/video-download-link";
import { ShareVideoButton } from "@/components/library/share-video-button";
import { SubtitleDownloadLink } from "@/components/library/subtitle-download-link";
import { PostVideoPanel } from "@/components/library/post-video-panel";
import { FilmWaiting } from "@/components/library/film-waiting";
import { FilmCancelled, FilmProblem } from "@/components/library/film-problem";
import { MakingProcessTimeline } from "@/components/library/making-process-timeline";
import { LocalTime } from "@/components/exchange/local-time";
import { MonoTag } from "@/components/exchange/mono-tag";
import { QuoteHeader } from "@/components/exchange/quote-header";
import { StatusTick } from "@/components/exchange/status-tick";
import { ProcessingRefresher } from "@/components/library/processing-refresher";
import { libraryGroupName } from "@/lib/library/group-rows";
import { otherLanguageHref, otherOfficialLanguages } from "@/lib/library/other-languages";
import { buildFilmPost } from "@/lib/library/post-text";
import { filmFileName } from "@/lib/video-generation/film-file-name";
import { DOUYIN_KIT_COPY } from "@/i18n/douyin-kit-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { plural } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";
import { libraryRowState } from "@/lib/exchange/state-vocab";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { concurrentWaitCount } from "@/lib/library/concurrent-wait";
import { loadProductionCounts, loadTightFilmingAllowance } from "@/lib/services/exchange-readings";
import { isQuotaExemptSession } from "@/lib/services/quota-service";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/// 标签页的标题和页面要的是同一条片：一次打开只查一遍
const loadFilm = cache((userId: string, id: string) => getUnifiedLibraryItem(userId, id));

/** 标签页写这条片的名字：同时开着几条时分得清；打开不存在的片，就说没找到 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [session, { id }, locale] = await Promise.all([getServerSession(authOptions), params, getServerLocale()]);
  const item = session?.user?.id ? await loadFilm(session.user.id, id) : null;
  return { title: item ? `${libraryGroupName(item)} · Aivora` : getPlatformCopy(locale).notFound.meta };
}

/**
 * 一条片子的页面：舞台那一格说它现在怎么样——在做、做好了、没做成、取消了，各有自己的一块；
 * 旁边（手机上是下面）是这时能做的事。服务端会拒绝的动作不出现在这里。
 */
export default async function PlatformLibraryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const { id } = await params;
  if (!session?.user?.id) redirect(`/login?from=/app/library/${id}`);
  /// 图文帖没有视频详情页；老链接/直达 URL 一律送回成品库（它的家「本周内容」2026-11-16 删了），不 404。
  if (id.startsWith("post-")) redirect("/app/library");
  const item = await loadFilm(session.user.id, id);
  if (!item) notFound();
  const locale = await getServerLocale();
  const copy = getPlatformCopy(locale).library;
  const film = getFilmPageCopy(locale);
  const supportEmail = contactEmail();
  const canAct = Boolean(item.briefId) && !item.isShowcase;
  const making = item.status === "planning" || item.status === "generating" || item.status === "assembling" ? item.status : null;
  /// 正在换新的一版（字幕、落款）时旧成片照样能看能发：旁边的东西不跟着收起来，页面不在商家手底下变短
  const finished = item.status === "ready" || item.restitchInFlight;
  const ready = finished && Boolean(item.videoUrl);
  /// 取消服务一次只动正在进行的那一件：整条还在做 → 取消这条；成片已经有了 → 停掉重拍，或停掉正在合成的新一版
  const cancelCopy = item.canCancel
    ? copy.cancelFilm
    : canAct && item.redoInFlight
      ? copy.cancelRedo
      : canAct && item.restitchInFlight
        ? copy.cancelRestitch
        : null;
  /// 「问一下进度」问的是出片那一步；换字幕、落款是我们自己合成，没有可问的
  const canAskSupplier = canAct && making !== null && !item.restitchInFlight;
  /// 再做一条 / 评价：只对本人的单条成片（样片、批量条目不出现）
  const canMakeAnother = canAct && item.source === "order" && finished;
  const canRate = canAct && ready;
  const canRestitch = Boolean(canAct && item.briefId && item.restitchDefaults);
  /// 只在这条正在生成时才查「同时在生成几条」（与壳层同一个读数）；查询失败由页面的错误边界接住，不吞成「只有一条」
  const concurrent = concurrentWaitCount({
    status: item.status,
    generating: item.status === "generating" && !item.isShowcase ? (await loadProductionCounts(session.user.id)).generating : null,
  });
  /// 「做好了会发邮件」只对真收得到的账号说
  const emailed = making !== null && (await filmEmailsEnabledFor({ id: session.user.id, email: session.user.email ?? null }));
  const canRedoSegment = Boolean(canAct && item.briefId && item.segments.some((segment) => segment.canRedo));
  /// 重拍和新片用的是同一份总量：剩得不多时，按下去之前先说还能做几条。内部账号不限量；查不到就不说，不挡这一页
  const filmingLeft = canRedoSegment && !isQuotaExemptSession(session)
    ? await loadTightFilmingAllowance(session.user.id).catch(() => null)
    : null;
  const redoLeft = filmingLeft === null
    ? null
    : filmingLeft > 0
      ? plural(locale, filmingLeft, copy.redoLeft)
      : CUSTOMER_ERROR_COPY[locale].FILMING_LIMIT_REACHED;
  /// 评价读不到（表还没建、库抖动）不挡详情页
  const feedback = canRate && item.briefId ? await getVideoFeedback(item.briefId).catch(() => null) : null;
  /// 片尾落款第一次勾选时预填的、发布文案里用的品牌名 / 行动指引：只取商家自己工作区的品牌包（默认的那个优先），
  /// 不取全局包——10-28 的「保温杯配窗帘厂 logo」就是别人的品牌被默认带上了。读不到就不预填。
  const ownBrand = canRate
    ? await listWorkspaceBrandPackagesForUser(session.user.id)
        .then((packages) => {
          const own = packages.filter((entry) => entry.scope === "workspace");
          return own.find((entry) => entry.isDefault) ?? own[0] ?? null;
        })
        .catch(() => null)
    : null;
  /// 抖音的发布包要中文标题和话题、角标成片：只在中文界面里给，而且是中文片，或者当初就是给抖音做的片。别的都用「发布这条片」
  const canPost = canMakeAnother && ready;
  const madeForDouyin = locale === "zh-CN" && item.targetPlatform === "douyin";
  const offerDouyinKit = canPost && locale === "zh-CN" && (madeForDouyin || item.speech.language === "zh-CN");
  /// 片尾已经写了谁家的，文案就跟着片子写；没写片尾的用默认品牌包
  const signature = item.signoff?.enabled ? item.signoff : ownBrand;
  const post = canPost && !madeForDouyin
    ? buildFilmPost({
        ...item.speech,
        brandName: signature?.brandName ?? null,
        cta: signature?.cta ?? null,
        productName: item.product?.name ?? null,
        description: item.description,
      })
    : null;
  /// 标题：存过的商品用商品名，没存过取描述的第一件事；描述全文折叠在视频下面。
  /// 详情页的主角是视频（2026-11-17：手机上标题三行 + 重复的描述 + 四个数据卡，把视频挤到了第二屏）
  const displayTitle = libraryGroupName(item);
  const hasFullBrief = !item.isShowcase && item.description.replace(/\s+/gu, " ").trim() !== displayTitle;
  /// 存进手机、转给别人时靠名字认是哪一条；和存储里成片文件的叫法一致
  const filename = item.durationSec
    ? filmFileName({ title: item.title, brandName: item.signoff?.brandName, durationSec: item.durationSec })
    : `aivora-${item.id}`;
  /// 没做成、取消了的片，旁边没有东西可放：那一格就占满整行，不留半屏空白
  const beside = Boolean(item.videoUrl) || (making !== null && canAct) || cancelCopy !== null;
  const problem = item.status === "failed" && item.failureCause ? (
    <FilmProblem
      videoId={item.id}
      briefId={canAct ? item.briefId : null}
      cause={item.failureCause}
      retryBlocked={item.retryBlocked}
      creditReturned={item.creditReturned}
      at={item.endedAt}
      contactEmail={supportEmail}
      locale={locale}
    />
  ) : null;
  return (
    <div className="x-stack min-w-0">
      {/* 手机上底部的「成品」就是回去的路，不再占一行把成片往下推 */}
      <Button render={<Link href="/app/library" />} variant="ghost" size="sm" className="self-start max-md:hidden">
        <ArrowLeft aria-hidden />{copy.back}
      </Button>
      <QuoteHeader
        title={displayTitle}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusTick entity="item" state={libraryRowState(item.status)} locale={locale} />
            {item.isShowcase ? <MonoTag>{copy.showcaseBadge}</MonoTag> : null}
            {/* 时长 · 画幅 · 更新时间：不能让人接着做什么的数字不占数据卡，收成标题下的一行 */}
            <span className="flex flex-wrap items-center gap-x-2 font-mono text-data tabular-nums text-tertiary" data-testid="library-detail-meta">
              {item.durationSec ? <span>{copy.seconds.replace("{n}", String(item.durationSec))}</span> : null}
              {item.aspectRatio ? <span>{item.aspectRatio}</span> : null}
              <span>
                <LocalTime iso={item.updatedAt.toISOString()} locale={locale} variant="date" />{" "}
                <LocalTime iso={item.updatedAt.toISOString()} locale={locale} variant="time" />
              </span>
            </span>
          </span>
        }
        subtitle={item.isShowcase ? copy.showcaseHint : undefined}
        /// 下载与处置跟着成片走（舞台旁边），行情头不另放主钮
        primaryAction={null}
        readingsLabel={copy.detailReadings}
        /// 读数只留需要你处理的那一个：老的多段片有几段失败才出现。整条一次生成的片只有一段，失败写在舞台上，不再重复一格
        readings={item.failedSceneCount > 1 ? [{ label: copy.detailFailedScenes, value: item.failedSceneCount, tone: "fault" }] : []}
        scope={copy.detailScope.replace("{id}", item.id)}
      />

      <section id="film" aria-label={copy.view} className={cn("grid min-w-0 scroll-mt-24 gap-5", beside && "lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start")}>
        {/* 电脑上右边一列比成片长得多：成片停在原处，改字幕、写评价时一直看得见它 */}
        <div className="x-panel flex min-w-0 justify-center p-3 sm:p-6 lg:sticky lg:top-[calc(var(--shell-bar)+1rem)]">
          {item.videoUrl ? (
            <div className="flex min-w-0 max-w-full flex-col items-center gap-3">
              {/* 只重拼在途：旧成片照常可看，但要说清新的一版正在合成，并自己刷新——
                  之前这段时间页面一动不动、合成完也不换片，商家以为没生效（2026-11-10 线上反馈）。
                  提示放在播放器**外面**：播放器那一层是 AI 角标的定位基准，提示塞进去会把角标顶到
                  提示的字上（同一天的第二条线上反馈：两行字叠在一起）。 */}
              {item.restitchInFlight ? (
                <div className="w-full max-w-sm" data-testid="reassembling-notice">
                  <ProcessingRefresher intervalMs={6_000} />
                  <p role="status" className="flex items-start gap-2 text-pretty text-meta text-accent">
                    <span className="x-live mt-1.5 shrink-0" aria-hidden />
                    {copy.restitchInFlight}
                  </p>
                </div>
              ) : canAct && item.redoInFlight ? (
                <div className="w-full max-w-sm" data-testid="refilming-notice">
                  <ProcessingRefresher />
                  <p role="status" className="flex items-start gap-2 text-pretty text-meta text-accent">
                    <span className="x-live mt-1.5 shrink-0" aria-hidden />
                    {copy.redoInFlight}
                  </p>
                </div>
              ) : item.changeFailed ? (
                <p role="status" className="w-full max-w-sm text-pretty text-meta text-danger" data-testid="change-failed-notice">{copy.changeFailed}</p>
              ) : null}
              {/* 这一层只装播放器和压在它左上角的 AI 角标；别的东西不要放进来。
                  video 带 key：成片地址一换就重新加载，不沿用浏览器里那条旧的。
                  手机上矮一点：分享 / 下载要和成片一起在第一屏。 */}
              <div className="relative w-fit max-w-full" data-testid="library-player">
                <video
                  key={item.videoUrl}
                  controls
                  playsInline
                  preload="metadata"
                  poster={item.thumbnailUrl ?? undefined}
                  className="max-h-[46svh] w-auto max-w-full rounded-(--radius-md) sm:max-h-[72vh]"
                  src={item.videoUrl}
                >
                  {copy.cannotPlay}
                </video>
                <AiGeneratedLabel className="pointer-events-none absolute left-1 top-1 max-w-[calc(100%-0.5rem)] max-sm:gap-1 max-sm:px-1 max-sm:tracking-normal sm:left-3 sm:top-3" />
              </div>
            </div>
          ) : making ? (
            <FilmWaiting
              stage={making}
              title={displayTitle}
              progress={item.progress}
              elapsedMinutes={item.elapsedMinutes}
              waitingMinutes={item.waitingMinutes}
              concurrent={concurrent}
              followState={item.followState}
              emailed={emailed}
              locale={locale}
            />
          ) : problem ? (
            problem
          ) : item.status === "cancelled" ? (
            <FilmCancelled videoId={item.id} creditReturned={item.creditReturned} at={item.endedAt} contactEmail={supportEmail} locale={locale} />
          ) : (
            <p className="py-16 text-center text-body text-muted-foreground">{copy.processing}</p>
          )}
        </div>

        {beside ? (
          <aside className="flex min-w-0 flex-col gap-4">
            {item.videoUrl ? (
              <div className="flex flex-wrap gap-2" data-testid="film-delivery">
                <ShareVideoButton
                  videoUrl={item.videoUrl}
                  filename={`${filename}.mp4`}
                  copy={film.share}
                  download={<VideoDownloadLink videoUrl={item.videoUrl} filename={`${filename}.mp4`} label={copy.download} variant="outline" />}
                  downloadInstead={<VideoDownloadLink videoUrl={item.videoUrl} filename={`${filename}.mp4`} label={copy.download} />}
                />
                {item.subtitleFileUrl && !item.isShowcase ? (
                  <SubtitleDownloadLink subtitleFileUrl={item.subtitleFileUrl} filename={`${filename}.srt`} label={copy.downloadSubtitles} />
                ) : null}
              </div>
            ) : null}
            {/* 失败了但还留着能放的成片：舞台给成片，说明和下一步放旁边 */}
            {item.videoUrl ? problem : null}
            {cancelCopy || canAskSupplier ? (
              <div className="flex flex-wrap items-center gap-2">
                {cancelCopy ? (
                  <CancelVideoButton
                    orderId={item.id}
                    tone={cancelCopy === copy.cancelRestitch ? "default" : "danger"}
                    copy={{ ...cancelCopy, done: copy.cancelDone, failed: copy.cancelFailed }}
                  />
                ) : null}
                {canAskSupplier && item.briefId ? <CheckProgressButton briefId={item.briefId} /> : null}
              </div>
            ) : null}
            {canPost && !madeForDouyin ? <PostVideoPanel post={post} language={item.speech.language} copy={film.post} /> : null}
            {/* 抖音发布包：带「AI生成」角标的成片 + 封面 + 标题正文话题 + 发布登记 */}
            {offerDouyinKit ? (
              <details className="group/douyin x-panel px-4 py-1" open={madeForDouyin} data-testid="douyin-kit-entry">
                <summary className="flex min-h-(--control-height) cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) text-body font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-4 shrink-0 text-tertiary transition-transform group-open/douyin:rotate-90 motion-reduce:transition-none" aria-hidden />
                  {DOUYIN_KIT_COPY.entry.title}
                </summary>
                <div className="flex flex-col items-start gap-3 pb-3 pl-6">
                  <p className="text-pretty text-meta text-muted-foreground">{DOUYIN_KIT_COPY.entry.hint}</p>
                  <Button render={<Link href={`/app/library/${item.id}/douyin`} />} variant="outline">
                    <Send aria-hidden />
                    {DOUYIN_KIT_COPY.entry.action}
                  </Button>
                </div>
              </details>
            ) : null}
            {/* 再做一条：带着这条的商品图、描述、时长画幅回创作页（同一个商品换个拍法是最常见的下一步） */}
            {canMakeAnother ? (
              <div className="flex flex-col items-start gap-3">
                <Button
                  render={<Link href={`/app/create?retry=${encodeURIComponent(item.id)}`} />}
                  variant="outline"
                  className="h-auto min-h-(--control-height) max-w-full py-2 text-left text-balance whitespace-normal"
                  data-testid="make-another"
                >
                  <CopyPlus aria-hidden />
                  {copy.makeAnother}
                </Button>
                {/* 换成另一种官方语言再做一条：照片和描述带过去，脚本重新写；会多用一条额度，先说清楚 */}
                <div className="flex flex-col items-start gap-1.5" data-testid="other-language">
                  <div className="flex flex-wrap gap-2">
                    {otherOfficialLanguages(item.speech.language).map((language) => (
                      <Button key={language} render={<Link href={otherLanguageHref(item.id, language)} />} variant="outline">
                        <Languages aria-hidden />
                        {copy.otherLanguage[language]}
                      </Button>
                    ))}
                  </div>
                  <p className="text-pretty text-meta text-muted-foreground">{copy.otherLanguageHint}</p>
                </div>
                {/* 换个开头再做一条：同一件商品换一种开场，是跑量最常见的下一步——带着素材和描述直接回创作页，开头方向已经选好 */}
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={copy.hookAgain} data-testid="hook-again">
                  <span className="mr-1 basis-full text-meta text-muted-foreground">{copy.hookAgain}</span>
                  {HOOK_ANGLES.map((angle) => (
                    <Button
                      key={angle.id}
                      render={<Link href={`/app/create?retry=${encodeURIComponent(item.id)}&hook=${angle.id}`} />}
                      variant="outline"
                      size="xs"
                    >
                      {angle[locale].label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            {/* 授权配乐（CC BY）的署名跟着交付走，发布时照抄即可 */}
            {item.bgmAttribution ? (
              <p className="x-well flex items-start gap-2 rounded-(--radius-md) px-3 py-2 text-meta text-muted-foreground" data-testid="bgm-attribution">
                <Music className="mt-0.5 size-3.5 shrink-0 text-tertiary" aria-hidden />
                <span className="min-w-0">
                  <span className="x-label mr-2">{copy.musicCredit}</span>
                  <span className="break-words">{item.bgmAttribution}</span>
                </span>
              </p>
            ) : null}
            {/* 老的多段片：成片有了，但里面有段没做成，还能补 */}
            {canAct && item.briefId && item.status === "ready" && item.canRetry ? (
              <RetryVideoButton briefId={item.briefId} contactEmail={supportEmail} variant="outline" />
            ) : null}
            {canRate && item.briefId ? (
              <VideoFeedbackPanel
                briefId={item.briefId}
                initial={feedback}
                copy={copy.feedback}
                /// 不满意之后按原因指到这一页上真能做的动作（做不了的不出现）
                nextTargets={{
                  restitch: canRestitch ? "#captions-music" : null,
                  redo_segment: canRedoSegment ? "#segment-redo" : null,
                  make_another: canMakeAnother ? `/app/create?retry=${encodeURIComponent(item.id)}` : null,
                }}
              />
            ) : null}
            {/* P05-B 只重拼：READY 成片换字幕样式 / 片尾落款，零生成计费；失败自动回滚到旧成片 */}
            {/* 页内锚点（评价面板的「下一步」跳到这里）：零高度，抵掉这一列的间距，不占位置 */}
            {canRestitch ? <span id="captions-music" aria-hidden className="-mb-4 block h-0 scroll-mt-24" /> : null}
            {canAct && item.briefId && item.videoUrl && item.restitchDefaults ? (
              <RestitchForm
                briefId={item.briefId}
                locale={locale}
                defaults={item.restitchDefaults}
                videoUrl={item.videoUrl}
                updating={item.restitchInFlight}
                changeFailed={item.changeFailed}
                branded={Boolean(item.brandedVideoUrl)}
                signoffSuggestion={ownBrand ? {
                  brandName: ownBrand.brandName,
                  cta: ownBrand.cta,
                  packageName: ownBrand.name,
                  logoUrl: ownBrand.logoAsset?.url ?? null,
                } : null}
                signoffCopy={copy.signoff}
                copy={{
                  title: copy.restitchTitle,
                  hint: copy.restitchHint,
                  submit: copy.restitchSubmit,
                  submitting: copy.restitchSubmitting,
                  updating: copy.restitchUpdating,
                  started: copy.restitchStarted,
                  done: copy.restitchDone,
                  watch: copy.restitchWatch,
                  failed: copy.restitchFailed,
                  changeFailed: copy.changeFailed,
                  repackageHint: copy.restitchRepackageHint,
                }}
              />
            ) : null}
            {/* P05-C 重做某一段：扣 1 段；新段拼进成片前旧成片一直保留；没做成退回 */}
            {canRedoSegment ? <span id="segment-redo" aria-hidden className="-mb-4 block h-0 scroll-mt-24" /> : null}
            {canAct && item.briefId && item.segments.some((segment) => segment.canRedo || segment.redo !== "none") ? (
              <SegmentRedoPanel
                videoId={item.id}
                briefId={item.briefId}
                segments={item.segments}
                redoInFlight={item.redoInFlight}
                left={redoLeft}
                noteMax={SEGMENT_REDO_NOTE_MAX}
                contactEmail={supportEmail}
                copy={{
                  /// 整条片一次生成的（导演线路）只有一段：说「整条重拍」
                  title: item.segments.length === 1 ? copy.redoWholeTitle : copy.redoTitle,
                  hint: item.segments.length === 1 ? copy.redoWholeHint : copy.redoHint,
                  segmentLabel: item.segments.length === 1 ? copy.redoWholeLabel : copy.redoSegmentLabel,
                  seconds: copy.seconds,
                  pick: item.segments.length === 1 ? copy.redoWholePick : copy.redoPick,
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
            ) : null}
          </aside>
        ) : null}
      </section>

      {/* 整段创作描述：收在视频下面，想看再展开（标题只放了第一件事） */}
      {hasFullBrief ? (
        <details className="group/brief x-panel px-4 py-1" data-testid="library-brief">
          <summary className="flex min-h-(--control-height) cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) text-body font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 text-tertiary transition-transform group-open/brief:rotate-90 motion-reduce:transition-none" aria-hidden />
            {copy.detailBrief}
          </summary>
          <p className="max-w-[70ch] whitespace-pre-wrap text-pretty pb-3 text-body text-muted-foreground">{item.description}</p>
        </details>
      ) : null}

      {/* 还在做的时候，舞台上已经写着做到哪一步了 */}
      {making ? null : <MakingProcessTimeline steps={item.makingProcess} locale={locale} />}

      {/* 举报入口放在页面最底：它是合规入口，不是做片流程里的一步（之前夹在下载和评价中间，单占一行） */}
      {canAct && item.briefId ? (
        <div className="flex justify-end" data-testid="library-report">
          <ReportContentButton briefId={item.briefId} />
        </div>
      ) : null}
    </div>
  );
}
