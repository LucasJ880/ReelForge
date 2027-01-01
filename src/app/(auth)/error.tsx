"use client";

import { AuthRouteError } from "@/components/auth/auth-route-error";

export default function ErrorBoundary({ error }: { error: Error & { digest?: string } }) {
  return <AuthRouteError error={error} />;
}
