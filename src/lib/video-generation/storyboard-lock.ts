/**
 * Image2 storyboard-first hard gate — **SunnyShutter client only**.
 *
 * Peer guidance (WeChat): generate storyboard with Image2 / gpt-image-2 BEFORE
 * Seedance submit for shutter / presenter plot-locked runs. Text beats alone
 * (PLOT LOCK) are not enough — visual keyframes must exist.
 *
 * Other merchants do not inherit this gate; add a new client lock profile when
 * onboarding the next customer.
 *
 * Spec: docs/acceptance/shutter-safe-shot-policy.md
 */

import {
  resolveClientLockProfile,
  usesSunnyShutterLocks,
  type ClientLockProfileId,
} from "@/lib/video-generation/client-lock-profiles";

/** Prompts that carry a plot lock or the shutter mechanics block imply storyboard-first. */
export function promptImpliesStoryboardFirst(prompt: string): boolean {
  if (!prompt?.trim()) return false;
  return (
    /PRODUCT MECHANICS PRECONDITIONS/i.test(prompt) ||
    /\bPLOT LOCK\b/i.test(prompt)
  );
}

export function storyboardGateIssues(args: {
  prompts: string[];
  /** Only SunnyShutter enables this gate; other clients always get []. */
  clientLockProfileId?: ClientLockProfileId | string | null;
}): Array<{ code: string; message: string }> {
  const profile = resolveClientLockProfile({
    clientLockProfileId: args.clientLockProfileId,
  });
  if (!usesSunnyShutterLocks(profile)) return [];

  if (!args.prompts.some(promptImpliesStoryboardFirst)) return [];
  return [
    {
      code: "missing_image2_storyboard",
      message:
        "SunnyShutter storyboard-first gate: missing image2 storyboard artifact — generate storyboard frames with gpt-image-2 (Image2) before Seedance submit. Generate Image2 (gpt-image-2) keyframes before Seedance submit.",
    },
  ];
}
