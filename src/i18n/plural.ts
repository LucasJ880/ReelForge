import type { Locale } from "./config";
import { interpolate } from "./translate";

/** 带数量的一句话，`{n}` 是那个数。 */
export interface PluralForms {
  /** 单数；中文这样不分单复数的语言不用写 */
  one?: string;
  other: string;
}

/** 单复数规则交给运行环境自带的表：英语只有 1 是单数，法语 0 和 1 都是。 */
export function plural(locale: Locale, n: number, forms: PluralForms): string {
  const singular = new Intl.PluralRules(locale).select(n) === "one";
  return interpolate((singular ? forms.one : undefined) ?? forms.other, { n });
}
