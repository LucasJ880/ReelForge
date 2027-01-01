import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

function constantTimeEqual(left: string, right: string): boolean {
  const leftDigest = createHash("sha256").update(left).digest();
  const rightDigest = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

/// 外部合作方（青砚）调的两条接口，认它自己的 PARTNER_SYNC_TOKEN：CRON_SECRET 能触发定时任务、能回报合成结果，
/// 不该放在别人的系统里。换钥匙期间两把都认；对方换上新的之后我们换掉 CRON_SECRET，它手里的旧值就作废了。
const PARTNER_PATHS = new Set(["/api/videos", "/api/performance"]);
const MIN_PARTNER_TOKEN_LENGTH = 16;

function acceptedSecrets(pathname: string): string[] {
  const partnerToken = process.env.PARTNER_SYNC_TOKEN?.trim() ?? "";
  return [
    process.env.CRON_SECRET ?? "",
    PARTNER_PATHS.has(pathname) && partnerToken.length >= MIN_PARTNER_TOKEN_LENGTH ? partnerToken : "",
  ].filter(Boolean);
}

/**
 * Shared fail-closed guard for cron, external-runner and partner endpoints.
 * Returns a response on failure; callers must return it before parsing input
 * or invoking any queue/database service.
 */
export function machineAuthFailure(req: NextRequest): NextResponse | null {
  const secrets = acceptedSecrets(req.nextUrl.pathname);
  if (secrets.length === 0) {
    return NextResponse.json(
      { error: "service unavailable" },
      { status: 503 },
    );
  }

  const authorization = req.headers.get("authorization") ?? "";
  if (!secrets.some((secret) => constantTimeEqual(authorization, `Bearer ${secret}`))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

export const __test__ = { constantTimeEqual };
