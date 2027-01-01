import Link from "next/link";
import { Button } from "@/components/ui/button";
import { RetryVideoButton } from "@/components/library/video-actions";
import type { Locale } from "@/i18n/config";
import { filmContactHref, filmCreditText, filmProblemText, getFilmPageCopy, isCreditLate } from "@/i18n/film-page-copy";
import { needsChangeFirst, type FilmFailureCause, type FilmRetryBlock } from "@/lib/library/film-failure";

const startOverHref = (videoId: string) => `/app/create?retry=${encodeURIComponent(videoId)}`;

/** 「联系我们」和这条片的编号：编号已经写进邮件里，这里再摆一份给打电话、发消息的人。 */
function FilmContact({ videoId, contactEmail, locale }: { videoId: string; contactEmail: string; locale: Locale }) {
  const copy = getFilmPageCopy(locale).problem;
  return (
    <p className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-4 text-meta text-tertiary">
      <a
        href={filmContactHref(locale, contactEmail, videoId)}
        className="inline-flex min-h-(--control-height) items-center rounded-(--radius-sm) text-body text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {copy.contact}
      </a>
      <span>
        {copy.idLabel} <span className="select-all break-all font-mono">{videoId}</span>
      </span>
    </p>
  );
}

/**
 * 成片页 · 没做成：一句发生了什么、一句额度怎么样、一个主按钮。
 * 主按钮给最可能管用的那条路：多数情况照原脚本再试就行；没过安全检查、照片读不出来的，原样再试多半还是一样，先请商家改；
 * 服务端会拒绝再试的，根本不摆那个按钮，改成「用同样的照片再做一条」。
 */
export function FilmProblem({
  videoId,
  briefId,
  cause,
  retryBlocked,
  creditReturned,
  at,
  contactEmail,
  locale,
}: {
  videoId: string;
  briefId: string | null;
  cause: FilmFailureCause;
  retryBlocked: FilmRetryBlock | null;
  creditReturned: boolean;
  at: Date;
  contactEmail: string;
  locale: Locale;
}) {
  const copy = getFilmPageCopy(locale).problem;
  const problem = filmProblemText(locale, { cause, retryBlocked, creditReturned, at });
  const canRetry = briefId !== null && retryBlocked === null;
  const retryFirst = canRetry && !needsChangeFirst(cause);
  const startOver = (
    <Button render={<Link href={startOverHref(videoId)} />} variant={retryFirst ? "outline" : "default"} data-testid="film-start-over">
      {problem.startOver}
    </Button>
  );
  const retry = canRetry ? (
    <div className="flex flex-col items-start gap-1.5">
      <RetryVideoButton briefId={briefId} contactEmail={contactEmail} variant={retryFirst ? "default" : "outline"} />
      <p className="text-pretty text-meta text-muted-foreground">{copy.retryCost}</p>
    </div>
  ) : null;
  return (
    <div className="flex w-full max-w-md flex-col gap-5 py-4 sm:py-10" data-testid="library-failed">
      <div className="flex flex-col gap-1.5">
        <p className="text-pretty text-subhead font-semibold">{problem.happened}</p>
        {problem.credit ? <p className="text-pretty text-body text-muted-foreground">{problem.credit}</p> : null}
      </div>
      <div className="flex flex-col items-start gap-3">
        {retryFirst ? <>{retry}{startOver}</> : <>{startOver}{retry}</>}
      </div>
      <FilmContact videoId={videoId} contactEmail={contactEmail} locale={locale} />
    </div>
  );
}

/** 成片页 · 商家自己取消的：额度怎么样了、东西还在、从哪儿重新开始。 */
export function FilmCancelled({
  videoId,
  creditReturned,
  at,
  contactEmail,
  locale,
}: {
  videoId: string;
  creditReturned: boolean;
  at: Date;
  contactEmail: string;
  locale: Locale;
}) {
  const copy = getFilmPageCopy(locale).cancelled;
  const credit = filmCreditText(locale, { creditReturned, at });
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-5 py-4 sm:py-10" data-testid="library-cancelled">
      <div className="flex flex-col gap-1.5">
        <p className="text-subhead font-semibold">{copy.title}</p>
        {credit ? <p className="text-pretty text-body text-muted-foreground">{credit}</p> : null}
        <p className="text-pretty text-body text-muted-foreground">{copy.kept}</p>
      </div>
      <Button render={<Link href={startOverHref(videoId)} />}>{copy.restart}</Button>
      {isCreditLate({ creditReturned, at }) ? <FilmContact videoId={videoId} contactEmail={contactEmail} locale={locale} /> : null}
    </div>
  );
}
