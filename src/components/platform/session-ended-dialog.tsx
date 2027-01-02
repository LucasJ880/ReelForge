"use client";

import { useEffect, useRef, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PasswordField } from "@/components/ui/password-field";
import { onSessionEnded } from "@/components/platform/session-ended";
import { getAuthCopy } from "@/i18n/auth-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { requestPulseRefresh } from "@/lib/exchange/pulse";

/**
 * 登录在页面开着的时候失效（12 小时没动、满 7 天、发了新版）：以前是整页送去登录页，表单里打到一半的字就没了。
 * 现在就在这一页上请人再输一次密码，页面不动。两个来源：接口回 401（reportSessionEnded），
 * 以及切回窗口时 next-auth 复核出来已经退出。关不掉：不登录，这一页上什么都做不成。
 */
export function SessionEndedDialog({ email }: { email: string }) {
  const { locale } = useTranslation();
  const copy = getAuthCopy(locale);
  const { status } = useSession();
  const wasSignedIn = useRef(false);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => onSessionEnded(() => setOpen(true)), []);
  useEffect(() => {
    if (status === "authenticated") wasSignedIn.current = true;
    else if (status === "unauthenticated" && wasSignedIn.current) {
      wasSignedIn.current = false;
      setOpen(true);
    }
  }, [status]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setProblem("");
    setBusy(true);
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      if (!result || result.error) {
        setProblem(customerErrorText({ code: result?.error }, locale, copy.invalidCredentials));
        return;
      }
      setPassword("");
      setOpen(false);
      requestPulseRefresh();
    } catch {
      setProblem(CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={() => undefined}>
      <DialogContent showCloseButton={false} data-testid="session-ended" className="sm:max-w-sm">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{copy.sessionEnded.title}</DialogTitle>
            <DialogDescription className="text-pretty">{copy.sessionEnded.body}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="session-ended-password" className="block text-meta font-medium">
              {copy.password}
              <span className="ml-2 font-normal text-muted-foreground">{email}</span>
            </label>
            {/* 密码管理器靠这一格认出是哪个账号 */}
            <input type="email" name="email" value={email} readOnly hidden autoComplete="username" />
            <PasswordField
              id="session-ended-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              aria-invalid={Boolean(problem)}
              aria-describedby={problem ? "session-ended-problem" : undefined}
            />
            {problem ? (
              <p id="session-ended-problem" role="alert" className="text-pretty text-meta text-danger">
                {problem}
              </p>
            ) : null}
          </div>
          <DialogFooter className="sm:flex-wrap">
            <Button type="button" variant="ghost" onClick={() => signOut({ callbackUrl: "/login" })}>
              {copy.sessionEnded.otherAccount}
            </Button>
            <Button type="submit" busy={busy}>
              {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {copy.login}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
