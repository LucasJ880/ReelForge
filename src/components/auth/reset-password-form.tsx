"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AuthHeading, AuthSwitch } from "@/components/auth/auth-parts";
import { Field } from "@/components/leads/form-fields";
import { Button } from "@/components/ui/button";
import { PasswordField } from "@/components/ui/password-field";
import { reveal } from "@/components/ui/reveal";
import { useTranslation } from "@/i18n/useTranslation";
import { getPasswordResetCopy, type PasswordResetConfirmErrorCode } from "@/i18n/password-reset-copy";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordPolicyViolation } from "@/lib/config/password-policy";

/// 服务端预检的结果；unknown = 预检没查成（库抖动），照常给表单，由提交时的校验兜底
export type ResetLinkState = "valid" | "invalid" | "unknown";

type FieldId = "new-password" | "confirm-password";

/**
 * 设置新密码（/reset-password?token=…）。令牌由服务端页面读出并预检后传进来。
 * 链接失效时整页换成一个标题、一句话、「重新获取链接」一颗按钮，不是红框。
 * 成功后回登录页（/login?reset=done），那里说「密码换好了」。
 */
export function ResetPasswordForm({
  token,
  initialState,
  expiresInMinutes,
}: {
  token: string | null;
  initialState: ResetLinkState;
  expiresInMinutes: number;
}) {
  const router = useRouter();
  const { locale } = useTranslation();
  const copy = getPasswordResetCopy(locale).reset;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problem, setProblem] = useState<{ field: FieldId; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dead, setDead] = useState(!token || initialState === "invalid");

  function fail(text: string, field: FieldId = "new-password") {
    setProblem({ field, text });
    setBusy(false);
    reveal(field, { focus: true, block: "nearest" });
  }
  const problemAt = (field: FieldId) => (problem?.field === field ? problem.text : undefined);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    if (passwordPolicyViolation(password)) return fail(copy.errors.WEAK_PASSWORD);
    if (password !== confirm) return fail(copy.mismatch, "confirm-password");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      /// 按钮一直转到换页为止，不会被点第二次
      if (response.ok && data?.ok) return router.replace("/login?reset=done");
      if (data?.code === "INVALID_OR_EXPIRED") return setDead(true);
      const code = data?.code && data.code in copy.errors ? (data.code as PasswordResetConfirmErrorCode) : null;
      fail(code ? copy.errors[code] : copy.networkError);
    } catch {
      fail(copy.networkError);
    }
  }

  if (dead) {
    return (
      <>
        <AuthHeading title={copy.deadTitle} lead={copy.deadBody.replace("{minutes}", String(expiresInMinutes))} />
        <Button render={<Link href="/forgot-password" />} className="w-full">
          {copy.requestNew}
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={copy.title} lead={copy.lead} />
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
        <Field id="new-password" label={copy.password} problem={problemAt("new-password")}>
          <PasswordField
            id="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            autoComplete="new-password"
            aria-invalid={problem?.field === "new-password"}
            aria-describedby={problem?.field === "new-password" ? "new-password-problem" : undefined}
          />
        </Field>
        <Field id="confirm-password" label={copy.confirm} problem={problemAt("confirm-password")}>
          <PasswordField
            id="confirm-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            autoComplete="new-password"
            aria-invalid={problem?.field === "confirm-password"}
            aria-describedby={problem?.field === "confirm-password" ? "confirm-password-problem" : undefined}
          />
        </Field>
        <Button type="submit" busy={busy} className="w-full">
          {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {busy ? copy.submitting : copy.submit}
        </Button>
      </form>
      <AuthSwitch label={copy.backToLogin} href="/login" />
    </>
  );
}
