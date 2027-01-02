"use client";

import { ErrorNotice } from "@/components/layout/error-notice";

export default function AuthError({ error }: { error: Error & { digest?: string } }) {
  return <ErrorNotice error={error} />;
}
