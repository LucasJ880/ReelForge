"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AuthHeading, AuthNotice, AuthSwitch, SIGN_IN_DRAFT } from "@/components/auth/auth-parts";
import { Field } from "@/components/leads/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordField } from "@/components/ui/password-field";
import { reveal } from "@/components/ui/reveal";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { useTranslation } from "@/i18n/useTranslation";
import { getAuthCopy } from "@/i18n/auth-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { safeReturnPath } from "@/lib/safe-return-path";

export default function LoginPage() {
  const { locale } = useTranslation();
  const copy = getAuthCopy(locale);
  const searchParams = useSearchParams();
  /// 登录过期由 middleware 带着 reason=expired 送过来：这一页要说明原因，不然人只觉得「怎么又要登录」
  const sessionExpired = searchParams.get("reason") === "expired";
  /// 从 /reset-password 换好密码回到这里
  const passwordReset = searchParams.get("reset") === "done";
  const from = safeReturnPath(searchParams.get("from"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const forgetDraft = useKeptDraft(SIGN_IN_DRAFT, { email }, (saved) => setEmail(saved.email ?? ""));

  /// 没登上：话写在密码那一格下面，光标回到那一格，打过的字都留着
  function fail(message: string) {
    setProblem(message);
    setBusy(false);
    reveal("password", { focus: true, block: "nearest" });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setProblem("");
    setBusy(true);
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      /// 试错太多、服务繁忙带着自己的错误码；其余都是邮箱或密码不对
      if (!result || result.error) return fail(customerErrorText({ code: result?.error }, locale, copy.invalidCredentials));
      forgetDraft();
      /// 整页重新打开：账号上记着的语言这一页就生效，退回去看到的也不是登录前留下的首页。
      /// 链接里的 #锚点不进 from（浏览器不把它发给服务器），但跟着跳转留在了这一页的地址上：带回去。
      /// 按钮一直转到换页为止，不会被点第二次
      window.location.replace(from.includes("#") ? from : `${from}${window.location.hash}`);
    } catch {
      fail(CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR);
    }
  }

  return (
    <>
      <AuthHeading title={copy.loginTitle} lead={sessionExpired || passwordReset ? undefined : copy.loginDescription} />
      {sessionExpired ? <AuthNotice>{copy.sessionExpired}</AuthNotice> : null}
      {passwordReset ? <AuthNotice>{copy.passwordResetDone}</AuthNotice> : null}
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
        <Field id="email" label={copy.email}>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoComplete="email"
            placeholder={copy.emailPlaceholder}
          />
        </Field>
        <Field id="password" label={copy.password} problem={problem}>
          <PasswordField
            id="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            autoComplete="current-password"
            aria-invalid={Boolean(problem)}
            aria-describedby={problem ? "password-problem" : undefined}
          />
        </Field>
        <Button type="submit" busy={busy} className="w-full">
          {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {busy ? copy.loggingIn : copy.login}
        </Button>
        <p className="text-center">
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {copy.forgotPassword}
          </Link>
        </p>
      </form>
      <AuthSwitch question={copy.noAccount} label={copy.createAccount} href="/register" />
    </>
  );
}
