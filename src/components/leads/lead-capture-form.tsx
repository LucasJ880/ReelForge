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
  LEAD_CONSENT_VERSION,
  PREFERRED_TIMES,
  fillGrowth,
  getGrowthCopy,
  selfReportedSourcesFor,
} from "@/i18n/growth-copy";
import { PHONE_MAX_LENGTH, isPlausiblePhone } from "@/lib/leads/phone";
import { CallButton } from "./call-button";
import { ConsentCheckbox, Field, FormAlert, HoneypotField } from "./form-fields";
import { NativeSelect } from "@/components/ui/native-select";
import { compact, sendJson } from "./leads-api";

const OTHER_SERVICE = "__other__";

/// 哪一格不对 → 那一格下面写哪一句。记格子不记文字：访客这时换语言，提示也跟着换
const FIELD_PROBLEM = { name: "nameRequired", phone: "phoneInvalid", email: "emailInvalid", consent: "consentRequired" } as const;
type WrongField = keyof typeof FIELD_PROBLEM;

/// 服务端说的原因 → 表单里的哪一格
const FIELD_OF: Record<string, WrongField | undefined> = { phone_invalid: "phone", email_invalid: "email", consent_required: "consent" };

/** 提交之前在浏览器里就看得出不对的几格，照表单从上到下的顺序：一次全标出来，不是改一格再冒出下一格。 */
export function missingLeadFields(input: { name: string; phone: string; consent: boolean }): WrongField[] {
  const missing: WrongField[] = [];
  if (!input.name.trim()) missing.push("name");
  if (!isPlausiblePhone(input.phone)) missing.push("phone");
  if (!input.consent) missing.push("consent");
  return missing;
}

/** 没发出去，又不是哪一格的错：被限流或出故障。有商家电话就作为另一条路给出来 */
type Failure = { key: "rateLimited" | "genericError"; callInstead: string | null };

/**
 * 商家询盘页的预约表单。归因（?t= 追踪码、utm_*）由页面从地址栏带进来，随表单提交；
 * 限流或故障时把商家电话作为备用联系方式给出（D4：人话报错）。
 */
export function LeadCaptureForm({
  locale,
  slug,
  business,
  services,
  phone,
  trackedCode,
  utm,
}: {
  locale: Locale;
  slug: string;
  business: string;
  services: string[];
  phone: string | null;
  trackedCode: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null };
}) {
  const growth = getGrowthCopy(locale);
  const copy = growth.leadForm;
  const [name, setName] = useState("");
  const [phoneValue, setPhoneValue] = useState("");
  const [email, setEmail] = useState("");
  const [service, setService] = useState(services.length ? "" : OTHER_SERVICE);
  const [serviceText, setServiceText] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [source, setSource] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  const [wrong, setWrong] = useState<readonly WrongField[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);

  /** 不对的几格一起标出来，光标送到第一格。 */
  function mark(fields: WrongField[]) {
    setWrong(fields);
    if (fields[0]) reveal(`lead-${fields[0]}`, { focus: true, block: "center" });
  }

  const problemOf = (field: WrongField) => (wrong.includes(field) ? copy[FIELD_PROBLEM[field]] : null);
  const marked = (field: WrongField) => ({
    id: `lead-${field}`,
    "aria-invalid": wrong.includes(field),
    "aria-describedby": wrong.includes(field) ? `lead-${field}-problem` : undefined,
  });
  const fixed = (field: WrongField) => setWrong((current) => current.filter((item) => item !== field));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const missing = missingLeadFields({ name, phone: phoneValue, consent });
    mark(missing);
    if (missing.length) return;
    setState("submitting");
    const serviceInterest = service === OTHER_SERVICE ? serviceText : service;
    const result = await sendJson("/api/public/leads", "POST", {
      ...compact({
        name,
        phone: phoneValue,
        email,
        serviceInterest,
        preferredTime,
        selfReportedSource: source,
        message,
      }),
      slug,
      trackedCode,
      utmSource: utm.source,
      utmMedium: utm.medium,
      utmCampaign: utm.campaign,
      locale,
      consent: true,
      consentVersion: LEAD_CONSENT_VERSION,
      faxNumber: honeypot,
    });
    if (result.ok) {
      setState("done");
      return;
    }
    setState("idle");
    const field = FIELD_OF[result.reason];
    if (field) return mark([field]);
    if (result.reason === "rate_limited") return setFailure({ key: "rateLimited", callInstead: result.fallbackPhone ?? phone });
    setFailure({ key: "genericError", callInstead: phone });
  }

  if (state === "done") {
    return (
      <div role="status" className="space-y-3" data-lead-form="submitted">
        <StatusTick entity="submission" state="received" locale={locale} />
        <p className="text-body text-muted-foreground">{fillGrowth(copy.successBody, { business })}</p>
        {phone ? <CallButton phone={phone} /> : null}
      </div>
    );
  }

  return (
    /// method="dialog"：脚本还没到就按了发送，浏览器自己什么都不做；不写的话它会把这一页重新打开，填好的字全没了
    <form method="dialog" onSubmit={submit} aria-label={copy.label} className="relative min-w-0 space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lead-name" label={copy.name} problem={problemOf("name")}>
          <Input
            {...marked("name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              fixed("name");
            }}
            autoComplete="name"
            required
            maxLength={80}
          />
        </Field>
        <Field id="lead-phone" label={copy.phone} problem={problemOf("phone")}>
          <Input
            {...marked("phone")}
            type="tel"
            inputMode="tel"
            value={phoneValue}
            onChange={(event) => {
              setPhoneValue(event.target.value);
              fixed("phone");
            }}
            autoComplete="tel"
            required
            maxLength={PHONE_MAX_LENGTH}
          />
        </Field>
      </div>
      <Field id="lead-email" label={copy.email} problem={problemOf("email")}>
        <Input
          {...marked("email")}
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            fixed("email");
          }}
          autoComplete="email"
          maxLength={254}
        />
      </Field>
      {services.length ? (
        <Field id="lead-service" label={copy.service}>
          <NativeSelect id="lead-service" value={service} onChange={(event) => setService(event.target.value)}>
            <option value="">{copy.choose}</option>
            {services.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
            <option value={OTHER_SERVICE}>{copy.serviceOther}</option>
          </NativeSelect>
        </Field>
      ) : null}
      {service === OTHER_SERVICE ? (
        <Field id="lead-service-text" label={services.length ? copy.serviceOther : copy.service}>
          <Input
            id="lead-service-text"
            value={serviceText}
            onChange={(event) => setServiceText(event.target.value)}
            placeholder={copy.servicePlaceholder}
            maxLength={120}
          />
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lead-time" label={copy.preferredTime}>
          <NativeSelect id="lead-time" value={preferredTime} onChange={(event) => setPreferredTime(event.target.value)}>
            <option value="">{copy.choose}</option>
            {PREFERRED_TIMES.map((key) => (
              <option key={key} value={key}>
                {growth.preferredTimes[key]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="lead-source" label={copy.source}>
          <NativeSelect id="lead-source" value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="">{copy.choose}</option>
            {selfReportedSourcesFor(locale).map((key) => (
              <option key={key} value={key}>
                {growth.selfReported[key]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field id="lead-message" label={copy.message}>
        <Textarea id="lead-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1000} className="min-h-20" />
      </Field>

      <HoneypotField name="faxNumber" label={copy.honeypot} value={honeypot} onChange={setHoneypot} />

      <ConsentCheckbox
        id="lead-consent"
        checked={consent}
        onChange={(checked) => {
          setConsent(checked);
          fixed("consent");
        }}
        problem={problemOf("consent")}
      >
        {fillGrowth(copy.consent, { business })}
      </ConsentCheckbox>

      {failure ? (
        <FormAlert tone="error">
          {copy[failure.key]}
          {failure.callInstead ? ` ${fillGrowth(copy.callFallback, { phone: failure.callInstead })}` : null}
        </FormAlert>
      ) : null}

      <Button type="submit" busy={state === "submitting"} className="w-full">
        {state === "submitting" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {state === "submitting" ? copy.submitting : copy.submit}
      </Button>
    </form>
  );
}
