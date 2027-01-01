import { BrandBar } from "@/components/layout/brand-bar";
import { publicHref } from "@/i18n/public-address";
import { getPublicAddress, getServerLocale } from "@/i18n/server";

/** 不用登录、没有侧栏的页面：隐私政策、服务条款。 */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [locale, address] = await Promise.all([getServerLocale(), getPublicAddress()]);
  return (
    <div className="min-h-full bg-background text-foreground">
      <BrandBar locale={locale} href={publicHref(address, "/")} />
      <main>{children}</main>
    </div>
  );
}
