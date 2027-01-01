"use client";

import { ErrorNotice } from "@/components/layout/error-notice";

export default function PublicError({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="flex justify-center px-4 py-12 sm:py-16">
      <ErrorNotice error={error} />
    </div>
  );
}
