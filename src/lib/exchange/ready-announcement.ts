import { libraryHeadline } from "@/lib/library/display-title";
import type { ExchangePulse, FilmOutcomeNews } from "@/lib/exchange/pulse";

export type FilmOutcome = "ready" | "failed";

/** 每一种结果看到了哪一刻；两种各记各的，一条刚做好的片不会把更早那条没做成的盖过去。 */
export type SeenMarks = Record<FilmOutcome, string>;

export type ReadyAnnouncement = {
  at: string;
  title: string;
  href: string;
  /** 商家正看着这条的详情页：结果自己会长出来，不用再弹一条提示（但基线照样前移）。 */
  silent: boolean;
};

/** 提示里的标题最多占多宽：一条提示两行放得下 */
const TITLE_WIDTH = 36;

/**
 * 要不要为「最近做好的 / 没做成的一条」提示商家。纯函数，壳层的 useReadyAnnouncement 调它。
 * - 没有、或不比上次见到的新 → null
 * - 时刻都是服务端给的 UTC ISO 串（同一格式），直接比字符串
 */
export function nextReadyAnnouncement(
  latest: FilmOutcomeNews | null | undefined,
  seenAt: string,
  pathname: string,
): ReadyAnnouncement | null {
  if (!latest || !(latest.at > seenAt)) return null;
  const href = `/app/library/${latest.id}`;
  return { at: latest.at, title: libraryHeadline(latest.title, TITLE_WIDTH), href, silent: pathname === href };
}

/** 这一份脉搏里还没跟商家说过的结果。按时刻去重：同一个结果只说一次，重拍出来的新结果照样说。 */
export function unseenOutcomes(
  pulse: Pick<ExchangePulse, "latestReady" | "latestFailed">,
  seen: SeenMarks,
  pathname: string,
): Array<ReadyAnnouncement & { outcome: FilmOutcome }> {
  return ([["ready", pulse.latestReady], ["failed", pulse.latestFailed]] as const).flatMap(([outcome, latest]) => {
    const news = nextReadyAnnouncement(latest, seen[outcome], pathname);
    return news ? [{ ...news, outcome }] : [];
  });
}

export type AnnouncementCopy = Record<FilmOutcome, { toast: string; action: string; tabTitle: string }> & { openLibrary: string };

/**
 * 弹哪一条提示；没有要说的就是 null。做好的和没做成的同时有，并成一条、去成品库：
 * 两条提示会叠起来，手机上后面那条只露出一道边，二十秒后跟着一起没了。
 */
export function announcementMessage(
  news: ReadonlyArray<ReadyAnnouncement & { outcome: FilmOutcome }>,
  copy: AnnouncementCopy,
): { outcome: FilmOutcome; text: string; more: string | undefined; action: string; href: string } | null {
  const [first, second] = news.filter((item) => !item.silent);
  if (!first) return null;
  const say = ({ outcome, title }: ReadyAnnouncement & { outcome: FilmOutcome }) => copy[outcome].toast.replace("{title}", title);
  return {
    outcome: first.outcome,
    text: say(first),
    more: second && say(second),
    action: second ? copy.openLibrary : copy[first.outcome].action,
    href: second ? "/app/library" : first.href,
  };
}

type MarkStorage = Pick<Storage, "getItem" | "setItem">;

/// 按账号分开记：同一台电脑上换个账号登录，不拿前一个人看到的时刻来比
const storageKey = (account: string) => `aivora:film-news-seen:${account}`;

/** 上次在这台设备上看到哪儿了；没记过、存的东西读不懂、浏览器不让用存储，都是 null。 */
export function readSeenMarks(storage: () => MarkStorage, account: string): SeenMarks | null {
  try {
    const saved: unknown = JSON.parse(storage().getItem(storageKey(account)) ?? "null");
    if (!saved || typeof saved !== "object") return null;
    const { ready, failed } = saved as Partial<SeenMarks>;
    return typeof ready === "string" && typeof failed === "string" ? { ready, failed } : null;
  } catch {
    return null;
  }
}

export function saveSeenMarks(storage: () => MarkStorage, account: string, marks: SeenMarks): void {
  try {
    storage().setItem(storageKey(account), JSON.stringify(marks));
  } catch {
    /* 隐私模式、存满了：这次打开期间由调用处自己记着，下次来可能再说一遍 */
  }
}
