import { Loader2 } from "lucide-react";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";

/** 换页时等数据的那一会儿。先空着，过了三分之一秒还没好才出这一行：快的时候不闪。 */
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
