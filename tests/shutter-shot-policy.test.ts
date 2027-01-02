import assert from "node:assert/strict";
import test from "node:test";
import { findUnsafeShutterPromptViolations } from "../src/lib/video-generation/shutter-shot-policy";

test("unsafe detector blocks hand-on-tilt-bar and related suicide shots", () => {
  const violations = findUnsafeShutterPromptViolations(
    [
      "Close-up of her hand gripping the thin vertical tilt bar",
      "she twists the louvers with her fingers",
      "extreme macro of dense louvers while fingers adjust one slat",
    ].join("\n"),
  );
  const codes = violations.map((v) => v.code);
  assert.ok(codes.includes("hand_on_tilt_bar"));
  assert.ok(codes.includes("finger_adjust_louver"));
});

/// Safe prompts as the SunnyShutter scripts wrote them, word for word: the mechanics block and the motion lines name what is forbidden.
const MECHANICS = `PRODUCT MECHANICS PRECONDITIONS (must obey):
- These are plantation shutters (solid louvers on a hinged panel), NOT a door and NOT curtains.
- Allowed motions only: (1) whole panel swings open/closed on side hinges like a door; (2) all louvers tilt together slowly as one unit; (3) camera move with shutters static.
- Forbidden: fingers gripping/twisting the thin vertical tilt bar; broken/discontinuous tilt bar; jagged teeth on the tilt bar; melting hands into wood; inventing hardware; uneven louver spacing; warping frames.
- The vertical tilt bar, if visible, must remain one continuous straight rod — never split, float, or offset.
- Keep shutter geometry identical to the reference images: louver width, frame color, panel layout, hinge side.
- Prefer medium/wide shots. Avoid extreme close-ups of hand-on-tilt-bar.`;
const SAFE_MOTIONS = {
  static_product: "MOTION LOCK: shutters stay static; only a gentle camera push or hold is allowed.",
  panel_hinge_open:
    "MOTION LOCK: exactly one whole shutter panel slowly swings open/closed on its side hinges like a door. No hand on the tilt bar. No single-louver fingering.",
  louver_tilt_no_hands:
    "MOTION LOCK: all louvers tilt together slowly as one unit. No hands in frame. Tilt bar stays one continuous straight rod.",
  presenter_point_only:
    "MOTION LOCK: presenter may point at the shutters from a medium/wide shot but must never touch the tilt bar or individual louvers.",
};

function safePrompt(motion: keyof typeof SAFE_MOTIONS, productName: string, beats: string[], locks: string[] = []): string {
  return [
    "9:16 vertical premium home-decor ad segment.",
    `Product: ${productName}.`,
    "",
    MECHANICS,
    "",
    "PRODUCT IDENTITY LOCK:\nUse only the supplied product reference images as visual truth from multiple angles. Preserve louver width, frame color, panel layout, hinge side, material and proportions in every frame. Never redesign the shutters.",
    "",
    SAFE_MOTIONS[motion],
    "",
    "PLOT LOCK (follow this storyboard direction exactly; do not invent extra actions):",
    ...beats.map((beat) => `- ${beat}`),
    ...locks.flatMap((lock) => ["", lock]),
    "",
    "Style: photorealistic real-footage look, stable camera, medium/wide preferred.",
    "no on-screen text, no logos, no captions, no URLs, no QR codes, no watermarks.",
  ].join("\n");
}

test("safe prompts stay dispatchable across all motions: what they forbid is not a request", () => {
  for (const motion of Object.keys(SAFE_MOTIONS) as Array<keyof typeof SAFE_MOTIONS>) {
    const prompt = safePrompt(motion, "white plantation shutters", [`demonstrate ${motion} safely in medium/wide shots`]);
    assert.equal(
      findUnsafeShutterPromptViolations(prompt).length,
      0,
      `motion ${motion} was flagged as unsafe`,
    );
  }
});

test("a safe prompt with character, voice and expression locks stays dispatchable", () => {
  const prompt = safePrompt(
    "panel_hinge_open",
    "custom plantation shutters",
    [
      "0-5s: wide room hold on the shutter wall",
      "5-12s: one panel swings open on side hinges",
      "12-15s: hold on the open view",
    ],
    [
      "CHARACTER LOCK:\none Canadian consultant, mid-30s, auburn hair, navy blazer over white top",
      "VOICE/TONE LOCK:\nwarm spoken Canadian English, quiet room ambience, no music",
      "MICRO-EXPRESSION LOCK:\nsoft genuine smile, no exaggerated faces",
    ],
  );
  assert.equal(findUnsafeShutterPromptViolations(prompt).length, 0);
});
