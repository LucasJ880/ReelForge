import { formatNumber } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

/**
 * 读数注册表（1025 · B1.2）：跨页读数的名字、口径、数据源与颜色只在这里写一次，每种界面语言一栏。
 *
 * 规则：**同名必同值**。创作页、成品库、壳层出现同一个名字，一律从同一个 id 取名字与口径，
 * 数值也只来自同一个数据源（exchange-readings 的 DB 计数）。
 * 之前「近 24 小时成片 / 近 24 小时成交」「失败」三个数混在一起，就是因为每页各写各的。
 *
 * 纯数据：不引 React、不引服务端模块，'use client' 组件可以安全 import。
 */

export type ReadingTone = "neutral" | "live" | "filled" | "winner" | "fault" | "ai";

/** 数据源：pulse = loadPulse（壳层同源）；readings = loadExchangeReadings；usage = UserUsagePeriod；其余是页面自有的 DB 计数。 */
export type ReadingSource = "pulse" | "readings" | "usage";

type Translated = Readonly<Record<Locale, string>>;

export type ReadingDefinition = {
  readonly name: Translated;
  /** 统计口径：一句话写清楚数的是什么、不数什么。悬停可见，读屏读得到。 */
  readonly formula: Translated;
  readonly source: ReadingSource;
  /** 数值大于 0 时的颜色；为 0 时一律中性（零就写零，不上色）。 */
  readonly tone: ReadingTone;
};

export const READINGS = {
  generating: {
    name: { "en-US": "Generating", "fr-CA": "En création", "zh-CN": "生成中" },
    formula: {
      "en-US": "Videos being made right now",
      "fr-CA": "Vidéos en cours de création en ce moment",
      "zh-CN": "视频模型正在生成的视频条数",
    },
    source: "pulse",
    tone: "live",
  },
  needsAttention: {
    name: { "en-US": "Needs attention", "fr-CA": "À régler", "zh-CN": "需要处理" },
    formula: {
      "en-US": "Videos from the last 7 days that didn't work out and that you haven't marked as seen",
      "fr-CA": "Vidéos des 7\u00a0derniers jours qui n'ont pas fonctionné et que vous n'avez pas marquées comme vues",
      "zh-CN": "近 7 天未重试成功、还没看过的失败视频",
    },
    source: "pulse",
    tone: "fault",
  },
  filled24h: {
    name: { "en-US": "Ready · last 24 h", "fr-CA": "Prêtes · dernières 24\u00a0h", "zh-CN": "近 24 小时成片" },
    formula: {
      "en-US": "Videos finished in the last 24 hours",
      "fr-CA": "Vidéos terminées dans les dernières 24\u00a0heures",
      "zh-CN": "已成片的视频，不含图文帖",
    },
    source: "readings",
    tone: "filled",
  },
  successRate7d: {
    name: { "en-US": "Success rate · 7 days", "fr-CA": "Taux de réussite · 7\u00a0jours", "zh-CN": "近 7 天成片率" },
    formula: {
      "en-US": "Finished videos out of all those that finished or failed",
      "fr-CA": "Vidéos terminées par rapport à toutes celles qui ont abouti ou échoué",
      "zh-CN": "成片 ÷（成片 + 失败）",
    },
    source: "readings",
    tone: "neutral",
  },
  finished: {
    name: { "en-US": "Finished", "fr-CA": "Terminées", "zh-CN": "成品" },
    formula: {
      "en-US": "All your finished videos, plus posts with images",
      "fr-CA": "Toutes vos vidéos terminées, plus les publications avec images",
      "zh-CN": "全部已成片视频 + 已出图的图文帖",
    },
    source: "readings",
    tone: "filled",
  },
  /// 2026-11-10：成品库第三格之前恒为「—」、说明还写着已停用的品牌封装；换成真实读数。
  /// 发布包只做抖音，所以这一格只在中文界面出现（成品库页按语言决定摆不摆）
  publishRegistered: {
    name: { "en-US": "Publish logged", "fr-CA": "Publications consignées", "zh-CN": "已登记发布" },
    formula: {
      "en-US": "Videos with a publish logged in the Douyin kit (withdrawn ones excluded)",
      "fr-CA": "Vidéos dont la publication est consignée dans la trousse Douyin (sans celles qui ont été retirées)",
      "zh-CN": "在抖音发布包里登记过发布的成片（撤销的不算）",
    },
    source: "readings",
    tone: "filled",
  },
  monthlyQuota: {
    name: { "en-US": "This month", "fr-CA": "Ce mois-ci", "zh-CN": "本月额度" },
    formula: {
      "en-US": "Videos used this month out of your plan, including those being made. Videos that fail or that you cancel don't count.",
      "fr-CA": "Vidéos utilisées ce mois-ci sur celles de votre forfait, y compris celles en création. Celles qui échouent ou que vous annulez ne comptent pas.",
      "zh-CN": "已用（含生成中）÷ 套餐上限 · UTC 自然月 · 失败与取消返还",
    },
    source: "usage",
    tone: "neutral",
  },
} as const satisfies Record<string, ReadingDefinition>;

export type ReadingId = keyof typeof READINGS;

export type ReadingStat = {
  id: ReadingId;
  label: string;
  value: string | number;
  caption: string;
  tone: ReadingTone;
};

export function readingName(id: ReadingId, locale: Locale): string {
  return READINGS[id].name[locale];
}

export function readingFormula(id: ReadingId, locale: Locale): string {
  return READINGS[id].formula[locale];
}

/**
 * 读数墙的一格：名字与口径来自注册表，颜色按「大于 0 才上色」。
 * value 传数字（或已格式化的文本，如「79%」「3 / 30」，文本一律中性，要上色自己传 tone）。
 */
export function readingStat(
  id: ReadingId,
  value: number | string | null,
  locale: Locale,
  options: { tone?: ReadingTone } = {},
): ReadingStat {
  const filled = typeof value === "number" && value > 0;
  return {
    id,
    label: readingName(id, locale),
    value: value === null ? "—" : value,
    caption: readingFormula(id, locale),
    tone: options.tone ?? (filled ? READINGS[id].tone : "neutral"),
  };
}

/** 成片率：没有样本时为 null，界面写「—」；百分号按语言写（法语是「90 %」）。 */
export function formatRate(rate: number | null, locale: Locale): string {
  return rate === null ? "—" : formatNumber(locale, rate / 100, { style: "percent" });
}

/** 额度格：「已用 / 上限」。用满时上金色（需要你处理的数字）。 */
export function quotaStat(used: number, limit: number, locale: Locale): ReadingStat {
  return readingStat("monthlyQuota", `${used} / ${limit}`, locale, {
    tone: limit > 0 && used >= limit ? "winner" : "neutral",
  });
}
