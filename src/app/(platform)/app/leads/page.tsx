import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ChevronDown, ExternalLink } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { WorkspacePage } from "@/components/exchange/page-header";
import { SectionHead } from "@/components/exchange/section-head";
import { Button } from "@/components/ui/button";
import { LeadsBoard, type LeadRow } from "@/components/leads/leads-board";
import { ManualLeadForm } from "@/components/leads/manual-lead-form";
import { TrackedLinksPanel } from "@/components/leads/tracked-links-panel";
import { LeadPageForm, LeadPageRequest } from "@/components/leads/lead-page-settings";
import { LeadAdminPanel } from "@/components/leads/lead-admin-panel";
import { PilotApplicationsTable } from "@/components/leads/pilot-applications-table";
import { getServerLocale } from "@/i18n/server";
import { getGrowthCopy } from "@/i18n/growth-copy";
import {
  listLeadPageWorkspaces,
  listPilotApplications,
  loadLeadsDashboard,
  parseLeadPageConfig,
} from "@/lib/services/lead-service";
import { leadPagePath, publicBaseUrl } from "@/lib/services/tracked-link-service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const copy = getGrowthCopy(await getServerLocale()).leads;
  return { title: `${copy.title} · Aivora` };
}

/**
 * 询盘：询盘页还没开通、也没有询盘时，只摆用得上的——它是什么、客人看到的样子、申请开通，页面内容可以先填（折着）。
 * 开通之后：询盘列表在最前，再是追踪链接和手工登记，页面设置折在最后。
 * 超管额外看到试点申请只读列表与询盘页开通面板。
 */
export default async function LeadsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/leads");
  const isSuperAdmin = session.user.role === "SUPER_ADMIN";

  const [locale, workspace, requestHeaders] = await Promise.all([
    getServerLocale(),
    db.workspace.findUnique({
      where: { ownerId: session.user.id },
      select: { id: true, name: true, publicSlug: true, leadPageEnabled: true, leadPageConfig: true, leadPageRequestedAt: true },
    }),
    headers(),
  ]);
  if (!workspace) throw new Error("默认 Workspace 不存在");

  const [dashboard, pilotApplications, activePages] = await Promise.all([
    loadLeadsDashboard(workspace.id),
    isSuperAdmin ? listPilotApplications(100) : Promise.resolve([]),
    isSuperAdmin ? listLeadPageWorkspaces() : Promise.resolve([]),
  ]);

  const growth = getGrowthCopy(locale);
  const copy = growth.leads;
  const baseUrl = publicBaseUrl(requestHeaders);
  const config = parseLeadPageConfig(workspace.leadPageConfig);
  const pagePath = workspace.leadPageEnabled && workspace.publicSlug ? leadPagePath(workspace.publicSlug) : null;

  const leads: LeadRow[] = dashboard.leads.map((lead) => ({
    ...lead,
    contactedAt: lead.contactedAt?.toISOString() ?? null,
    bookedAt: lead.bookedAt?.toISOString() ?? null,
    wonAt: lead.wonAt?.toISOString() ?? null,
    verifiedAt: lead.verifiedAt?.toISOString() ?? null,
    createdAt: lead.createdAt.toISOString(),
  }));
  const pageForm = (
    <details className="group border-t border-border pt-4" data-testid="lead-page-settings">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-(--radius-sm) font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 transition-transform duration-fast group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        {pagePath ? copy.pageTitle : copy.pagePrepare}
      </summary>
      <div className="mt-4 max-w-3xl space-y-4">
        <LeadPageForm
          locale={locale}
          live={pagePath !== null}
          display={{
            businessName: config.businessName ?? "",
            headline: config.headline ?? "",
            intro: config.intro ?? "",
            services: config.services ?? [],
            phone: config.phone ?? "",
            region: config.region ?? "",
            locale: config.locale ?? "",
          }}
        />
      </div>
    </details>
  );

  return (
    <WorkspacePage
      nav="leads"
      locale={locale}
      testId="leads-page"
      subtitle={pagePath || leads.length > 0 ? copy.subtitle : undefined}
      primaryAction={null}
      secondaryActions={
        pagePath ? (
          <Button render={<a href={pagePath} target="_blank" rel="noreferrer" />} variant="outline">
            {copy.openPage}
            <ExternalLink aria-hidden />
          </Button>
        ) : undefined
      }
    >
      {pagePath || leads.length > 0 ? (
        <>
          <section aria-label={copy.listTitle} className="space-y-3">
            <SectionHead title={copy.listTitle} count={leads.length} hint={copy.listHint} />
            <LeadsBoard locale={locale} leads={leads} />
          </section>
          <div className="grid min-w-0 gap-10 xl:grid-cols-2">
            <section aria-label={copy.linksTitle} className="min-w-0 space-y-3">
              <SectionHead title={copy.linksTitle} count={dashboard.links.length} hint={copy.linksHint} />
              <TrackedLinksPanel locale={locale} baseUrl={baseUrl} enabled={pagePath !== null} links={dashboard.links} />
            </section>
            <section aria-label={copy.manualTitle} className="min-w-0 space-y-3">
              <SectionHead title={copy.manualTitle} hint={copy.manualHint} />
              <ManualLeadForm locale={locale} />
            </section>
          </div>
          {pagePath ? null : <LeadPageRequest locale={locale} requestedAt={workspace.leadPageRequestedAt?.toISOString() ?? null} />}
        </>
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,34rem)_auto] lg:gap-16" data-testid="lead-page-offer">
          <div className="space-y-5">
            <p className="max-w-[64ch] text-pretty">{copy.pageWhat}</p>
            <p className="max-w-[64ch] text-pretty text-muted-foreground">{copy.pageNotEnabledHint}</p>
            <LeadPageRequest locale={locale} requestedAt={workspace.leadPageRequestedAt?.toISOString() ?? null} />
          </div>
          <figure className="w-full max-w-xs">
            {/* 客人那一页的缩样：用的是这家店已经填的内容，没填的用那一页的缺省说法 */}
            <div className="x-panel space-y-3 p-5" aria-hidden="true">
              <p className="text-meta text-muted-foreground">{config.businessName ?? workspace.name}</p>
              <p className="text-subhead font-semibold text-balance">{config.headline ?? growth.leadPage.defaultHeadline}</p>
              <p className="text-meta text-muted-foreground text-pretty">{config.intro ?? growth.leadPage.defaultIntro}</p>
              {[growth.leadForm.name, growth.leadForm.phone, growth.leadForm.service].map((label) => (
                <div key={label} className="space-y-1">
                  <p className="text-meta">{label}</p>
                  <div className="h-9 rounded-(--radius-md) border border-input" />
                </div>
              ))}
              <div className="flex h-10 items-center justify-center rounded-(--radius-pill) bg-primary text-meta font-medium text-primary-foreground">{growth.leadForm.submit}</div>
            </div>
            <figcaption className="mt-3 text-meta text-muted-foreground">{copy.pagePreview}</figcaption>
          </figure>
        </div>
      )}

      {pageForm}

      {isSuperAdmin ? (
        <>
          <section aria-label={growth.admin.pilotTitle} className="space-y-3">
            <SectionHead title={growth.admin.pilotTitle} count={pilotApplications.length} hint={growth.admin.pilotHint} />
            <PilotApplicationsTable
              locale={locale}
              rows={pilotApplications.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))}
            />
          </section>
          <section aria-label={growth.admin.enableTitle} className="space-y-3">
            <SectionHead title={growth.admin.enableTitle} hint={growth.admin.enableHint} />
            <LeadAdminPanel
              locale={locale}
              active={activePages.map(({ requestedAt, ...row }) => ({
                ...row,
                requestedOn: requestedAt?.toISOString().slice(0, 10) ?? null,
              }))}
            />
          </section>
        </>
      ) : null}
    </WorkspacePage>
  );
}
