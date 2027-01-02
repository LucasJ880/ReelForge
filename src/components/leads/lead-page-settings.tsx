"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { useContactEmail } from "@/components/providers/contact-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { LOCALE_LABELS, PUBLISHED_LOCALES, type Locale } from "@/i18n/config";
import { fillGrowth, getGrowthCopy } from "@/i18n/growth-copy";
import { PHONE_MAX_LENGTH } from "@/lib/leads/phone";
import { Field, FormAlert } from "./form-fields";
import { sendJson } from "./leads-api";

export type LeadPageDisplay = {
  businessName: string;
  headline: string;
  intro: string;
  services: string[];
  phone: string;
  region: string;
  locale: Locale | "";
};

/**
 * 还没开通时的那一颗「申请开通」：只记时间、提醒我们这边的人；开通和地址由我们给。
 * 申请过了就写已申请，不让再点。没发出去的话说清楚，并写上能直接写信的地址。
 */
export function LeadPageRequest({ locale, requestedAt }: { locale: Locale; requestedAt: string | null }) {
  const copy = getGrowthCopy(locale).leads;
  const contact = useContactEmail();
  const { refreshPage } = usePageRefresh();
  const [requesting, setRequesting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function requestActivation() {
    setFailed(false);
    setRequesting(true);
    const result = await sendJson("/api/leads/page/activation-request", "POST", {});
    setRequesting(false);
    if (result.ok) refreshPage();
    else setFailed(true);
  }

  if (requestedAt) return <p role="status">{copy.pageRequested}</p>;
  return (
    <div className="space-y-3">
      <Button type="button" busy={requesting} onClick={() => void requestActivation()}>
        {requesting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {requesting ? copy.pageRequesting : copy.pageRequest}
      </Button>
      {failed ? (
        <p role="alert" className="text-pretty text-meta text-danger">
          {copy.pageRequestFailed} <a href={`mailto:${contact}`} className="underline underline-offset-4">{contact}</a>
        </p>
      ) : null}
    </div>
  );
}

/** 询盘页上写什么：店名、标题、介绍、服务项、电话、地区、默认语言。商家自己改；地址和开通不在这里。 */
export function LeadPageForm({ locale, display, live }: { locale: Locale; display: LeadPageDisplay; live: boolean }) {
  const growth = getGrowthCopy(locale);
  const copy = growth.leads;
  const contact = useContactEmail();
  const { refreshPage } = usePageRefresh();
  const [form, setForm] = useState({ ...display, services: display.services.join("\n") });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setNotice(null);
    setBusy(true);
    const result = await sendJson("/api/leads/page", "PUT", {
      businessName: form.businessName,
      headline: form.headline,
      intro: form.intro,
      services: form.services
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 12),
      phone: form.phone,
      region: form.region,
      locale: form.locale || null,
    });
    setBusy(false);
    if (!result.ok) {
      return setNotice({ tone: "error", text: result.reason === "phone_invalid" ? growth.leadForm.phoneInvalid : copy.actionFailed });
    }
    setNotice({ tone: "info", text: copy.pageSaved });
    refreshPage();
  }

  return (
    <>
      <form onSubmit={save} aria-label={copy.pageTitle} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="page-business" label={copy.pageBusinessName}>
            <Input id="page-business" value={form.businessName} onChange={set("businessName")} maxLength={80} />
          </Field>
          <Field id="page-headline" label={copy.pageHeadline}>
            <Input id="page-headline" value={form.headline} onChange={set("headline")} placeholder={growth.leadPage.defaultHeadline} maxLength={120} />
          </Field>
          <Field id="page-phone" label={copy.pagePhone}>
            <Input id="page-phone" type="tel" value={form.phone} onChange={set("phone")} maxLength={PHONE_MAX_LENGTH} />
          </Field>
          <Field id="page-region" label={copy.pageRegion}>
            <Input id="page-region" value={form.region} onChange={set("region")} maxLength={80} />
          </Field>
        </div>
        <Field id="page-intro" label={copy.pageIntro}>
          <Textarea id="page-intro" value={form.intro} onChange={set("intro")} placeholder={growth.leadPage.defaultIntro} maxLength={600} className="min-h-16" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="page-services" label={copy.pageServices} hint={copy.pageServicesHint}>
            <Textarea id="page-services" value={form.services} onChange={set("services")} className="min-h-24" />
          </Field>
          <Field id="page-locale" label={copy.pageLocale}>
            <NativeSelect id="page-locale" value={form.locale} onChange={set("locale")}>
              <option value="">{copy.pageLocaleAuto}</option>
              {PUBLISHED_LOCALES.map((code) => (
                <option key={code} value={code}>
                  {LOCALE_LABELS[code]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <Button type="submit" variant="outline" busy={busy}>
          {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {busy ? copy.saving : copy.pageSave}
        </Button>
      </form>
      {live ? <p className="text-pretty text-meta text-muted-foreground">{fillGrowth(copy.pageAdminOnly, { contact })}</p> : null}
    </>
  );
}
