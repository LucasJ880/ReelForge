"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reveal } from "@/components/ui/reveal";
import { Textarea } from "@/components/ui/textarea";
import { StatusTick } from "@/components/exchange/status-tick";
import type { Locale } from "@/i18n/config";
import { PILOT_CONSENT_VERSION, fillGrowth, getGrowthCopy } from "@/i18n/growth-copy";
import { PHONE_MAX_LENGTH } from "@/lib/leads/phone";
import { ConsentCheckbox, Field, FormAlert, HoneypotField } from "./form-fields";
import { compact, sendJson } from "./leads-api";

const EMPTY = { company: "", email: "", phone: "", whatsapp: "", wechat: "", industry: "", name: "", message: "" };

type FormState = typeof EMPTY;
type ContactField = "email" | "phone" | "whatsapp" | "wechat";
type ProblemField = ContactField | "company" | "consent";

const CONTACT_FIELDS: readonly string[] = ["email", "phone", "whatsapp", "wechat"];

/// 服务端说的原因 → 表单里的哪一栏
const FIELD_OF: Record<string, ProblemField | undefined> = {
  company_required: "company",
  contact_required: "email",
  consent_required: "consent",
  email_invalid: "email",
  phone_invalid: "phone",
  whatsapp_invalid: "whatsapp",
  wechat_invalid: "wechat",
};

/// 换语言会整页重开：填到一半的字先记在这个标签页里，重开之后还在；发出去了就清掉
const DRAFT_KEY = "aivora:pilot-draft";

/** 浏览器禁了网站数据时，光是去取存储就会抛错；首页画到一半问这一句，不接住就是整页报错。 */
export function pilotDraftExists(): boolean {
  try {
    return window.sessionStorage.getItem(DRAFT_KEY) !== null;
  } catch {
    return false;
  }
}

function readDraft(): Partial<FormState> {
  if (typeof window === "undefined") return {};
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(Object.entries(saved).filter(([key, value]) => key in EMPTY && typeof value === "string"));
  } catch {
    return {};
  }
}

/**
 * 公开首页「约个电话」的申请表：店名和一种联系方式必填，其余选填；同意文本带版本号。
 * 蜜罐字段 faxNumber 由服务端识别；限流与故障时给出备用邮箱（有配置才给）。
 * 只在浏览器里画（见 PilotInvite）：初值里有上次没填完的字，服务器上画不出来。
 */
export function PilotApplicationForm({
  locale,
  fallbackEmail,
  privacyHref,
  accountEmail = null,
}: {
  locale: Locale;
  fallbackEmail: string | null;
  privacyHref: string;
  accountEmail?: string | null;
}) {
  const copy = getGrowthCopy(locale).pilotForm;
  const [form, setForm] = useState<FormState>(() => ({ ...EMPTY, email: accountEmail ?? "", ...readDraft() }));
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  /// 说得出是哪一栏的，写在那一栏下面；别的写在按钮上方
  const [error, setError] = useState<{ text: string; field: ProblemField | null } | null>(null);

  useEffect(() => {
    const untouched = Object.entries(form).every(([key, value]) => value === (key === "email" ? (accountEmail ?? "") : ""));
    try {
      if (untouched || state === "done") window.sessionStorage.removeItem(DRAFT_KEY);
      else window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    } catch {
      /* 存不了（禁了网站数据、存满了）就不记，表照填 */
    }
  }, [form, state, accountEmail]);

  const set = (key: keyof FormState) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    /// 「至少留一种联系方式」挂在邮箱那一栏下面：填了哪一种都算改过了
    setError((current) => (current?.field === key || (current?.field === "email" && CONTACT_FIELDS.includes(key)) ? null : current));
  };

  const hasContact = [form.email, form.phone, form.whatsapp, form.wechat].some((value) => value.trim());

  function messageFor(reason: string, email?: string): string {
    const withContact = (text: string) => {
      const contact = email ?? fallbackEmail;
      return contact ? `${text} ${fillGrowth(copy.rateLimitedContact, { email: contact })}` : text;
    };
    if (reason === "company_required") return copy.companyRequired;
    if (reason === "contact_required") return copy.contactRequired;
    if (reason === "consent_required") return copy.consentRequired;
    const field = FIELD_OF[reason];
    if (field && field !== "company" && field !== "consent") return copy.fieldInvalid[field];
    if (reason === "invalid") return copy.invalid;
    if (reason === "rate_limited") return withContact(copy.rateLimited);
    return withContact(copy.genericError);
  }

  /** 写清楚为什么没提交，并把光标送到要改的那一栏。 */
  function refuse(reason: string, email?: string) {
    const field = FIELD_OF[reason] ?? null;
    setError({ text: messageFor(reason, email), field });
    if (field) reveal(`pilot-${field}`, { focus: true, block: "center" });
  }

  const problemOf = (field: ProblemField) => (error?.field === field ? error.text : null);
  const input = (field: ContactField | "company") => ({
    id: `pilot-${field}`,
    value: form[field],
    onChange: set(field),
    "aria-invalid": error?.field === field,
    "aria-describedby": error?.field === field ? `pilot-${field}-problem` : undefined,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!form.company.trim()) return refuse("company_required");
    if (!hasContact) return refuse("contact_required");
    if (!consent) return refuse("consent_required");
    setState("submitting");
    const result = await sendJson("/api/public/pilot-applications", "POST", {
      ...compact(form),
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
      <div role="status" className="space-y-3" data-pilot-application="submitted">
        <StatusTick entity="submission" state="received" locale={locale} />
        <p className="text-body text-muted-foreground">{copy.successBody}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} aria-label={copy.label} className="relative min-w-0 space-y-5" noValidate>
      <Field id="pilot-company" label={copy.company} problem={problemOf("company")}>
        <Input {...input("company")} autoComplete="organization" maxLength={120} required />
      </Field>

      <fieldset className="min-w-0 space-y-3">
        <legend className="text-meta font-medium text-foreground">{copy.contactGroup}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pilot-email" label={copy.email} problem={problemOf("email")}>
            <Input {...input("email")} type="email" autoComplete="email" maxLength={254} />
          </Field>
          <Field id="pilot-phone" label={copy.phone} problem={problemOf("phone")}>
            <Input {...input("phone")} type="tel" autoComplete="tel" maxLength={PHONE_MAX_LENGTH} />
          </Field>
          <Field id="pilot-whatsapp" label={copy.whatsapp} problem={problemOf("whatsapp")}>
            <Input {...input("whatsapp")} type="tel" maxLength={32} />
          </Field>
          {/* 微信只问看中文页的人：英文、法文页的商家多半没有，多一格只会让人犹豫 */}
          {locale === "zh-CN" ? (
            <Field id="pilot-wechat" label={copy.wechat} problem={problemOf("wechat")}>
              <Input {...input("wechat")} maxLength={40} />
            </Field>
          ) : null}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pilot-industry" label={copy.industry}>
          <Input id="pilot-industry" value={form.industry} onChange={set("industry")} placeholder={copy.industryPlaceholder} maxLength={80} />
        </Field>
        <Field id="pilot-name" label={copy.name}>
          <Input id="pilot-name" value={form.name} onChange={set("name")} autoComplete="name" maxLength={80} />
        </Field>
      </div>
      <Field id="pilot-message" label={copy.message}>
        <Textarea id="pilot-message" value={form.message} onChange={set("message")} maxLength={1000} className="min-h-20" />
      </Field>

      <HoneypotField name="faxNumber" label={copy.honeypot} value={honeypot} onChange={setHoneypot} />

      <ConsentCheckbox
        id="pilot-consent"
        checked={consent}
        onChange={(checked) => {
          setConsent(checked);
          setError((current) => (current?.field === "consent" ? null : current));
        }}
        problem={problemOf("consent")}
      >
        {copy.consent}{" "}
        <Link href={privacyHref} className="text-accent underline underline-offset-4">
          {copy.privacy}
        </Link>
      </ConsentCheckbox>

      {error && !error.field ? <FormAlert tone="error">{error.text}</FormAlert> : null}

      {/* 首页的实心钮只有「免费试做」，约电话是第二条路：提交用描边 */}
      <Button type="submit" variant="outline" busy={state === "submitting"} className="w-full sm:w-auto">
        {state === "submitting" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {state === "submitting" ? copy.submitting : copy.submit}
      </Button>
    </form>
  );
}
