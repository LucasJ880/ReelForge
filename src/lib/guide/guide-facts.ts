import { QUOTA_LIMITS, STORYBOARD_ROUNDS_PER_MONTH, TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY } from "@/lib/config/quota-tiers";
import { PRODUCT_IMAGES_USED } from "@/lib/create/product-photo";
import { UNFINISHED_KEPT_DAYS } from "@/lib/create/unfinished-kept";
import type { GuideFacts } from "@/lib/guide/guide-articles";
import { resolveQuotaPlan } from "@/lib/services/quota-service";
import { DIRECTOR_OPENING_CANDIDATES } from "@/lib/video-generation/director-line";
import { STORYBOARD_FRAME_MAX_REGENERATIONS } from "@/lib/video-generation/storyboard-frame-inputs";

/** 指南里的数：读的人自己那一档的上限，和各条规则自己的常量。规则改了，指南跟着变。 */
export async function guideFacts(userId: string): Promise<GuideFacts> {
  const plan = await resolveQuotaPlan(userId);
  return {
    videos: QUOTA_LIMITS[plan].VIDEO_DISPATCH,
    scripts: STORYBOARD_ROUNDS_PER_MONTH[plan],
    filming: QUOTA_LIMITS[plan].SEEDANCE_SEGMENT,
    frames: DIRECTOR_OPENING_CANDIDATES,
    redraws: STORYBOARD_FRAME_MAX_REGENERATIONS,
    framesPerDay: plan === "trial" ? TRIAL_OPENING_FRAMES_PER_ACCOUNT_PER_DAY : null,
    photosUsed: PRODUCT_IMAGES_USED,
    keepDays: UNFINISHED_KEPT_DAYS,
  };
}
