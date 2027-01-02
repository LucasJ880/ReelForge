import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { BRAND_COPY } from "@/components/brand/brand-copy";
import { YourBrand } from "@/components/brand/your-brand";
import { WorkspacePage, workspaceNavTitle } from "@/components/exchange/page-header";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { LANDING_SCRIPT_SAMPLE } from "@/lib/config/landing-media";
import { db } from "@/lib/db";
import { listShopBrands } from "@/lib/services/workspace-brand-package-service";

export const dynamic = "force-dynamic";

/// 商家选定的那张开场画面
const OPENING_FRAME = { isCurrent: true, status: "SUCCEEDED", outputUrl: { not: null } } as const;

export async function generateMetadata() {
  return { title: `${workspaceNavTitle("brands", await getServerLocale())} · Aivora` };
}

/** 你的品牌：视频结尾和角上带的那几样。这一页就是表单，旁边是成片最后两秒的样子。 */
export default async function YourBrandPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/brands");
  const userId = session.user.id;
  const [brands, workspace, newestPicture, locale] = await Promise.all([
    listShopBrands(userId),
    db.workspace.findUnique({ where: { ownerId: userId }, select: { name: true } }),
    /// 预览里垫这家店最新一条视频的开场画面（干净的那张，不带字幕）；没有、或者读不到，就用首页那条样片，不挡这一页
    db.storyboardRun
      .findFirst({
        where: { userId, videoBriefId: { not: null }, frames: { some: OPENING_FRAME } },
        orderBy: { createdAt: "desc" },
        select: { frames: { where: OPENING_FRAME, orderBy: { ordinal: "asc" }, take: 1, select: { outputUrl: true } } },
      })
      .then((run) => run?.frames[0]?.outputUrl ?? null)
      .catch(() => null),
    getServerLocale(),
  ]);
  return (
    <WorkspacePage nav="brands" locale={locale} subtitle={BRAND_COPY[locale].subtitle} primaryAction={null}>
      <YourBrand initialBrands={brands} shopName={workspace?.name ?? ""} scene={{ url: newestPicture ?? LANDING_SCRIPT_SAMPLE.openingFrame, own: newestPicture !== null }} />
    </WorkspacePage>
  );
}
