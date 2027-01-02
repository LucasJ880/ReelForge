"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { AuthHeading, AuthNotice, AuthSwitch, SIGN_IN_DRAFT } from "@/components/auth/auth-parts";
import { Field } from "@/components/leads/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reveal } from "@/components/ui/reveal";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { getAuthCopy } from "@/i18n/auth-copy";
import { getPasswordResetCopy, type PasswordResetRequestErrorCode } from "@/i18n/password-reset-copy";
import { useTranslation } from "@/i18n/useTranslation";

type Phase = "form" | "sent" | "unavailable";

/**
 * 忘记密码。提交后无论邮箱注册过没有，都给同一句回执。
 * 发信没开通（全站配置）时不摆表单、不说「会发链接」，只给联系邮箱；地址和开没开通都由服务端页面传进来。
 */
export function ForgotPasswordForm({
  contactEmail,
  contactNote: affiliate,
  expiresInMinutes,
  mailReady,
}: {
  contactEmail: string;
  /** 联系邮箱还挂在关联公司域名上时，旁边说明这是谁的邮箱；换成自己域名之后是 null */
  contactNote: string | null;
  expiresInMinutes: number;
  mailReady: boolean;
}) {
  const { locale } = useTranslation();
  const copy = getPasswordResetCopy(locale).forgot;
  const minutes = String(expiresInMinutes);
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState("");
  const [limited, setLimited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>(mailReady ? "form" : "unavailable");
  const forgetDraft = useKeptDraft(SIGN_IN_DRAFT, { email }, (saved) => setEmail(saved.email ?? ""));

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setProblem("");
    setLimited(false);
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; delivery?: string } | null;
      if (response.ok && data?.ok) {
        forgetDraft();
        return setPhase(data.delivery === "unavailable" ? "unavailable" : "sent");
      }
      const code = data?.code && data.code in copy.errors ? (data.code as PasswordResetRequestErrorCode) : null;
      setProblem(code ? copy.errors[code] : copy.networkError);
      setLimited(code === "RATE_LIMITED");
    } catch {
      setProblem(copy.networkError);
    } finally {
      setBusy(false);
    }
    reveal("email", { focus: true, block: "nearest" });
  }

  const mailTo = (
    <a href={`mailto:${contactEmail}`} className="font-medium underline underline-offset-4">
      {contactEmail}
    </a>
  );
  const [helpBefore, helpAfter] = copy.limitHelp.split("{contact}");

  return (
    <>
      <AuthHeading title={copy.title} lead={phase === "form" ? copy.lead.replace("{minutes}", minutes) : undefined} />

      {phase === "form" ? (
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <Field id="email" label={copy.email} problem={problem}>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              placeholder={getAuthCopy(locale).emailPlaceholder}
              aria-invalid={Boolean(problem)}
              aria-describedby={problem ? "email-problem" : undefined}
            />
          </Field>
          {/* 被限速挡住的店主不能没有出路 */}
          {limited ? (
            <AuthNotice>
              {helpBefore}{mailTo}{helpAfter}
              {affiliate ? <span className="mt-1 block text-meta text-muted-foreground">{affiliate}</span> : null}
            </AuthNotice>
          ) : null}
          <Button type="submit" busy={busy} className="w-full">
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            {busy ? copy.submitting : copy.submit}
          </Button>
        </form>
      ) : null}

      {phase === "sent" ? (
        <>
          <AuthNotice>{copy.sent.replace("{minutes}", minutes)}</AuthNotice>
          <p className="text-pretty text-meta text-muted-foreground">{copy.sentHint}</p>
          <Button type="button" variant="outline" className="w-full" onClick={() => setPhase("form")}>
            {copy.tryAnother}
          </Button>
        </>
      ) : null}

      {phase === "unavailable" ? (
        <AuthNotice>
          {copy.unavailableBefore}
          {mailTo}
          {copy.unavailableAfter}
          {affiliate ? <span className="mt-1 block text-meta text-muted-foreground">{affiliate}</span> : null}
        </AuthNotice>
      ) : null}

      <AuthSwitch question={copy.remembered} label={copy.backToLogin} href="/login" />
    </>
  );
}
