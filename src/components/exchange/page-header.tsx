import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export type PageHeaderProps = {
  /** 一级页面是菜单上那个词（用 WorkspacePage 传 nav）；详情页是这一条的名字。 */
  title: React.ReactNode;
  /** 一句话：这一页能做什么。最宽 64 个字符。 */
  subtitle?: React.ReactNode;
  /** 标题下的状态 / 元信息行（详情页：状态记号、时长）。 */
  meta?: React.ReactNode;
  /** 主行动：一页一枚实心主钮。没有也要显式写 `null`，免得随手漏掉。 */
  primaryAction: React.ReactNode | null;
  /** 次要行动（描边钮），排在主行动前面。 */
  secondaryActions?: React.ReactNode;
};

/** 页头：标题、一句话、右边的行动。上面不加小字，标题自己说清楚；数字格已经撤掉。 */
export function PageHeader({ title, subtitle, meta, primaryAction, secondaryActions }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between" data-page-header>
      <div className="min-w-0 max-w-4xl space-y-2">
        {/* 能接住焦点：最后一份没开拍的脚本移除之后，那一栏没了，焦点落在这里 */}
        <h1 tabIndex={-1} className="x-display outline-none">{title}</h1>
        {meta ? <div className="text-meta text-muted-foreground">{meta}</div> : null}
        {subtitle ? <p className="max-w-[64ch] text-pretty text-muted-foreground">{subtitle}</p> : null}
      </div>
      {primaryAction || secondaryActions ? (
        <div data-slot="actions" className="flex shrink-0 flex-wrap items-center gap-2">
          {secondaryActions}
          {primaryAction}
        </div>
      ) : null}
    </header>
  );
}

/** 菜单上的一级页面（与 platform-shell 的导航同一组 id）。 */
export type WorkspaceNavId = "create" | "library" | "products" | "brands" | "leads";

/** 页面标题 = 菜单上的名字：从同一本字典取，菜单改名，页面标题和浏览器标签跟着改。 */
export function workspaceNavTitle(nav: WorkspaceNavId, locale: Locale): string {
  return getDictionary(locale).shell.platformNav[nav];
}

/**
 * 一级页面的骨架：页头加正文。标题只能是菜单上的名字（传 `nav`，不收自由文本）。
 * 纯展示：不引服务端模块，服务端页面和 'use client' 组件都能用。
 */
export function WorkspacePage({
  nav,
  locale,
  children,
  testId,
  ...header
}: Omit<PageHeaderProps, "title"> & {
  nav: WorkspaceNavId;
  locale: Locale;
  children?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="x-stack min-w-0" data-workspace-page={nav} data-testid={testId}>
      <PageHeader title={workspaceNavTitle(nav, locale)} {...header} />
      {children}
    </div>
  );
}
