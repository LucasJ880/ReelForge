import type { Dictionary } from "../types";
import { zhCN } from "./zh-CN";
import { enUS } from "./en-US";
import { pickLocale, type Locale, type Localized } from "../config";

export const DICTIONARIES: Localized<Dictionary> = {
  "zh-CN": zhCN,
  "en-US": enUS,
};

export function getDictionary(locale: Locale): Dictionary {
  return pickLocale(DICTIONARIES, locale);
}
