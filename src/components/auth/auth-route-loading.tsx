import { Loader2 } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { getAuthCopy } from "@/i18n/auth-copy";
import { getServerLocale } from "@/i18n/server";

export async function AuthRouteLoading() {
  const copy = getAuthCopy(await getServerLocale());

  return (
    <div
      data-route-state="loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="gate-theme desk-canvas flex min-h-screen items-center justify-center bg-background px-6 text-foreground"
    >
      <div className="flex max-w-sm flex-col items-center gap-5 text-center">
        <Logo size={56} />
        <div className="space-y-2">
          <p className="text-title font-medium">Aivora</p>
          <p className="text-body text-muted-foreground">{copy.tagline}</p>
        </div>
        <div className="flex items-center gap-2 text-meta font-medium text-accent">
          <Loader2
            className="animate-spin motion-reduce:animate-none"
            strokeWidth={1.5}
            aria-hidden
          />
          <span>{copy.opening}</span>
        </div>
      </div>
    </div>
  );
}
