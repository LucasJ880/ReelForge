"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { reportSessionEnded } from "@/components/platform/session-ended";
import { Field } from "@/components/leads/form-fields";
import { Button } from "@/components/ui/button";
import { Foldout } from "@/components/ui/foldout";
import { Input } from "@/components/ui/input";
import { PasswordField } from "@/components/ui/password-field";
import { reveal } from "@/components/ui/reveal";
import { SwitchRow } from "@/components/ui/switch-row";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { getAccountCopy, type AccountErrorCode } from "@/i18n/account-copy";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordPolicyViolation } from "@/lib/config/password-policy";

type Failure = { status: number; code: AccountErrorCode | null };

/** 账号页的几个接口都回 { ok, code }。401 = 登录过期：交给壳层在原地请人重新登录，这一格打过的字不动。 */
async function send(path: string, method: "PUT" | "POST", body: unknown): Promise<Failure | null> {
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (response.ok) return null;
  if (response.status === 401) reportSessionEnded();
  const data = (await response.json().catch(() => null)) as { code?: AccountErrorCode } | null;
  return { status: response.status, code: data?.code ?? null };
}

/** 存不上时说哪一句：接口给了认得的原因就说那一句，否则（断网、服务端出错）说「没存上」。 */
function useProblemText(known: Partial<Record<AccountErrorCode, string>>) {
  const { locale } = useTranslation();
  const fallback = getAccountCopy(locale).notSaved;
  return (failure: Failure | null) => {
    const shared = failure?.code === "RATE_LIMITED" || failure?.code === "SIGN_IN_THROTTLED" ? CUSTOMER_ERROR_COPY[locale][failure.code] : null;
    return (failure?.code && known[failure.code]) ?? shared ?? fallback;
  };
}

/** 店名：平时一行字加「改名」，点了换成输入框。存好以后侧栏跟着换。 */
export function ShopNameRow({ name, maxLength }: { name: string; maxLength: number }) {
  const copy = getAccountCopy(useTranslation().locale).shop;
  const problemText = useProblemText({ INVALID_NAME: copy.invalid.replace("{max}", String(maxLength)) });
  const { refreshPage, refreshing } = usePageRefresh();
  const [draft, setDraft] = useState<string | null>(null);
  /// 名字改到一半去换语言，页面整个重开：输入框还开着，字还在
  useKeptDraft("account-shop-name", draft, setDraft);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);

  function close() {
    setDraft(null);
    setProblem("");
    /// 输入框没了，光标回到打开它的那颗按钮上，不掉到页面开头
    requestAnimationFrame(() => renameButton.current?.focus());
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (draft === null) return;
    if (draft.trim() === name) return close();
    setSaving(true);
    const failure = await send("/api/account/shop-name", "PUT", { name: draft }).catch(() => ({ status: 0, code: null }));
    setSaving(false);
    if (failure) {
      setProblem(problemText(failure));
      return reveal("shop-name", { focus: true, block: "nearest" });
    }
    refreshPage();
    close();
  }

  if (draft === null) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 break-words" aria-busy={refreshing || undefined}>{name}</p>
        <Button ref={renameButton} type="button" variant="outline" size="sm" onClick={() => setDraft(name)}>
          {copy.rename}
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <Field id="shop-name" label={<span className="sr-only">{copy.label}</span>} problem={problem} className="space-y-0">
        <Input
          id="shop-name"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={maxLength}
          autoComplete="organization"
          autoFocus
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? "shop-name-problem" : undefined}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" busy={saving}>
          {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {copy.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
}

/** 界面语言。换了整页重开；账号上也记一份，邮件跟着换（I18nProvider 管）。 */
export function LanguageRow() {
  const copy = getAccountCopy(useTranslation().locale).language;
  return (
    <div className="space-y-2">
      <LanguageSwitcher variant="inline" />
      <p className="text-pretty text-meta text-muted-foreground">{copy.hint}</p>
    </div>
  );
}

/** 视频做好了要不要发邮件。先把开关拨过去，没存上再拨回来并说明。 */
export function MailRow({ initialOn }: { initialOn: boolean }) {
  const copy = getAccountCopy(useTranslation().locale).mail;
  const problemText = useProblemText({});
  const [on, setOn] = useState(initialOn);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  async function change(next: boolean) {
    setOn(next);
    setProblem("");
    setSaving(true);
    const failure = await send("/api/account/film-emails", "PUT", { on: next }).catch(() => ({ status: 0, code: null }));
    setSaving(false);
    if (!failure) return;
    setOn(!next);
    setProblem(problemText(failure));
  }

  return (
    <div className="space-y-2">
      <SwitchRow
        label={copy.label}
        hint={copy.hint}
        checked={on}
        onChange={change}
        busy={saving}
        aria-describedby={problem ? "mail-problem" : undefined}
      />
      {problem ? (
        <p id="mail-problem" role="alert" className="text-pretty text-meta text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

type PasswordFieldId = "current-password" | "new-password";

/**
 * 换密码：现在的、新的。换好之后别的设备一分钟内退出；这台设备的登录也算「之前的」，所以马上拿新密码再登录一次，人不用动。
 */
export function PasswordRow({ email }: { email: string }) {
  const { locale } = useTranslation();
  const copy = getAccountCopy(locale).password;
  const sizes = (text: string) => text.replace("{min}", String(PASSWORD_MIN_LENGTH)).replace("{max}", String(PASSWORD_MAX_LENGTH));
  const problemText = useProblemText({
    WRONG_PASSWORD: copy.errors.WRONG_PASSWORD,
    WEAK_PASSWORD: sizes(copy.errors.WEAK_PASSWORD),
    SAME_PASSWORD: copy.errors.SAME_PASSWORD,
  });
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [problem, setProblem] = useState<{ field: PasswordFieldId; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState("");

  function fail(field: PasswordFieldId, text: string) {
    setProblem({ field, text });
    setSaving(false);
    reveal(field, { focus: true, block: "nearest" });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setDone("");
    if (passwordPolicyViolation(next)) return fail("new-password", sizes(copy.errors.WEAK_PASSWORD));
    if (next === current) return fail("new-password", copy.errors.SAME_PASSWORD);
    setSaving(true);
    const failure = await send("/api/account/password", "POST", { currentPassword: current, newPassword: next }).catch(() => ({
      status: 0,
      code: null,
    }));
    if (failure?.status === 401) return setSaving(false);
    if (failure) {
      const aboutNew = failure.code === "WEAK_PASSWORD" || failure.code === "SAME_PASSWORD";
      return fail(aboutNew ? "new-password" : "current-password", problemText(failure));
    }
    const again = await signIn("credentials", { email, password: next, redirect: false }).catch(() => null);
    setCurrent("");
    setNext("");
    setSaving(false);
    setDone(again && !again.error ? copy.done : copy.signInAgain);
  }

  const describedBy = (field: PasswordFieldId) => (problem?.field === field ? `${field}-problem` : undefined);
  return (
    <Foldout title={copy.change} className="-my-2">
      <form onSubmit={save} className="max-w-sm space-y-4">
        {/* 密码管理器靠这一格认出是哪个账号 */}
        <input type="email" name="email" value={email} readOnly hidden autoComplete="username" />
        <Field id="current-password" label={copy.current} problem={problem?.field === "current-password" ? problem.text : undefined}>
          <PasswordField
            id="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
            autoComplete="current-password"
            aria-invalid={problem?.field === "current-password"}
            aria-describedby={describedBy("current-password")}
          />
        </Field>
        <Field id="new-password" label={sizes(copy.next)} hint={copy.note} problem={problem?.field === "new-password" ? problem.text : undefined}>
          <PasswordField
            id="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            autoComplete="new-password"
            aria-invalid={problem?.field === "new-password"}
            aria-describedby={describedBy("new-password")}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="submit" busy={saving}>
            {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            {copy.save}
          </Button>
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-meta text-muted-foreground underline underline-offset-4 hover:text-foreground">
            {copy.forgot}
          </Link>
        </div>
        <p role="status" className="text-pretty text-success empty:hidden">{done}</p>
      </form>
    </Foldout>
  );
}
