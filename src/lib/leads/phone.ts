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

/// 各种空格（不断行、窄、全角）、各种横线（不断行连字符、短横、长横、全角）、斜线
const SPACES_RE = /[\u00a0\u2007\u2009\u202f\u3000]/gu;
const DASHES_RE = /[\u2010-\u2015\u2212\uff0d/\uff0f]/gu;
/// 全角的数字、加号、括号、句点、井号：中文输入法下打出来的，和半角的差一个固定的码位
const FULL_WIDTH_RE = /[\uff10-\uff19\uff0b\uff08\uff09\uff0e\uff03]/gu;

/**
 * 同一个号码的各种写法归成一种：手机键盘、从网页上复制、中文输入法各打各的字符
 *（「514 555-0199」中间是不断行空格、「514‑555‑0199」是不断行连字符、「５１４…」是全角、「514/555-0199」）。
 * 一个字符换一个字符，长度不变。表单、服务端校验、拨号链接、去重键都经过 splitPhone，所以只在这里做一次。
 */
export function tidyPhone(raw: string): string {
  return raw
    .replace(SPACES_RE, " ")
    .replace(DASHES_RE, "-")
    .replace(FULL_WIDTH_RE, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .trim();
}

export function splitPhone(raw: string): { number: string; extension: string | null } {
  const value = tidyPhone(raw);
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
  const value = tidyPhone(raw);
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
