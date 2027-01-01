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

/// Safe shots as the SunnyShutter scripts wrote them: the mechanics block and the motion lines name what is forbidden.
const MECHANICS = [
  "PRODUCT MECHANICS PRECONDITIONS (must obey):",
  "- Allowed motions only: (1) whole panel swings open/closed on side hinges like a door; (2) all louvers tilt together slowly as one unit; (3) camera move with shutters static.",
  "- Forbidden: fingers gripping/twisting the thin vertical tilt bar; broken/discontinuous tilt bar; melting hands into wood.",
  "- Prefer medium/wide shots. Avoid extreme close-ups of hand-on-tilt-bar.",
].join("\n");
const SAFE_MOTIONS = [
  "MOTION LOCK: shutters stay static; only a gentle camera push or hold is allowed.",
  "MOTION LOCK: exactly one whole shutter panel slowly swings open/closed on its side hinges like a door. No hand on the tilt bar. No single-louver fingering.",
  "MOTION LOCK: all louvers tilt together slowly as one unit. No hands in frame. Tilt bar stays one continuous straight rod.",
  "MOTION LOCK: presenter may point at the shutters from a medium/wide shot but must never touch the tilt bar or individual louvers.",
];

test("safe prompts stay dispatchable across all motions: what they forbid is not a request", () => {
  for (const motion of SAFE_MOTIONS) {
    const prompt = `Product: white plantation shutters.\n\n${MECHANICS}\n\n${motion}\n\nPLOT LOCK:\n- wide room hold on the shutter wall`;
    assert.equal(
      findUnsafeShutterPromptViolations(prompt).length,
      0,
      `${motion} was flagged as unsafe`,
    );
  }
});
