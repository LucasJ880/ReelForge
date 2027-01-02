"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Locale } from "@/i18n/config";
import { getGrowthCopy, selfReportedSourcesFor } from "@/i18n/growth-copy";
import { PHONE_MAX_LENGTH } from "@/lib/leads/phone";
import { Field, FormAlert } from "./form-fields";
import { NativeSelect } from "@/components/ui/native-select";
import { compact, sendJson } from "./leads-api";

const EMPTY = { name: "", phone: "", email: "", serviceInterest: "", selfReportedSource: "", message: "" };

/** 手工登记（电话、到店、熟人介绍）：与公开表单同一套 7 天去重，合并时明确告诉商家。 */
export function ManualLeadForm({ locale }: { locale: Locale }) {
  const growth = getGrowthCopy(locale);
  const copy = growth.leads;
  const { refreshPage } = usePageRefresh();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  const set = (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setNotice(null);
    if (!form.name.trim()) return setNotice({ tone: "error", text: copy.nameRequired });
    if (!form.phone.trim() && !form.email.trim()) return setNotice({ tone: "error", text: copy.manualContactRequired });
    setBusy(true);
    const result = await sendJson<{ deduped?: boolean }>("/api/leads", "POST", compact(form));
    setBusy(false);
    if (!result.ok) {
      const reasons: Record<string, string> = {
        phone_invalid: growth.leadForm.phoneInvalid,
        contact_required: copy.manualContactRequired,
        email_invalid: growth.leadForm.emailInvalid,
      };
      return setNotice({ tone: "error", text: reasons[result.reason] ?? copy.actionFailed });
    }
    setForm(EMPTY);
    setNotice({ tone: "info", text: result.data.deduped ? copy.manualDeduped : copy.manualCreated });
    refreshPage();
  }

  return (
    <form onSubmit={submit} aria-label={copy.manualTitle} className="x-panel min-w-0 space-y-4 p-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {/* 商家替客户登记：称呼 / 项目 / 来源用商家口吻（访客表单的「怎么称呼你」会让商家填成自己） */}
        <Field id="manual-name" label={copy.manualName}>
          <Input id="manual-name" value={form.name} onChange={set("name")} maxLength={80} required />
        </Field>
        <Field id="manual-phone" label={growth.leadForm.phone}>
          <Input id="manual-phone" type="tel" value={form.phone} onChange={set("phone")} maxLength={PHONE_MAX_LENGTH} />
        </Field>
        <Field id="manual-email" label={growth.leadForm.email}>
          <Input id="manual-email" type="email" value={form.email} onChange={set("email")} maxLength={254} />
        </Field>
        <Field id="manual-service" label={copy.manualService}>
          <Input id="manual-service" value={form.serviceInterest} onChange={set("serviceInterest")} placeholder={growth.leadForm.servicePlaceholder} maxLength={120} />
        </Field>
      </div>
      <Field id="manual-source" label={copy.manualSource}>
        <NativeSelect id="manual-source" value={form.selfReportedSource} onChange={set("selfReportedSource")}>
          <option value="">{growth.leadForm.choose}</option>
          {selfReportedSourcesFor(locale).map((key) => (
            <option key={key} value={key}>
              {growth.selfReported[key]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="manual-message" label={growth.leadForm.message}>
        <Textarea id="manual-message" value={form.message} onChange={set("message")} maxLength={1000} className="min-h-16" />
      </Field>
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      <Button type="submit" variant="outline" busy={busy}>
        {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {copy.manualSubmit}
      </Button>
    </form>
  );
}
