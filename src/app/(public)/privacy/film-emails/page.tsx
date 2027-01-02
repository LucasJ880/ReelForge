import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getFilmEmailCopy, toEmailLocale, type EmailLocale } from "@/i18n/film-email-copy";
import { getServerLocale } from "@/i18n/server";
import { contactEmail } from "@/lib/config/contact";
import {
  areFilmEmailsOff,
  filmEmailSettingsPath,
  readFilmEmailToken,
  setFilmEmailsOff,
} from "@/lib/services/video-notification-service";

/**
 * 成片邮件的开关页：邮件底部的链接落到这里，不用登录（链接签死在账号上）。
 * 打开只是看，按了按钮才改——邮箱的安全扫描会替人点开链接，不能点开就退订。
 */
export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function readQuery(searchParams: PageProps["searchParams"]) {
  const query = await searchParams;
  const read = (name: string) => (typeof query[name] === "string" ? query[name] : "");
  const locale: EmailLocale = toEmailLocale(read("lang")) ?? toEmailLocale(await getServerLocale()) ?? "en-CA";
  return { token: read("t"), locale, notSaved: read("error") === "1" };
}

/// 链接里带着签名：不往外站发 Referer、不进搜索索引。用 same-origin 而不是 no-referrer：
/// 后一种连同站的表单都不带来源，脚本还没到就按下按钮的人会被 Next 当成别的网站拒掉（500）
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { locale } = await readQuery(searchParams);
  return {
    title: getFilmEmailCopy(locale).page.title,
    referrer: "same-origin",
    robots: { index: false, follow: false },
  };
}

export default async function FilmEmailsPage({ searchParams }: PageProps) {
  const { token, locale, notSaved } = await readQuery(searchParams);
  const copy = getFilmEmailCopy(locale).page;
  const contact = contactEmail();
  const userId = readFilmEmailToken(token);
  /// 查不到现在是开是关（表没建、库抖动）就按开着显示：按钮照样能按，存不进去会明说
  const off = userId ? await areFilmEmailsOff(userId).catch(() => false) : false;

  async function save(formData: FormData) {
    "use server";
    const owner = readFilmEmailToken(token);
    const page = filmEmailSettingsPath(token, locale);
    if (!owner) redirect(page);
    const saved = await setFilmEmailsOff(owner, formData.get("off") === "1").then(
      () => true,
      () => false,
    );
    redirect(saved ? page : `${page}&error=1`);
  }

  const withContact = (text: string) => {
    const [before, after] = text.split("{contact}");
    return (
      <>
        {before}
        <a className="text-accent underline underline-offset-4" href={`mailto:${contact}`}>
          {contact}
        </a>
        {after}
      </>
    );
  };

  return (
    <div lang={locale} className="mx-auto max-w-[44rem] space-y-6 px-5 pt-6 pb-20 text-body leading-relaxed sm:pt-12">
      <h1 className="x-display">{copy.title}</h1>
      {userId ? (
        <>
          <p role="status" className="max-w-[58ch] text-pretty">
            {off ? copy.stopped : copy.receiving}
          </p>
          {notSaved ? (
            <p role="alert" className="text-danger">
              {withContact(copy.notSaved)}
            </p>
          ) : null}
          <form action={save}>
            <input type="hidden" name="off" value={off ? "0" : "1"} />
            <Button type="submit" variant={off ? "outline" : "default"} className="h-11">
              {off ? copy.turnOn : copy.turnOff}
            </Button>
          </form>
        </>
      ) : (
        <p className="max-w-[58ch] text-pretty">{withContact(copy.invalid)}</p>
      )}
    </div>
  );
}
