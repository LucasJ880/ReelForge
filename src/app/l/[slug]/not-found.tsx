import type { Metadata } from "next";
import { LOCALE_TAG } from "@/i18n/config";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: getGrowthCopy(await getServerLocale()).leadPage.gone.title, robots: { index: false } };
}

/**
 * 询盘页打不开（地址不对，或商家停用了）。来的人是商家的客人：只说这一页没有了、去找给链接的那家店。
 * 不摆 Aivora 的标识和「做一条视频」的按钮——他不是来用 Aivora 的。
 */
export default async function LeadPageGone() {
  const locale = await getServerLocale();
  const copy = getGrowthCopy(locale).leadPage.gone;
  return (
    <main lang={LOCALE_TAG[locale].html} className="flex min-h-screen items-center justify-center bg-background px-5 py-16 text-foreground">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="x-display">{copy.title}</h1>
        <p className="text-body text-muted-foreground text-pretty">{copy.body}</p>
      </div>
    </main>
  );
}
