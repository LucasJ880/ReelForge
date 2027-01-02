"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Film, Package, Palette, Plus, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { usePulse } from "@/components/exchange/use-pulse";
import { useReadyAnnouncement } from "@/components/exchange/use-ready-announcement";
import { AccountMenu } from "@/components/platform/account-menu";
import { useLibraryMark, type LibraryMark } from "@/components/platform/library-mark";
import { OpsCreditsCluster } from "@/components/platform/ops-credits-cluster";
import { SessionEndedDialog } from "@/components/platform/session-ended-dialog";
import { useSearchKey } from "@/components/platform/use-shell-keys";
import { CapabilityIndicator } from "@/components/capabilities/capability-indicator";
import { useCapabilities } from "@/components/capabilities/use-capabilities";
import type { PublicCapabilities } from "@/lib/capabilities/registry";
import type { ExchangePulse } from "@/lib/exchange/pulse";
import { ACCOUNT_HREF, PLATFORM_PRIMARY_NAV, type PlatformNavId } from "@/lib/platform-routes";
import { cn } from "@/lib/utils";
import { plural } from "@/i18n/format";
import { useTranslation } from "@/i18n/useTranslation";
import { getPlatformCopy } from "@/i18n/platform-copy";

const ICONS = {
  create: Plus,
  library: Film,
  products: Package,
  brands: Palette,
  guide: BookOpen,
} satisfies Record<PlatformNavId, LucideIcon>;

/// 手机底部那一排只放天天要点的四项；使用指南在账号菜单里
const TAB_IDS: readonly PlatformNavId[] = ["create", "library", "products", "brands"];

function activePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** 成品库旁边的记号。侧栏里写出条数，底部那一排只在图标角上点一个点；读屏两处都念整句。 */
function Mark({ mark, corner = false }: { mark: LibraryMark; corner?: boolean }) {
  const copy = getPlatformCopy(useTranslation().locale).shell;
  if (!mark) return null;
  const making = mark.kind === "making";
  return (
    <span
      data-library-mark={mark.kind}
      className={cn(
        "flex items-center gap-1.5 text-meta tabular-nums text-accent",
        corner ? "absolute -right-1.5 -top-1 rounded-full ring-2 ring-background" : "ml-auto",
      )}
    >
      {making ? <span className="x-live" aria-hidden /> : <span className="size-[7px] rounded-full bg-success" aria-hidden />}
      {making && !corner ? <span aria-hidden>{mark.count}</span> : null}
      <span className="sr-only">{making ? copy.beingMade.replace("{n}", String(mark.count)) : copy.newReady}</span>
    </span>
  );
}

export function PlatformShell({
  children,
  email,
  workspaceName,
  initialPulse,
  initialCapabilities = null,
  showOpsCredits = false,
}: {
  children: React.ReactNode;
  email: string;
  workspaceName: string;
  /** 服务端首屏脉搏（loadPulse）；之后由 usePulse 每 30 秒刷新。 */
  initialPulse: ExchangePulse;
  /** 服务端首屏的服务状态（getCapabilities）；之后由 useCapabilities 每 5 分钟刷新。 */
  initialCapabilities?: PublicCapabilities | null;
  showOpsCredits?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useTranslation();
  const copy = getPlatformCopy(locale).shell;
  const pulse = usePulse(initialPulse, pathname);
  useReadyAnnouncement({ pulse, pathname, copy: copy.readyAnnouncement, onOpen: (href) => router.push(href) });
  useSearchKey();
  const mark = useLibraryMark(pulse, activePath(pathname, "/app/library"));
  const capabilities = useCapabilities(initialCapabilities);

  const { canMake: left, limit } = pulse.quota;
  const videosLeft = plural(locale, left, copy.videosLeft).replace("{limit}", String(limit));
  const account = { email, shopName: workspaceName, videosLeft };

  const link = (id: PlatformNavId, className: string, tab: boolean) => {
    const item = PLATFORM_PRIMARY_NAV.find((entry) => entry.id === id)!;
    const Icon = ICONS[id];
    return (
      <Link
        key={id}
        href={item.href}
        /// 不预取：退出登录那一下，预取会先被送去登录页，和真正的跳转抢
        prefetch={false}
        aria-current={activePath(pathname, item.href) ? "page" : undefined}
        className={className}
      >
        <span className="relative flex shrink-0">
          <Icon className={tab ? "size-5" : "size-[18px]"} aria-hidden />
          {tab && id === "library" ? <Mark mark={mark} corner /> : null}
        </span>
        <span className={tab ? "line-clamp-2 max-w-full text-balance squat:max-sm:sr-only" : "truncate"}>{t(`shell.platformNav.${id}`)}</span>
        {!tab && id === "library" ? <Mark mark={mark} /> : null}
      </Link>
    );
  };

  return (
    <div className="workspace relative flex min-h-dvh flex-col desk:flex-row">
      {/* 按 Tab 才露面：不用先走完整排导航 */}
      <a
        href="#main-content"
        className="sr-only rounded-(--radius-pill) border border-border-strong bg-surface px-4 text-body font-medium text-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-1.5 focus:z-50 focus:inline-flex focus:h-(--control-height) focus:items-center"
      >
        {copy.skipToContent}
      </a>

      {/* 电脑：一条侧栏，没有顶栏，页面从自己的标题开始 */}
      <aside className="sticky top-0 z-20 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto overscroll-contain border-r bg-sidebar desk:flex">
        <Link href="/app/create" prefetch={false} className="mx-5 mt-7 flex h-11 items-center self-start" aria-label={copy.home}>
          <Logo height={22} />
        </Link>
        <nav aria-label={t("shell.platformShell.primaryNav")} className="flex flex-col gap-0.5 px-3 pt-4">
          {/* 白底的一颗，不抢页面里那颗墨色的主按钮 */}
          <Link
            href="/app/create"
            prefetch={false}
            data-testid="sidebar-new-video"
            aria-current={activePath(pathname, "/app/create") ? "page" : undefined}
            className="mb-3 flex h-10 items-center gap-2.5 rounded-(--radius-pill) border border-border bg-surface px-2.5 text-body font-medium text-foreground shadow-(--shadow-card) transition-colors duration-fast hover:border-border-bright motion-reduce:transition-none aria-[current=page]:border-border-bright pointer-coarse:h-11 forced-colors:aria-[current=page]:outline-2 forced-colors:aria-[current=page]:-outline-offset-2 forced-colors:aria-[current=page]:outline-[Highlight]"
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden>
              <Plus className="size-3.5" />
            </span>
            {t("shell.platformNav.create")}
          </Link>
          {PLATFORM_PRIMARY_NAV.filter((item) => item.id !== "create").map((item) =>
            link(
              item.id,
              "flex h-10 items-center gap-3 rounded-(--radius-pill) px-3 text-body font-medium text-muted-foreground transition-colors duration-fast hover:bg-active/50 hover:text-foreground motion-reduce:transition-none aria-[current=page]:bg-active aria-[current=page]:text-foreground pointer-coarse:h-11 forced-colors:aria-[current=page]:outline-2 forced-colors:aria-[current=page]:-outline-offset-2 forced-colors:aria-[current=page]:outline-[Highlight]",
              false,
            ),
          )}
        </nav>
        <div className="mt-auto flex flex-col gap-1 px-3 pb-3 pt-6 text-meta">
          <div className="flex flex-col gap-2 px-2 pb-2">
            <CapabilityIndicator capabilities={capabilities} locale={locale} />
            {showOpsCredits ? <OpsCreditsCluster locale={locale} /> : null}
            <Link
              href={ACCOUNT_HREF}
              prefetch={false}
              data-testid="videos-left"
              className={cn("underline-offset-4 hover:underline", left > 0 ? "text-muted-foreground hover:text-foreground" : "text-gold")}
            >
              {videosLeft}
            </Link>
          </div>
          <AccountMenu placement="sidebar" {...account} />
        </div>
      </aside>

      {/* 当前这一格：字加重，顶沿一道 2px 的墨线；高对比度下颜色都被系统换掉，改画一圈边 */}
      {/* 手机：顶上只有标识和账号，跟着页面滚走；导航在底部固定成一排。窗口矮（横放、放大）时那一排回到顶上这一行里，不再固定 */}
      <header className="flex h-14 shrink-0 items-center gap-3 px-4 desk:hidden">
        <Link href="/app/create" prefetch={false} className="flex h-11 shrink-0 items-center" aria-label={copy.home}>
          <Logo height={20} />
        </Link>
        <nav
          data-shell-tabs
          aria-label={t("shell.platformShell.primaryNav")}
          className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-background pb-[env(safe-area-inset-bottom)] squat:static squat:flex-1 squat:border-0 squat:pb-0"
        >
          {TAB_IDS.map((id) =>
            link(
              id,
              "relative flex h-16 min-w-0 flex-auto flex-col items-center justify-center gap-1 px-1 text-center text-meta font-medium leading-[1.15] text-muted-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-5 aria-[current=page]:after:top-0 aria-[current=page]:after:h-0.5 aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-foreground squat:h-11 squat:flex-row squat:gap-2 squat:after:hidden forced-colors:aria-[current=page]:outline-2 forced-colors:aria-[current=page]:-outline-offset-2 forced-colors:aria-[current=page]:outline-[Highlight]",
              true,
            ),
          )}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 text-meta">
          <CapabilityIndicator capabilities={capabilities} locale={locale} />
          <AccountMenu placement="head" {...account} />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 pb-(--shell-tabs) outline-none">
        <div className="x-page">{children}</div>
      </main>

      <SessionEndedDialog email={email} />
    </div>
  );
}
