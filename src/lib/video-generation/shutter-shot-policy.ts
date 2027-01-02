/**
 * SunnyShutter-only plantation-shutter safe-shot hard gate.
 *
 * Applies to the `sunnyshutter` client lock profile for all of that merchant's
 * products. Other clients must not inherit this gate —
 * onboard a separate lock profile later.
 *
 * Goal: the SunnyShutter pipeline must never *request* suicide shots
 * (hand-on-tilt-bar, finger-adjusted louvers, etc.). Model residual
 * hallucinations on safe shots are handled by human frame QA.
 *
 * Spec: docs/acceptance/shutter-safe-shot-policy.md
 */

export type UnsafeShutterViolation = {
  code:
    | "hand_on_tilt_bar"
    | "finger_adjust_louver"
    | "rapid_multi_panel"
    | "extreme_louver_macro";
  message: string;
};

const UNSAFE_PATTERNS: Array<{
  code: UnsafeShutterViolation["code"];
  re: RegExp;
  message: string;
}> = [
  {
    code: "hand_on_tilt_bar",
    re: /\b(hand|finger|fingers|grip|gripping|grasp|hold|holding|twist|twisting)\b[\s\S]{0,40}\b(tilt\s*-?\s*bar|tilt\s*-?\s*rod|vertical\s+rod)\b|\b(tilt\s*-?\s*bar|tilt\s*-?\s*rod|vertical\s+rod)\b[\s\S]{0,40}\b(hand|finger|fingers|grip|gripping|grasp|twist|twisting)\b/i,
    message:
      "Prompt requests hand/finger interaction with the tilt bar. Use panel_hinge_open or louver_tilt_no_hands instead.",
  },
  {
    code: "finger_adjust_louver",
    re: /\b(finger|fingers|hand)\b[\s\S]{0,40}\b(louver|slat)s?\b[\s\S]{0,20}\b(adjust|tilt|twist|flick|push|pull)\b|\b(adjust|tilt|twist|flick)\b[\s\S]{0,20}\b(one|single|individual)\b[\s\S]{0,20}\b(louver|slat)\b/i,
    message:
      "Prompt requests finger adjustment of individual louvers. Only whole-panel or no-hands unified tilt is allowed.",
  },
  {
    code: "rapid_multi_panel",
    re: /\b(rapid|fast|quick|multiple|several)\b[\s\S]{0,30}\b(panels?)\b[\s\S]{0,30}\b(open|close|fold|swing)/i,
    message:
      "Prompt requests rapid or multi-panel folding. Limit to one slow hinge open.",
  },
  {
    code: "extreme_louver_macro",
    re: /\b(extreme\s+macro|macro\s+of\s+dense\s+louvers|close-?up\s+scan\s+of\s+(the\s+)?louvers)\b/i,
    message:
      "Prompt requests extreme dense-louver macro scanning, which warps parallel geometry.",
  },
];

/**
 * Strip prohibition / policy text so "Forbidden: fingers on tilt bar" does not
 * false-positive as a requested suicide shot.
 */
function actionablePromptText(prompt: string): string {
  return prompt
    .replace(
      /PRODUCT MECHANICS PRECONDITIONS[\s\S]*?(?=\n[A-Z][A-Z0-9 /_-]*LOCK:|\n*$)/i,
      "\n",
    )
    .replace(
      /^.*\b(forbidden|never|avoid|must not|do not|don't|no hands?|must never)\b.*$/gim,
      "",
    )
    .trim();
}

export function findUnsafeShutterPromptViolations(
  prompt: string,
): UnsafeShutterViolation[] {
  const text = actionablePromptText(prompt);
  if (!text) return [];
  const hits: UnsafeShutterViolation[] = [];
  for (const rule of UNSAFE_PATTERNS) {
    if (rule.re.test(text)) {
      hits.push({ code: rule.code, message: rule.message });
    }
  }
  return hits;
}
