"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/i18n/useTranslation";
import { getAuthCopy } from "@/i18n/auth-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { AuthTransitionScreen } from "@/components/auth/auth-transition-screen";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { safeReturnPath } from "@/lib/safe-return-path";

export default function LoginPage() {
  const router = useRouter();
  const { locale } = useTranslation();
  const copy = getAuthCopy(locale);
  const searchParams = useSearchParams();
  /// 会话过期由 SessionExpiryWatcher / middleware 带过来，登录页负责解释原因，
  /// 否则用户只会看到「莫名其妙又要登录一次」。
  const sessionExpired = searchParams.get("reason") === "expired";
  /// 从 /reset-password 设置好新密码后回到这里：告诉用户密码已经换好
  const passwordReset = searchParams.get("reset") === "done";
  const from = safeReturnPath(searchParams.get("from"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function doLogin(loginEmail: string, loginPassword: string) {
    setError("");
    setLoading(true);
    try {
      const result = await signIn("credentials", {
        email: loginEmail,
        password: loginPassword,
        redirect: false,
      });
      if (!result || result.error) {
        /// 试错太多、服务繁忙带着自己的错误码；其余（CredentialsSignin）都是账号或密码不对
        setError(customerErrorText({ code: result?.error }, locale, copy.invalidCredentials));
        setLoading(false);
        return;
      }
      router.replace(from);
    } catch {
      setError(CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR);
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await doLogin(email, password);
  }

  return (
    <>
      {loading ? (
        <AuthTransitionScreen
          label={copy.opening}
          tagline={copy.tagline}
        />
      ) : null}
      <CardHeader className="border-b border-border pb-5">
        <CardTitle className="font-semibold">{copy.loginTitle}</CardTitle>
        <CardDescription>{copy.loginDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {sessionExpired ? (
          <p
            role="status"
            className="rounded-(--radius-md) border border-border bg-muted px-3 py-2 text-meta text-muted-foreground"
          >
            {copy.sessionExpired}
          </p>
        ) : null}
        {passwordReset ? (
          <p
            role="status"
            className="rounded-(--radius-md) border border-border bg-muted px-3 py-2 text-meta text-muted-foreground"
          >
            {copy.passwordResetDone}
          </p>
        ) : null}
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-2">
            <label htmlFor="email" className="text-body font-medium">
              {copy.email}
            </label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              placeholder={copy.emailPlaceholder}
              aria-invalid={Boolean(error)}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="password" className="text-body font-medium">
              {copy.password}
            </label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              placeholder={copy.passwordPlaceholder}
              aria-invalid={Boolean(error)}
            />
            <p className="text-right">
              <Link
                href="/forgot-password"
                className="inline-flex items-center text-meta text-muted-foreground underline-offset-4 hover:text-foreground hover:underline max-md:min-h-11 pointer-coarse:min-h-11"
              >
                {copy.forgotPassword}
              </Link>
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-(--radius-md) border border-danger bg-muted px-3 py-2 text-meta text-danger"
            >
              {error}
            </p>
          ) : null}

          {/* 登录页的主行动就是登录（C1）：左栏的「申请试点」是描边，一屏只有一枚实心主钮 */}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? (
              <Loader2
                className="animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden
              />
            ) : null}
            {loading ? copy.loggingIn : copy.login}
          </Button>
        </form>

        <div className="space-y-3 border-t border-border pt-5 text-center">
          <p className="text-meta text-muted-foreground">
            {copy.sessionHint}
          </p>
          <p className="text-meta text-muted-foreground">
            {copy.noAccount}{" "}
            <Link
              href="/register"
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              {copy.createAccount}
            </Link>
          </p>
        </div>
      </CardContent>
    </>
  );
}
