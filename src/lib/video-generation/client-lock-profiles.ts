/**
 * Per-client hard-lock profiles for video generation.
 *
 * Today only SunnyShutter (`sunnyshutter`) has a locked precondition pack
 * (safe shots, locked contact end card, Image2 storyboard-first). Other merchants must NOT
 * inherit these gates. Add a new profile id when onboarding the next client.
 */

export const SUNNYSHUTTER_CLIENT_LOCK_ID = "sunnyshutter" as const;

/** Extensible union — add future client ids here when their pack is ready. */
export type ClientLockProfileId = typeof SUNNYSHUTTER_CLIENT_LOCK_ID;

export type ClientLockHints = {
  /** Explicit profile id (preferred). */
  clientLockProfileId?: string | null;
  brandName?: string | null;
};

export function normalizeClientLockProfileId(
  raw?: string | null,
): ClientLockProfileId | null {
  if (!raw?.trim()) return null;
  const normalized = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (
    normalized === "sunnyshutter" ||
    normalized === "sunny-shutter" ||
    normalized === "sunny.shutter"
  ) {
    return SUNNYSHUTTER_CLIENT_LOCK_ID;
  }
  return null;
}

/**
 * Resolve which client lock pack applies. Returns null for ordinary customers
 * (no SunnyShutter / shutter-specific hard gates).
 */
export function resolveClientLockProfile(
  hints: ClientLockHints,
): ClientLockProfileId | null {
  const explicit = normalizeClientLockProfileId(hints.clientLockProfileId);
  if (explicit) return explicit;

  const brandName = hints.brandName?.toLowerCase();
  if (!brandName) return null;

  if (/sunny[\s._-]*shutter/.test(brandName)) return SUNNYSHUTTER_CLIENT_LOCK_ID;
  return null;
}

export function usesSunnyShutterLocks(
  profile: ClientLockProfileId | null | undefined,
): boolean {
  return profile === SUNNYSHUTTER_CLIENT_LOCK_ID;
}
