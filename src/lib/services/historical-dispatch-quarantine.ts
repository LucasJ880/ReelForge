/**
 * GATE 0 decision cutoff. This is deliberately conservative: it was captured
 * when execution resumed, so it cannot accidentally omit an older queued job.
 */
export const HISTORICAL_DISPATCH_CUTOFF = new Date(
  "2026-07-13T14:35:00.000Z",
);

export const QUARANTINE_RELEASED = "RELEASED" as const;
export const QUARANTINE_EXPIRED = "EXPIRED" as const;

export interface DispatchQuarantineRecord {
  createdAt: Date;
  dispatchQuarantineDecision?: string | null;
}

export function isRealVideoDispatchMode(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if ((env.VIDEO_PROVIDER ?? "shuyu").trim().toLowerCase() === "mock") {
    return false;
  }
  return ["0", "false", "no", "off"].includes(
    (env.VIDEO_ENGINE_MOCK ?? "").trim().toLowerCase(),
  );
}

export function isHistoricalDispatchQuarantined(
  record: DispatchQuarantineRecord,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (record.dispatchQuarantineDecision === QUARANTINE_EXPIRED) return true;
  if (record.dispatchQuarantineDecision === QUARANTINE_RELEASED) return false;
  return (
    isRealVideoDispatchMode(env) &&
    record.createdAt.getTime() <= HISTORICAL_DISPATCH_CUTOFF.getTime()
  );
}
