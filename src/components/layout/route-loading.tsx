import { Loader2 } from "lucide-react";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";

/**
 * 换页时等数据的那一会儿。先空着，过了三分之一秒还没好才出这一行：快的时候不闪。
 * 只占半屏高，别做成和页面一样长的骨架：它要是只比窗口高一点，手机上旧的滚动位置会被压到几十像素，
 * Next 看新页面的开头还在窗口里就不把页面滚回去，正文到了人却停在半截甚至页尾（740–800px 高的手机上出过）。
 */
export async function RouteLoading() {
  return (
    <div
      role="status"
      data-route-state="loading"
      className="x-late flex min-h-[50vh] items-center justify-center gap-2.5 text-body text-muted-foreground"
    >
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {getPlatformCopy(await getServerLocale()).loading}
    </div>
  );
}
