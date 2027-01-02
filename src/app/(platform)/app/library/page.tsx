import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { FailedList, FailedNotice, type CancelledRow, type FailedRow } from "@/components/library/failed-list";
import { FinishedWall, type WallTile } from "@/components/library/finished-wall";
import { MakingList, ScriptList } from "@/components/library/in-progress";
import { LibraryHighlight } from "@/components/library/library-highlight";
import { LibraryToolbar } from "@/components/library/library-toolbar";
import { PageFollower } from "@/components/library/page-follower";
import { getCustomerDownloadUrl } from "@/components/library/video-download-link";
import { WorkspacePage, workspaceNavTitle } from "@/components/exchange/page-header";
import { Button } from "@/components/ui/button";
import { filmContactHref, filmProblemText, getFilmPageCopy } from "@/i18n/film-page-copy";
import { plural, quoted } from "@/i18n/format";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";
import { libraryDisplayTitle } from "@/lib/library/display-title";
import { needsChangeFirst } from "@/lib/library/film-failure";
import { libraryCardName, libraryGroupName } from "@/lib/library/group-rows";
import {
  isFiltered,
  libraryHref,
  makingState,
  matchesLibraryFilters,
  productChoices,
  readLibraryFilters,
  wallPlaces,
  WALL_PAGE,
} from "@/lib/library/library-view";
import { buildFilmPost } from "@/lib/library/post-text";
import { matchesSearch } from "@/lib/library/search";
import { loadLibraryWall, loadWaitingScripts } from "@/lib/services/unified-library-service";
import { cn } from "@/lib/utils";
import { loadShopBrand } from "@/lib/services/workspace-brand-package-service";
import { spokenText } from "@/lib/video-generation/burned-text";
import { filmFileName } from "@/lib/video-generation/film-file-name";
import { SPOKEN_LANGUAGES } from "@/lib/video-generation/spoken-language";
import { STORYBOARD_RESUME_WINDOW_MS } from "@/lib/video-generation/storyboard-service";

export const dynamic = "force-dynamic";

/** 浏览器标签页的标题：跟导航名走 */
export async function generateMetadata() {
  return { title: `${workspaceNavTitle("library", await getServerLocale())} · Aivora` };
}

/**
 * 成品库：一面墙。来这里的人要么取昨天那条、要么看一小时前那条怎么样了、要么找某件商品的法语版。
 * 从上到下：正在做 → 还没开拍的脚本 → 做好了（一张网格，新的在前）→ 没做成（最后一栏，合着）。空的那一栏不出现。
 */
export default async function PlatformLibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/library");
  const userId = session.user.id;
  const params = await searchParams;
  const filters = readLibraryFilters(params);
  const highlight = typeof params.highlight === "string" && params.highlight ? params.highlight : null;
  const locale = await getServerLocale();
  const [wall, scripts, brand] = await Promise.all([
    loadLibraryWall(userId, { locale }),
    loadWaitingScripts(userId),
    /// 发布文案里的店名：片尾没写的用店里存的那个
    loadShopBrand(userId),
  ]);
  const copy = getLibraryCopy(locale);
  const platform = getPlatformCopy(locale).library;
  const now = new Date();
  const supportEmail = contactEmail();
  const film = getFilmPageCopy(locale).problem;
  const filtered = isFiltered(filters);

  const own = wall.rows.filter((row) => !row.isShowcase);
  const rows = wall.rows.filter((row) => matchesLibraryFilters(row, filters));
  const making = rows.filter((row) => wallPlaces(row).making);
  const finished = rows.filter((row) => wallPlaces(row).finished).sort((a, b) => b.madeAt.getTime() - a.madeAt.getTime());
  const failed = rows.filter((row) => wallPlaces(row).failed).sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime());
  /// 脚本还没有语言、没有评价：筛了这两样就不摆；商品按名字认
  const waiting = filters.language || filters.liked
    ? []
    : scripts.filter((script) => matchesSearch(filters.q, [script.prompt, script.id]) && (!filters.product || libraryDisplayTitle(script.prompt) === filters.product));
  const cancelledRows: CancelledRow[] = rows
    .filter((row) => wallPlaces(row).cancelled)
    .sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime())
    .map((row) => ({
      id: row.id,
      name: libraryCardName(row),
      href: `/app/library/${row.id}`,
      at: row.endedAt.toISOString(),
      restartHref: `/app/create?retry=${encodeURIComponent(row.id)}`,
    }));

  const found = making.length + finished.length + failed.length + cancelledRows.length + waiting.length;

  const tiles: WallTile[] = finished.slice(0, filters.shown).map((row) => {
    const name = libraryCardName(row);
    const fileUrl = row.brandedVideoUrl ?? row.videoUrl;
    /// 和那条片自己的页面上同一个名字；哪一天由浏览器按商家所在的时区接在后面
    const fileStem = filmFileName({ title: libraryGroupName(row), brandName: row.signoff?.brandName, durationSec: row.durationSec ?? 0, language: row.language });
    const post = row.source === "order" && !row.isShowcase && row.language
      ? buildFilmPost({
          language: row.language,
          lines: row.lines,
          brandName: row.signoff?.brandName ?? brand?.brandName ?? null,
          cta: row.signoff ? row.signoff.cta : brand?.closingLine ?? null,
          productName: row.product?.name ?? null,
          description: row.title,
        })
      : null;
    return {
      id: row.id,
      /// 以前的批量成片和图文帖没有自己的页面：点开就是文件
      href: row.source === "order" ? `/app/library/${row.id}` : fileUrl ?? row.imageUrls[0] ?? "/app/library",
      opensFile: row.source !== "order",
      name,
      /// 同一件商品的几条片靠开头那句话分开
      line: row.hook ? { text: quoted(locale, spokenText(row.hook, row.language)), language: row.language } : null,
      madeAt: row.madeAt.toISOString(),
      aspectRatio: row.source === "post" ? "3:2" : row.aspectRatio,
      videoUrl: row.videoUrl,
      pictureUrl: row.thumbnailUrl ?? row.imageUrls[0] ?? null,
      length: row.durationSec ? platform.seconds.replace("{n}", String(row.durationSec)) : null,
      language: row.language ? copy.languages[row.language].short : null,
      liked: row.liked,
      sample: row.isShowcase,
      changing: row.redoInFlight || row.restitchInFlight,
      fileStem,
      download: row.videoUrl && !row.isShowcase ? getCustomerDownloadUrl(row.videoUrl) : null,
      branded: row.brandedVideoUrl && !row.isShowcase ? getCustomerDownloadUrl(row.brandedVideoUrl) : null,
      postText: post ? [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n") : null,
    };
  });

  const failedRows: FailedRow[] = failed.map((row) => {
    const failure = { cause: row.failureCause ?? "video_model", retryBlocked: row.retryBlocked, creditReturned: row.creditReturned, at: row.endedAt };
    const problem = filmProblemText(locale, failure);
    return {
      id: row.id,
      briefId: row.briefId,
      name: libraryCardName(row),
      href: `/app/library/${row.id}`,
      happened: problem.happened,
      credit: row.creditReturned ? null : problem.credit,
      contactHref: problem.contactUs ? filmContactHref(locale, supportEmail, row.id) : null,
      at: row.endedAt.toISOString(),
      isNew: row.endedAt >= wall.failuresSince,
      changeHref: needsChangeFirst(failure.cause) || row.retryBlocked || !row.briefId ? `/app/create?retry=${encodeURIComponent(row.id)}` : null,
    };
  });

  const languages = SPOKEN_LANGUAGES.filter((language) => own.some((row) => row.language === language));
  const sideBySide = making.length > 0 && making.length <= 2 && waiting.length > 0;
  const inFlight = making.length > 0 || waiting.some((script) => script.status === "GENERATING");
  const notice = <FailedNotice rows={failedRows} account={userId} locale={locale} copy={copy.failed} />;

  return (
    <WorkspacePage
      nav="library"
      locale={locale}
      primaryAction={
        own.length > 0 ? (
          <LibraryToolbar
            filters={filters}
            products={productChoices(own.filter((row) => row.source !== "post"))}
            languages={languages}
            hasLiked={own.some((row) => row.liked)}
            copy={copy}
          />
        ) : null
      }
    >
      {highlight ? <LibraryHighlight rowId={highlight} /> : null}
      <PageFollower watching={inFlight} intervalMs={20_000} changed={`${making.length}:${finished.length}:${failed.length}:${waiting.length}`} message={copy.status.updated} />

      {filtered ? (
        <p role="status" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-body text-muted-foreground" data-testid="library-search">
          <span>{found === 0 ? copy.nothingFound : plural(locale, found, copy.found)}</span>
          <Link
            href="/app/library"
            className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {copy.showAll}
          </Link>
        </p>
      ) : null}

      {found === 0 && !filtered ? (
        /* 空的成品库：墙上一句话、一颗按钮，不垫一张空纸 */
        <div className="flex flex-col items-start gap-5" data-route-state="empty">
          <p className="max-w-[56ch] text-pretty text-body text-muted-foreground">{platform.empty}</p>
          <Button render={<Link href="/app/create" />}>{platform.create}</Button>
        </div>
      ) : null}

      {notice}

      {making.length + waiting.length > 0 ? (
        /* 两栏都有、正在做的不多时，宽屏上并排：做好的那面墙就在第一屏里 */
        <div className={cn("grid min-w-0 gap-x-10 gap-y-12", sideBySide && "pair:grid-cols-2")}>
          {making.length > 0 ? (
            <section aria-labelledby="library-making" className="flex min-w-0 flex-col gap-4">
              <h2 id="library-making" className="text-title font-semibold">{copy.making.title}</h2>
              <MakingList
                locale={locale}
                highlight={highlight}
                stacked={sideBySide}
                items={making.map((row) => ({
                  id: row.id,
                  name: libraryGroupName(row),
                  pictureUrl: row.frameUrl ?? row.thumbnailUrl,
                  state: makingState(row),
                  progress: row.progress,
                  elapsedMinutes: row.elapsedMinutes,
                }))}
              />
            </section>
          ) : null}
          {waiting.length > 0 ? (
            <section aria-labelledby="library-scripts" className="flex min-w-0 flex-col gap-4" data-testid="library-unfinished-rounds">
              <h2 id="library-scripts" className="text-title font-semibold">{copy.scripts.title}</h2>
              <ScriptList
                locale={locale}
                now={now}
                items={waiting.map((script) => ({
                  id: script.id,
                  name: libraryDisplayTitle(script.prompt),
                  pictureUrl: script.frameUrl ?? script.photoUrl,
                  status: script.status,
                  readyFrames: script.readyFrames,
                  totalFrames: script.totalFrames,
                  keptUntil: new Date(script.updatedAt.getTime() + STORYBOARD_RESUME_WINDOW_MS),
                }))}
              />
            </section>
          ) : null}
        </div>
      ) : null}

      {finished.length > 0 ? (
        <section aria-labelledby="library-finished" className="flex flex-col gap-4">
          {/* 上面没有别的栏时，月份就够了：这个标题只留给读屏的人 */}
          <h2 id="library-finished" className={making.length + waiting.length > 0 ? "text-title font-semibold" : "sr-only"}>{copy.finished.title}</h2>
          <FinishedWall tiles={tiles} locale={locale} copy={copy.finished} />
          {finished.length > tiles.length ? (
            <Button
              render={<Link href={libraryHref(filters, { shown: filters.shown + WALL_PAGE })} replace scroll={false} />}
              variant="outline"
              className="self-center"
              data-testid="library-more"
            >
              {copy.finished.more}
            </Button>
          ) : null}
          {wall.truncated ? (
            <p className="text-meta text-tertiary" data-testid="library-truncated">{platform.truncated.replace("{n}", String(wall.perSourceLimit))}</p>
          ) : null}
        </section>
      ) : null}

      {failedRows.length + cancelledRows.length > 0 ? (
        <FailedList rows={failedRows} cancelled={cancelledRows} restartLabel={getFilmPageCopy(locale).cancelled.restart} account={userId} canMarkAll={!filtered} contactEmail={supportEmail} retryCost={film.retryCost} contactLabel={film.contact} locale={locale} copy={copy.failed} />
      ) : null}
    </WorkspacePage>
  );
}
