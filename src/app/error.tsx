"use client";

import { ErrorNotice } from "@/components/layout/error-notice";

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <ErrorNotice error={error} />
    </main>
  );
}
