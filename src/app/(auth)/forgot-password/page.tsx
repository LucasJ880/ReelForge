import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getPasswordResetCopy } from "@/i18n/password-reset-copy";
import { getServerLocale } from "@/i18n/server";
import { contactAffiliateNote, contactEmail } from "@/lib/config/contact";
import { appBaseUrl, emailConfig } from "@/lib/services/notification-service";
import { RESET_TOKEN_TTL_MINUTES } from "@/lib/services/password-reset-service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const copy = getPasswordResetCopy(await getServerLocale());
  return { title: copy.metadata.forgotTitle };
}

/**
 * 忘记密码。联系邮箱、发信开没开通（和 requestPasswordReset 同一个判据）都在服务端看好再传给表单：
 * 浏览器读不到这些环境变量，客户端文件也不该引用服务端模块。
 */
export default async function ForgotPasswordPage() {
  return (
    <ForgotPasswordForm
      contactEmail={contactEmail()}
      contactNote={contactAffiliateNote(contactEmail(), await getServerLocale())}
      expiresInMinutes={RESET_TOKEN_TTL_MINUTES}
      mailReady={Boolean(emailConfig() && appBaseUrl())}
    />
  );
}
