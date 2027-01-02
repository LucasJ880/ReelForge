import assert from "node:assert/strict";
import test from "node:test";
import { promptImpliesStoryboardFirst } from "../src/lib/video-generation/storyboard-lock";
import { buildQualityReview } from "../src/lib/video-generation/quality-reviewer";
import type {
  BrandPackagingPlan,
  CreativeBrief,
  InputClassification,
  VideoSegment,
} from "../src/types/video-generation";

/// A shutter prompt as the SunnyShutter scripts wrote it: the mechanics block and the plot lock are what the gate looks for.
const SHUTTER_PROMPT = [
  "9:16 vertical premium home-decor ad segment.",
  "Product: custom plantation shutters.",
  "PRODUCT MECHANICS PRECONDITIONS (must obey):",
  "- These are plantation shutters (solid louvers on a hinged panel), NOT a door and NOT curtains.",
  "PLOT LOCK (follow this storyboard direction exactly; do not invent extra actions):",
  "- presenter points at shutters from medium shot",
].join("\n");

test("safe shutter prompts imply storyboard-first", () => {
  assert.equal(promptImpliesStoryboardFirst(SHUTTER_PROMPT), true);
  assert.equal(
    promptImpliesStoryboardFirst(
      "9:16 cinematic kitchen produce shot with soft daylight",
    ),
    false,
  );
});

test("quality-reviewer blocks shutter plot-lock prompts without image2 storyboard", () => {
  const segment: VideoSegment = {
    id: "seg_0",
    order: 0,
    type: "ai_generated_clip",
    role: "demo",
    durationSeconds: 15,
    purpose: "shutter demo",
    prompt: SHUTTER_PROMPT,
    sourceAssetIds: [],
    outputSpec: { aspectRatio: "9:16", resolution: "1080x1920" },
  };
  const classification: InputClassification = {
    userType: "business",
    generationMode: "image_to_video_ad",
    videoGoal: "product_ad",
    targetPlatform: "tiktok",
    needsCTA: true,
    needsBrandPackaging: true,
    needsUserClipInsertion: false,
    confidence: 0.9,
    missingFields: [],
    warnings: [],
  };
  const brief: CreativeBrief = {
    hook: "custom shutters",
    narrative: "demo",
    targetAudience: "homeowners",
    corePainPoint: "glare",
    emotionalAngle: "calm",
    keySellingPoints: ["custom fit"],
    platformFit: "tiktok",
    recommendedDurationReason: "30s",
    angleVariants: [],
  };
  const brand: BrandPackagingPlan = {
    mode: "auto_end_card",
    logoAssetId: "lg",
    endCardDurationSeconds: 3,
    cta: "Book Your FREE In-Home Quote",
    brandName: "SUNNY Shutters",
    contactLines: [
      "Call / Text 647-857-8669",
      "690 Progress Ave, Unit 7&8, Scarborough, ON",
    ],
    renderStrategy: "render_ffmpeg_overlay",
    warnings: [],
  };

  const blocked = buildQualityReview({
    classification,
    classifiedAssets: [
      {
        id: "p1",
        type: "IMAGE",
        inferredRole: "product_image",
        roleConfidence: 1,
        url: "https://example.com/product.jpg",
        mimeType: "image/jpeg",
        fileName: "product.jpg",
      },
    ],
    brandPackaging: brand,
    segments: [segment],
    creativeBrief: brief,
    clientLockProfileId: "sunnyshutter",
  });
  assert.equal(blocked.canDispatch, false);
  assert.ok(
    blocked.blockers.some((b) => b.code === "missing_image2_storyboard"),
  );

  /// Non-SunnyShutter brand with same plot-lock prompt: no storyboard gate
  const other = buildQualityReview({
    classification,
    classifiedAssets: [
      {
        id: "p1",
        type: "IMAGE",
        inferredRole: "product_image",
        roleConfidence: 1,
        url: "https://example.com/product.jpg",
        mimeType: "image/jpeg",
        fileName: "product.jpg",
      },
    ],
    brandPackaging: { ...brand, brandName: "Acme Blinds Co" },
    segments: [segment],
    creativeBrief: brief,
  });
  assert.equal(
    other.blockers.some((b) => b.code === "missing_image2_storyboard"),
    false,
  );
});
