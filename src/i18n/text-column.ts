import type { Locale } from "./config";

/**
 * 风格卡、开场方式、字幕样式这些数据表，每条文字按 zh / en 两栏写在数据旁边：这种界面语言读哪一栏。
 * 加一种界面语言 = 那几张表各加一栏，再在这里加一行。
 */
/// 法语那一栏补齐之前，先看英语
export const TEXT_COLUMN: Record<Locale, "zh" | "en"> = { "zh-CN": "zh", "en-US": "en", "fr-CA": "en" };
