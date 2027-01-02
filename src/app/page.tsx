import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ShowroomLanding } from "@/components/landing/showroom-landing";
import { getServerLocale } from "@/i18n/server";
import { contactEmail } from "@/lib/config/contact";

export const dynamic = "force-dynamic";

/**
 * 公开首页。登录着的人直接进创作页；地址带 pilot 参数（PILOT_APPLY_HREF：条数用完时点过来的）的除外，
 * 申请表在这一页，直接摊开。标题和说明由根布局给（site-metadata.ts：全站缺省就是首页这一份）。
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);

  const pilot = (await searchParams).pilot !== undefined;
  if (session && !pilot) redirect("/app/create");

  const locale = await getServerLocale();
  return <ShowroomLanding locale={locale} fallbackEmail={contactEmail()} accountEmail={session?.user.email ?? null} pilotOpen={pilot} />;
}
