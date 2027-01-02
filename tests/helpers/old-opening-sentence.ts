import { HOOK_ANGLES, stripHookAngle, type HookAngleId } from "../../src/lib/create/hook-angles";

/**
 * 2026-12-31 以前创作页的写法：把「换个开头」那一句补在描述末尾。
 * 这样的描述还在订单和故事板里，认出来、去掉它的代码要一直管用。
 */
export function withOldOpeningSentence(prompt: string, id: HookAngleId, language: "zh" | "en"): string {
  const angle = HOOK_ANGLES.find((item) => item.id === id)!;
  return `${stripHookAngle(prompt)}\n${angle[language === "zh" ? "zh-CN" : "en-US"].direction}`;
}
