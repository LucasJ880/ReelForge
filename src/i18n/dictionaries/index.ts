import type { Dictionary } from "../types";
import type { Locale } from "../config";
import { enUS } from "./en-US";
import { frCA } from "./fr-CA";
import { zhCN } from "./zh-CN";

const DICTIONARIES: Record<Locale, Dictionary> = { "en-US": enUS, "fr-CA": frCA, "zh-CN": zhCN };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
