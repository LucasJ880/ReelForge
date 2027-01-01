import { ErrorNotice } from "@/components/layout/error-notice";

/** 登录、注册这几页整页出错：和公开页同一份说明，只是留在登录门的底色上。 */
export function AuthRouteError({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="gate-theme desk-canvas flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <ErrorNotice error={error} />
    </div>
  );
}
