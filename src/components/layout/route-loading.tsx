import { Loader2 } from "lucide-react";
import { BackToLibrary } from "@/components/library/back-to-library";
import { workspaceNavTitle, type WorkspaceNavId } from "@/components/exchange/page-header";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";
import { GUIDE_PAGE_COPY } from "@/lib/guide/guide-articles";

/**
 * 换页时等数据的那一会儿。那一行字先空着，过了三分之一秒还没好才出来：快的时候不闪。
 * 只占半屏高，别做成和页面一样长的骨架：它要是只比窗口高一点，手机上旧的滚动位置会被压到几十像素，
 * Next 看新页面的开头还在窗口里就不把页面滚回去，正文到了人却停在半截甚至页尾（740–800px 高的手机上出过）。
 */
export async function RouteLoading() {
  return <Opening height="min-h-[50vh]" text={getPlatformCopy(await getServerLocale()).loading} />;
}

function Opening({ height, text }: { height: string; text: string }) {
  return (
    <div role="status" data-route-state="loading" className={`x-late flex ${height} items-center justify-center gap-2.5 text-body text-muted-foreground`}>
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {text}
    </div>
  );
}

/**
 * 菜单上每一页自己的那一份：标题马上就在它最后的位置上（不然每换一页都先空三分之一秒），下面才是晚出来的那一行。
 * 标题和页面用的是同一个来源，所以正文到了标题不动。
 */
async function TitledLoading({ title }: { title: (locale: Awaited<ReturnType<typeof getServerLocale>>) => string }) {
  const locale = await getServerLocale();
  return (
    <div className="x-stack min-w-0">
      <h1 className="x-display">{title(locale)}</h1>
      <Opening height="min-h-[36vh]" text={getPlatformCopy(locale).loading} />
    </div>
  );
}

const forNav = (nav: WorkspaceNavId) =>
  function NavLoading() {
    return <TitledLoading title={(locale) => workspaceNavTitle(nav, locale)} />;
  };

export const CreateLoading = forNav("create");
export const LibraryLoading = forNav("library");
export const ProductsLoading = forNav("products");
export const BrandsLoading = forNav("brands");

export function GuideLoading() {
  return <TitledLoading title={(locale) => GUIDE_PAGE_COPY[locale].title} />;
}

export function AccountLoading() {
  return <TitledLoading title={(locale) => getPlatformCopy(locale).shell.account} />;
}

/** 一条视频的那一页：名字要等数据，先给回成品库的路。 */
export async function VideoLoading() {
  const copy = getPlatformCopy(await getServerLocale());
  return (
    <div className="x-stack min-w-0">
      <div>
        <BackToLibrary label={copy.library.back} />
      </div>
      <Opening height="min-h-[36vh]" text={copy.loading} />
    </div>
  );
}
