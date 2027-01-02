/**
 * 故事板镜头卡（2026-10-28 ~ 11-17）：那时建故事板，AI 先给每一帧写一张镜头卡（首态、动作、尾态、机位、光色、谁说话），
 * 存成出帧提示词里的一行 `SHOT CARD:`。写卡的部分随分帧故事板 2026-11-17 一起下线，
 * 旧故事板的帧上还存着，这里只留读回的那一半：重做旧的一帧时沿用同一张卡。
 */
export const SHOT_CARD_LINE_PREFIX = "SHOT CARD: ";

/** 从帧提示词读回镜头卡正文（不含前缀）；没有 → null。 */
export function readShotCardFromFramePrompt(prompt: string | null | undefined): string | null {
  if (!prompt) return null;
  const line = prompt.split("\n").find((candidate) => candidate.startsWith(SHOT_CARD_LINE_PREFIX));
  const body = line?.slice(SHOT_CARD_LINE_PREFIX.length).trim();
  return body ? body : null;
}
