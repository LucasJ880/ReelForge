/**
 * 电话号码认哪些写法。询盘表单（浏览器）和 lead-service（服务端）共用这一份，不会一边放行、另一边拒绝。
 * 加拿大的公司电话常带分机：「416-555-0199 ext. 12」「x5」，法语写「poste 12」。
 */

/// 「(416) 555-0100」「+1 416.555.0100」「138 1234 5678」这类常见写法；位数另算（7–15 位）
const NUMBER_RE = /^\+?[0-9 ().-]{6,30}$/;
/// 号码后面的分机：ext. / extension / x，法语 poste 或 p.，中文 分机 / 转，也有人只写 #；外面套一对括号也认
const EXTENSION_RE = /[\s,;(]*(?:ext(?:ension)?|x|p(?:oste)?|分机|转|#)[\s.:]*(\d{1,6})\)?$/iu;

/// 号码加分机最长写到「+1 (416) 555-0199 extension 12345」
export const PHONE_MAX_LENGTH = 40;

export function splitPhone(raw: string): { number: string; extension: string | null } {
  const value = raw.trim();
  const match = EXTENSION_RE.exec(value);
  return match ? { number: value.slice(0, match.index), extension: match[1] } : { number: value, extension: null };
}

export function isPlausiblePhone(raw: string): boolean {
  const { number } = splitPhone(raw);
  const digits = number.replace(/\D/g, "").length;
  return NUMBER_RE.test(number) && digits >= 7 && digits <= 15;
}

/** 显示时分成两段：号码，和带着前面那个词的分机（「poste 12」）。 */
export function phoneParts(raw: string): [number: string, extension: string | null] {
  const value = raw.trim();
  const { number, extension } = splitPhone(value);
  if (!extension) return [value, null];
  const label = value.slice(number.length).replace(/^[\s,;]+/, "");
  return [value.slice(0, -label.length).trimEnd(), label];
}

/** 一点就拨的链接。分机前放一个逗号：接通后停一下再按分机号；直接连在号码后面会拨成另一个号。 */
export function phoneHref(raw: string): string {
  const { number, extension } = splitPhone(raw);
  return `tel:${number.replace(/[^\d+]/g, "")}${extension ? `,${extension}` : ""}`;
}
