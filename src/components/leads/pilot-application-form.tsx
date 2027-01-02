"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reveal } from "@/components/ui/reveal";
import { Textarea } from "@/components/ui/textarea";
import { StatusTick } from "@/components/exchange/status-tick";
import type { Locale } from "@/i18n/config";
import {
  MONTHLY_LEAD_SPEND,
  PILOT_CONSENT_VERSION,
  fillGrowth,
  getGrowthCopy,
} from "@/i18n/growth-copy";
import { PHONE_MAX_LENGTH } from "@/lib/leads/phone";
import { ConsentCheckbox, Field, FormAlert, HoneypotField } from "./form-fields";
import { NativeSelect } from "@/components/ui/native-select";
import { compact, sendJson } from "./leads-api";

const EMPTY = {
  name: "",
  company: "",
  industry: "",
  city: "",
  email: "",
  phone: "",
  whatsapp: "",
  wechat: "",
  website: "",
  monthlyLeadSpend: "",
  message: "",
};

type FormState = typeof EMPTY;
type ContactField = "email" | "phone" | "whatsapp" | "wechat";

/// 服务端说的原因 → 表单里的哪一栏
const FIELD_OF: Record<string, ContactField | undefined> = {
  contact_required: "email",
  email_invalid: "email",
  phone_invalid: "phone",
  whatsapp_invalid: "whatsapp",
  wechat_invalid: "wechat",
};

/**
 * 公开首页「申请 30 天试点」：至少一种联系方式 + 同意（带版本号）。
 * 蜜罐字段 faxNumber 由服务端识别；限流与故障时给出备用邮箱（有配置才给）。
 */
export function PilotApplicationForm({
  locale,
  fallbackEmail,
  accountEmail = null,
}: {
  locale: Locale;
  fallbackEmail: string | null;
  accountEmail?: string | null;
}) {
  const copy = getGrowthCopy(locale).pilotForm;
  const spendCopy = getGrowthCopy(locale).spend;
  const [form, setForm] = useState<FormState>({ ...EMPTY, email: accountEmail ?? "" });
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  /// 说得出是哪一栏的，写在那一栏下面；别的写在按钮上方
  const [error, setError] = useState<{ text: string; field: ContactField | null } | null>(null);

  const set = (key: keyof FormState) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setError((current) => (current?.field ? null : current));
  };

  const hasContact = [form.email, form.phone, form.whatsapp, form.wechat].some((value) => value.trim());

  function messageFor(reason: string, email?: string): string {
    const withContact = (text: string) => {
      const contact = email ?? fallbackEmail;
      return contact ? `${text} ${fillGrowth(copy.rateLimitedContact, { email: contact })}` : text;
    };
    if (reason === "contact_required") return copy.contactRequired;
    if (reason === "consent_required") return copy.consentRequired;
    const field = FIELD_OF[reason];
    if (field) return copy.fieldInvalid[field];
    if (reason === "invalid") return copy.invalid;
    if (reason === "rate_limited") return withContact(copy.rateLimited);
    return withContact(copy.genericError);
  }

  /** 写清楚为什么没提交，并把光标送到要改的那一栏。 */
  function refuse(reason: string, email?: string) {
    const field = FIELD_OF[reason] ?? null;
    setError({ text: messageFor(reason, email), field });
    const target = field ?? (reason === "consent_required" ? "consent" : null);
    if (target) reveal(`pilot-${target}`, { focus: true, block: "center" });
  }

  const problemOf = (field: ContactField) => (error?.field === field ? error.text : null);
  const contactInput = (field: ContactField) => ({
    id: `pilot-${field}`,
    value: form[field],
    onChange: set(field),
    "aria-invalid": error?.field === field,
    "aria-describedby": error?.field === field ? `pilot-${field}-problem` : undefined,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!hasContact) return refuse("contact_required");
    if (!consent) return refuse("consent_required");
    setState("submitting");
    const result = await sendJson("/api/public/pilot-applications", "POST", {
      ...compact(form),
      monthlyLeadSpend: form.monthlyLeadSpend || null,
      locale,
      consent: true,
      consentVersion: PILOT_CONSENT_VERSION,
      faxNumber: honeypot,
    });
    if (result.ok) {
      setState("done");
      return;
    }
    setState("idle");
    refuse(result.reason, result.fallbackEmail);
  }

  if (state === "done") {
    return (
      <div role="status" className="space-y-3 px-6 py-10" data-pilot-application="submitted">
        <StatusTick entity="submission" state="received" locale={locale} />
        <p className="text-body text-muted-foreground">{copy.successBody}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} aria-label={copy.label} className="relative min-w-0 space-y-5 p-5 sm:p-6" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pilot-name" label={copy.name}>
          <Input id="pilot-name" value={form.name} onChange={set("name")} autoComplete="name" maxLength={80} />
        </Field>
        <Field id="pilot-company" label={copy.company}>
          <Input id="pilot-company" value={form.company} onChange={set("company")} autoComplete="organization" maxLength={120} />
        </Field>
        <Field id="pilot-industry" label={copy.industry}>
          <Input id="pilot-industry" value={form.industry} onChange={set("industry")} placeholder={copy.industryPlaceholder} maxLength={80} />
        </Field>
        <Field id="pilot-city" label={copy.city}>
          <Input id="pilot-city" value={form.city} onChange={set("city")} autoComplete="address-level2" maxLength={80} />
        </Field>
      </div>

      <fieldset className="space-y-3 rounded-(--radius-md) border border-border p-4">
        <legend className="px-1 text-meta font-medium text-foreground">{copy.contactGroup}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pilot-email" label={copy.email} problem={problemOf("email")}>
            <Input {...contactInput("email")} type="email" autoComplete="email" maxLength={254} />
          </Field>
          <Field id="pilot-phone" label={copy.phone} problem={problemOf("phone")}>
            <Input {...contactInput("phone")} type="tel" autoComplete="tel" maxLength={PHONE_MAX_LENGTH} />
          </Field>
          <Field id="pilot-whatsapp" label={copy.whatsapp} problem={problemOf("whatsapp")}>
            <Input {...contactInput("whatsapp")} type="tel" maxLength={32} />
          </Field>
          {/* 微信只问看中文页的人：英文、法文页的商家多半没有，多一格只会让人犹豫 */}
          {locale === "zh-CN" ? (
            <Field id="pilot-wechat" label={copy.wechat} problem={problemOf("wechat")}>
              <Input {...contactInput("wechat")} maxLength={40} />
            </Field>
          ) : null}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pilot-website" label={copy.website}>
          <Input id="pilot-website" value={form.website} onChange={set("website")} autoComplete="url" maxLength={200} />
        </Field>
        <Field id="pilot-spend" label={copy.spend}>
          <NativeSelect id="pilot-spend" value={form.monthlyLeadSpend} onChange={set("monthlyLeadSpend")}>
            <option value="">{copy.spendPlaceholder}</option>
            {MONTHLY_LEAD_SPEND.map((key) => (
              <option key={key} value={key}>
                {spendCopy[key]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field id="pilot-message" label={copy.message}>
        <Textarea id="pilot-message" value={form.message} onChange={set("message")} maxLength={1000} className="min-h-20" />
      </Field>

      <HoneypotField name="faxNumber" label={copy.honeypot} value={honeypot} onChange={setHoneypot} />

      <ConsentCheckbox id="pilot-consent" checked={consent} onChange={setConsent}>
        {copy.consent}
      </ConsentCheckbox>

      {error && !error.field ? <FormAlert tone="error">{error.text}</FormAlert> : null}

      {/* 一页一枚实心主钮：首页的实心钮是英雄区的「免费试做」，陪跑申请是第二条路，提交用描边 */}
      <Button type="submit" variant="outline" busy={state === "submitting"} className="w-full">
        {state === "submitting" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {state === "submitting" ? copy.submitting : copy.submit}
      </Button>
    </form>
  );
}
