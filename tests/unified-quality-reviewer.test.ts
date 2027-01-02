import assert from "node:assert/strict";
import test from "node:test";
import { buildQualityReview } from "../src/lib/video-generation/quality-reviewer";
import type {
  BrandPackagingPlan,
  CreativeBrief,
  InputClassification,
  UploadedAsset,
  VideoSegment,
} from "../src/types/video-generation";

function aiSeg(order: number, prompt: string): VideoSegment {
  return {
    id: `seg_${order}`,
    order,
    type: "ai_generated_clip",
    role: "hook",
    durationSeconds: 15,
    purpose: "test",
    prompt,
    negativePrompt: "no logo, no brand text",
    sourceAssetIds: [],
    uploadedAssetId: null,
    cameraDirection: "static",
    visualDirection: "warm",
    outputSpec: { aspectRatio: "9:16", resolution: "1080x1920" },
  };
}

const baseBrief: CreativeBrief = {
  hook: "Cinematic open",
  narrative: "Authentic UGC",
  targetAudience: "Daily users",
  corePainPoint: "Lack of authentic content",
  emotionalAngle: "Confidence",
  keySellingPoints: ["Real moments"],
  cta: "Tap to shop",
  platformFit: "tiktok 9:16",
  recommendedDurationReason: "Hook + payoff",
  angleVariants: [],
};

const baseClass: InputClassification = {
  userType: "business",
  generationMode: "text_to_video_ad",
  videoGoal: "product_ad",
  targetPlatform: "tiktok",
  needsCTA: true,
  needsBrandPackaging: true,
  needsUserClipInsertion: false,
  confidence: 0.9,
  missingFields: [],
  warnings: [],
};

const baseBrand: BrandPackagingPlan = {
  mode: "auto_end_card",
  logoAssetId: "lg",
  endCardDurationSeconds: 3,
  cta: "Tap to shop",
  brandName: "Acme",
  slogan: null,
  website: null,
  renderStrategy: "render_ffmpeg_overlay",
  warnings: [],
};

test("[unified-quality-reviewer] clean plan → canDispatch=true, score high", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [
      aiSeg(
        0,
        "9:16 vertical cinematic close-up of fresh produce in a sunlit kitchen, soft natural light",
      ),
      aiSeg(
        1,
        "9:16 vertical handheld over-the-shoulder shot of hands preparing breakfast",
      ),
    ],
    creativeBrief: baseBrief,
  });
  assert.equal(review.canDispatch, true);
  assert.equal(review.blockers.length, 0);
  assert.deepEqual(review.warnings, []);
  assert.ok(review.score >= 90);
});

test("[unified-quality-reviewer] no end card, so no logo or brand name needed → no warning", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: { ...baseBrand, mode: "none", logoAssetId: null, brandName: null },
    segments: [],
    creativeBrief: baseBrief,
  });
  assert.deepEqual(review.warnings, []);
});

test("[unified-quality-reviewer] 'render the logo' → blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [
      aiSeg(0, "9:16 vertical: please render the logo prominently in the center"),
    ],
    creativeBrief: baseBrief,
  });
  assert.equal(review.canDispatch, false);
  assert.ok(review.blockers.some((b) => b.code === "seedance_logo_request"));
});

test("[unified-quality-reviewer] URL in prompt → blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [
      aiSeg(
        0,
        "9:16 hero shot of bottle with overlay text https://acme.example.com written across",
      ),
    ],
    creativeBrief: baseBrief,
  });
  assert.ok(review.blockers.some((b) => b.code === "seedance_url"));
});

test("[unified-quality-reviewer] QR code phrase → blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "Hero shot with QR code in the lower right corner")],
    creativeBrief: baseBrief,
  });
  assert.ok(review.blockers.some((b) => b.code === "seedance_qr_code"));
});

test("[unified-quality-reviewer] CTA phrase 'buy now' → blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "Closing shot with 'buy now' text rendered on the screen")],
    creativeBrief: baseBrief,
  });
  assert.ok(review.blockers.some((b) => b.code === "seedance_cta_text"));
});

test("[unified-quality-reviewer] image_to_video without product image → blocker", () => {
  const review = buildQualityReview({
    classification: { ...baseClass, generationMode: "image_to_video_ad" },
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "Cinematic product shot in real-world setting with soft daylight")],
    creativeBrief: baseBrief,
  });
  assert.ok(review.blockers.some((b) => b.code === "missing_product_image"));
});

test("[unified-quality-reviewer] mixed_assets without uploaded VIDEO → blocker", () => {
  const imageOnly: UploadedAsset = {
    id: "i1",
    type: "IMAGE",
    inferredRole: "product_image",
    roleConfidence: 0.8,
    url: "x",
    mimeType: "image/jpeg",
    fileName: "hero.jpg",
  };
  const review = buildQualityReview({
    classification: { ...baseClass, generationMode: "mixed_assets_to_video_ad" },
    classifiedAssets: [imageOnly],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "Cinematic shot of product in warm natural light")],
    creativeBrief: baseBrief,
  });
  assert.ok(review.blockers.some((b) => b.code === "missing_uploaded_clip"));
});

test("[unified-quality-reviewer] short prompt → warning, NOT blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "Hero shot")],
    creativeBrief: baseBrief,
  });
  assert.equal(review.canDispatch, true);
  assert.ok(review.warnings.some((w) => w.code === "prompt_too_short"));
});

test("[unified-quality-reviewer] one prompt with several violations: every one is a blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: baseBrand,
    segments: [aiSeg(0, "show the logo prominently and render the text 'Tap to shop' over the QR code")],
    creativeBrief: baseBrief,
  });
  const codes = review.blockers.map((i) => i.code);
  assert.ok(codes.includes("seedance_logo_request"));
  assert.ok(codes.includes("seedance_render_text"));
  assert.ok(codes.includes("seedance_qr_code"));
});

test("[unified-quality-reviewer] shutter suicide-shot prompts are hard blockers for SunnyShutter only", () => {
  const suicidal =
    "Close-up: her hand grips the thin vertical tilt bar and twists the louvers";
  const sunnyBrand = {
    ...baseBrand,
    brandName: "SUNNY Shutters",
    contactLines: [
      "Call / Text 647-857-8669",
      "690 Progress Ave, Unit 7&8, Scarborough, ON",
    ],
  };
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: sunnyBrand,
    segments: [aiSeg(1, suicidal)],
    creativeBrief: baseBrief,
    clientLockProfileId: "sunnyshutter",
  });
  assert.equal(review.canDispatch, false);
  assert.ok(
    review.blockers.some((b) => b.code.startsWith("shutter_")),
    "expected shutter_* blocker",
  );

  const otherClient = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: { ...baseBrand, brandName: "Acme Blinds" },
    segments: [aiSeg(1, suicidal)],
    creativeBrief: baseBrief,
  });
  assert.equal(
    otherClient.blockers.some((b) => b.code.startsWith("shutter_")),
    false,
    "other clients must not inherit SunnyShutter shutter gates",
  );

  const fingers = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: sunnyBrand,
    segments: [aiSeg(1, "fingers adjust one individual louver in extreme macro of dense louvers")],
    creativeBrief: baseBrief,
    clientLockProfileId: "sunnyshutter",
  });
  assert.ok(fingers.blockers.some((b) => b.code === "shutter_finger_adjust_louver"));
});

test("[unified-quality-reviewer] SunnyShutter missing phone/address end card is a blocker", () => {
  const review = buildQualityReview({
    classification: baseClass,
    classifiedAssets: [],
    brandPackaging: {
      ...baseBrand,
      brandName: "SUNNY Shutters",
      contactLines: null,
    },
    segments: [aiSeg(1, "Wide product hold of plantation shutters")],
    creativeBrief: baseBrief,
    clientLockProfileId: "sunnyshutter",
  });
  assert.equal(review.canDispatch, false);
  assert.ok(
    review.blockers.some((b) => b.code.startsWith("sunnyshutter_end_card_")),
  );
});
