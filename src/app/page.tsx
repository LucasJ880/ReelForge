import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ShowroomLanding } from "@/components/landing/showroom-landing";
import { getServerLocale } from "@/i18n/server";
import { contactEmail } from "@/lib/config/contact";

export const dynamic = "force-dynamic";

/**
 * Routing matrix（1025 起）:
 *  - 未登录 → 公开首页：主行动「免费试做 3 条」→ 注册；次行动「看样片」/「一起试 30 天」→ 本页锚点。
 *    标题和说明由根布局给（site-metadata.ts：全站缺省就是首页这一份）
 *  - userType=BUSINESS → /business
 *  - userType=PERSONAL → /personal
 *  - userType=OPERATOR / SUPER_ADMIN → /app（旧中台 2026-10-28 删除；最后一页帧质检运维页 2026-11-16 随质检一起删）
 *  - userType=null（罕见，迁移后存量账号）→ /app
 *  - 地址带 pilot 参数（PILOT_APPLY_HREF：条数用完时点过来的）→ 登录着也照样给看首页，申请表在这一页，直接摊开
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);

  const pilot = (await searchParams).pilot !== undefined;
  if (session && !pilot) {
    const userType = session.user.userType;
    switch (userType) {
      case "BUSINESS":
        redirect("/business");
      case "PERSONAL":
        redirect("/personal");
      default:
        redirect("/app");
    }
  }

  const locale = await getServerLocale();
  return <ShowroomLanding locale={locale} fallbackEmail={contactEmail()} accountEmail={session?.user.email ?? null} pilotOpen={pilot} />;
}
