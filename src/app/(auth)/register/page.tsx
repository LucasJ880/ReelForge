"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AuthHeading, AuthSwitch } from "@/components/auth/auth-parts";
import { Field, FormAlert } from "@/components/leads/form-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { PasswordField } from "@/components/ui/password-field";
import { reveal } from "@/components/ui/reveal";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { useTranslation } from "@/i18n/useTranslation";
import { getAuthCopy } from "@/i18n/auth-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { getOnboardingCopy, type RegisterErrorCode } from "@/i18n/onboarding-copy";
import { localizedPath } from "@/i18n/public-address";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/config/password-policy";

type FieldId = "email" | "password" | "business-name" | "accept-terms";

/// 服务端说哪一项不对，话就写在哪一格下面；不在这里的（太频繁、没认出来的）写在按钮上面
const FIELD_OF: Partial<Record<RegisterErrorCode, FieldId>> = {
  INVALID_EMAIL: "email",
  EMAIL_TAKEN: "email",
  WEAK_PASSWORD: "password",
  BUSINESS_REQUIRED: "business-name",
  TERMS_REQUIRED: "accept-terms",
};

const LEGAL_LINK = "inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4";
const FRENCH_LINK = "inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground";

/**
 * 注册 = 首页「免费做 3 条」的入口。三格加一个勾：邮箱、密码、店名，同意条款。
 * 哪一项不对就写在那一格下面，光标带过去，打过的字都留着；换语言整页重开，除了密码也都放回去。
 * 注册好自动登录，直接进创作页。
 */
export default function RegisterPage() {
  const router = useRouter();
  const { locale } = useTranslation();
  const copy = getAuthCopy(locale);
  const reg = getOnboardingCopy(locale).register;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [problem, setProblem] = useState<{ field: FieldId | null; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [restored, setRestored] = useState(false);
  const forgetDraft = useKeptDraft("register", { email, businessName, acceptTerms }, (saved) => {
    setEmail(saved.email ?? "");
    setBusinessName(saved.businessName ?? "");
    setAcceptTerms(saved.acceptTerms === true);
    setRestored(Boolean(saved.email || saved.businessName));
  });

  function fail(text: string, field: FieldId | null = null) {
    setProblem({ field, text });
    setBusy(false);
    if (field) reveal(field, { focus: true, block: "center" });
  }
  const problemAt = (field: FieldId) => (problem?.field === field ? problem.text : undefined);
  const describedBy = (field: FieldId) => (problem?.field === field ? `${field}-problem` : undefined);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    if (!acceptTerms) return fail(reg.errors.TERMS_REQUIRED, "accept-terms");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, businessName: businessName.trim(), acceptTerms }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!response.ok || !data?.ok) {
        const code = data?.code && data.code in reg.errors ? (data.code as RegisterErrorCode) : null;
        return fail(code ? reg.errors[code] : copy.registerFailed, code ? FIELD_OF[code] : null);
      }
      forgetDraft();
      const signedIn = await signIn("credentials", { email, password, redirect: false });
      if (!signedIn || signedIn.error) return fail(copy.autoLoginFailed);
      router.replace("/app/create");
    } catch {
      fail(CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR);
    }
  }

  return (
    <>
      <AuthHeading title={copy.registerTitle} lead={reg.lead} />
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
        <Field id="email" label={copy.email} problem={problemAt("email")}>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoComplete="email"
            placeholder={copy.emailPlaceholder}
            aria-invalid={problem?.field === "email"}
            aria-describedby={describedBy("email")}
          />
        </Field>
        <Field
          id="password"
          label={copy.newPassword}
          hint={restored && !password ? copy.passwordAgain : undefined}
          problem={problemAt("password")}
        >
          <PasswordField
            id="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            autoComplete="new-password"
            aria-invalid={problem?.field === "password"}
            aria-describedby={describedBy("password")}
          />
        </Field>
        <Field id="business-name" label={reg.businessName} problem={problemAt("business-name")}>
          <Input
            id="business-name"
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
            required
            maxLength={80}
            autoComplete="organization"
            placeholder={reg.businessNamePlaceholder}
            aria-invalid={problem?.field === "business-name"}
            aria-describedby={describedBy("business-name")}
          />
        </Field>

        {/* 链接放在勾选那一行的外面：点链接不会顺手把勾打上，每个链接手机上都点得准。下面留 24px 才是按钮 */}
        <div className="pb-2">
          <label htmlFor="accept-terms" className="flex min-h-11 cursor-pointer items-center gap-3 text-pretty">
            <Checkbox
              id="accept-terms"
              checked={acceptTerms}
              onChange={(event) => setAcceptTerms(event.target.checked)}
              aria-invalid={problem?.field === "accept-terms"}
              aria-describedby={describedBy("accept-terms")}
            />
            {reg.accept}
          </label>
          {problemAt("accept-terms") ? (
            <p id="accept-terms-problem" role="alert" className="pl-8 text-pretty text-meta text-danger">
              {problemAt("accept-terms")}
            </p>
          ) : null}
          <p className="flex flex-wrap items-center gap-x-5 pl-8 text-meta">
            <Link href="/terms" target="_blank" className={LEGAL_LINK}>{reg.termsLink}</Link>
            <Link href="/privacy" target="_blank" className={LEGAL_LINK}>{reg.privacyLink}</Link>
            {/* 法语读者在英文、中文页面上也找得到法文的条款：接在同一行后面，颜色淡一档 */}
            {copy.frenchVersion ? (
              <span lang="fr-CA" className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                {copy.frenchVersion.lead}
                <Link href={localizedPath("fr-CA", "/terms")} target="_blank" className={FRENCH_LINK}>{copy.frenchVersion.terms}</Link>
                <span aria-hidden>·</span>
                <Link href={localizedPath("fr-CA", "/privacy")} target="_blank" className={FRENCH_LINK}>{copy.frenchVersion.privacy}</Link>
              </span>
            ) : null}
          </p>
        </div>

        {problem && !problem.field ? <FormAlert tone="error">{problem.text}</FormAlert> : null}

        <Button type="submit" busy={busy} className="w-full">
          {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {busy ? copy.creating : copy.create}
        </Button>
      </form>
      <AuthSwitch question={copy.hasAccount} label={copy.loginNow} href="/login" />
    </>
  );
}
