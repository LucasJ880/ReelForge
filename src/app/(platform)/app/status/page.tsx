import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { LocalTime } from "@/components/exchange/local-time";
import { StatusTick } from "@/components/exchange/status-tick";
import type { Locale } from "@/i18n/config";
import { listOf, plural, type PluralForms } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { FEATURES } from "@/lib/capabilities/registry";
import { getCapabilitiesFor } from "@/lib/services/capability-status-service";
import { troubledCapabilities } from "./trouble";

export const dynamic = "force-dynamic";

/**
 * 这一页开头那句话，和下面两段的小标题。别的词（上次检查、影响……）沿用 platform-copy 的 status。
 * 有一项还没检查过，就不说「一切正常」：下面那一行写着「还没检查」，两句对不上。
 */
const COPY: Record<Locale, { allGood: string; checkedGood: string; trouble: PluralForms; restWorks: string; everything: string }> = {
  "en-US": {
    allGood: "Everything is working.",
    checkedGood: "No problems found in the parts we’ve checked.",
    trouble: { one: "{n} thing isn’t working as it should right now.", other: "{n} things aren’t working as they should right now." },
    restWorks: "Everything else works.",
    everything: "Each part, one by one",
  },
  "fr-CA": {
    allGood: "Tout fonctionne.",
    checkedGood: "Aucun problème dans les services que nous avons vérifiés.",
    trouble: { one: "{n}\u00a0service ne fonctionne pas comme il faut en ce moment.", other: "{n}\u00a0services ne fonctionnent pas comme il faut en ce moment." },
    restWorks: "Tout le reste fonctionne.",
    everything: "Chaque service, un par un",
  },
  "zh-CN": {
    allGood: "现在一切正常。",
    checkedGood: "检查过的几项都正常。",
    trouble: { other: "现在有 {n} 项不太正常。" },
    restWorks: "其余的都正常。",
    everything: "逐项看",
  },
};

/** 浏览器标签页的标题 */
export async function generateMetadata() {
  return { title: `${getPlatformCopy(await getServerLocale()).status.title} · Aivora` };
}

/**
 * 服务状态：先一句话——都正常，还是哪几项不正常、从什么时候起、对你意味着什么；逐项的明细在下面。
 * 侧栏只在有东西暂停时才指到这里，指南里也有一条。服务端取数（永不抛出）。
 */
export default async function ServiceStatusPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/status");
  const [locale, capabilities] = await Promise.all([getServerLocale(), getCapabilitiesFor(session.user.role)]);
  const words = getPlatformCopy(locale).status;
  const copy = COPY[locale];
  /// 没开通的邮件通知不摆给商家看：摆一张「未开通」只会让人以为哪里坏了
  const items = capabilities.items.filter((item) => !(item.key === "email" && item.status === "not_configured"));
  const troubled = troubledCapabilities(items);
  const good = items.some((item) => item.reason === "unchecked") ? copy.checkedGood : copy.allGood;

  return (
    <div className="x-stack min-w-0 max-w-3xl" data-testid="service-status">
      <header className="space-y-3">
        <h1 className="x-display">{words.title}</h1>
        <p className="text-title font-semibold text-pretty" data-testid="status-headline">
          {troubled.length === 0 ? good : plural(locale, troubled.length, copy.trouble)}
        </p>
        {capabilities.lastCheckedAt ? (
          <p className="text-meta text-muted-foreground">
            {words.lastChecked} <LocalTime iso={capabilities.lastCheckedAt} locale={locale} variant="relative" />
          </p>
        ) : null}
      </header>

      {troubled.length > 0 ? (
        <ul className="space-y-6" data-testid="status-trouble">
          {troubled.map((item) => (
            <li key={item.key} data-capability={item.key} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="text-subhead font-semibold">{item.label[locale]}</h2>
                <StatusTick entity="capability" state={item.status} locale={locale} />
                {item.failingSince ? (
                  <span className="text-meta text-muted-foreground">
                    {words.failingSince} <LocalTime iso={item.failingSince} locale={locale} variant="datetime" />
                  </span>
                ) : null}
              </div>
              <p className="max-w-[64ch] text-pretty">{item.message[locale]}</p>
              {item.features.length > 0 ? (
                <p className="text-meta text-muted-foreground text-pretty">
                  {words.affects} {listOf(locale, item.features.map((feature) => FEATURES[feature].label[locale]))}
                </p>
              ) : null}
            </li>
          ))}
          <li className="text-muted-foreground">{copy.restWorks}</li>
        </ul>
      ) : null}

      <section aria-labelledby="status-everything" className="space-y-2">
        <h2 id="status-everything" className="text-subhead font-semibold">{copy.everything}</h2>
        <ul className="x-panel divide-y divide-border px-5">
          {items.map((item) => (
            <li key={item.key} data-capability={item.key} data-status={item.status} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
              <span className="min-w-0 flex-1 basis-40">{item.label[locale]}</span>
              <span className="text-meta text-muted-foreground">
                {item.checkedAt ? (
                  <>
                    {words.checkedAt} <LocalTime iso={item.checkedAt} locale={locale} variant="relative" />
                  </>
                ) : (
                  words.neverChecked
                )}
              </span>
              {/* 没检查过的只说还没检查，不替它写「正常」 */}
              {item.reason === "unchecked" ? null : <StatusTick entity="capability" state={item.status} locale={locale} />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
