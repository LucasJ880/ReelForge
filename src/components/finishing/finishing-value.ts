import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { signoffProblemField, signoffTextProblem } from "@/lib/video-generation/brand-signoff";
import type { FinishingValue } from "@/lib/create/finishing-value";
import type { CaptionStyle } from "@/types/video-generation";
import { FINISHING_COPY } from "./finishing-copy";

export type { FinishingValue };

/** 商家存过的一个品牌：落款的名字和那句话从它来，Logo（可以没有）也是它的。 */
export interface FinishingBrand {
  id: string;
  /** 商家给这一份起的名字（多个品牌时拿它来挑） */
  name: string;
  brandName: string;
  cta: string;
  /** 没存 Logo = null */
  logoUrl: string | null;
  isDefault: boolean;
}

/**
 * 字幕样式只列渲染层真做得到的两档：plain = 常规字重细描边，其余 = 粗体厚描边。
 * 存着 karaoke 的旧片归到「醒目描边」，不改就照原值提交。
 */
export const CAPTION_STYLE_OPTIONS: ReadonlyArray<{ value: CaptionStyle; name: Record<Locale, string> }> = [
  { value: "word_by_word", name: { "en-US": "Bold outline", "fr-CA": "Contour épais", "zh-CN": "醒目描边" } },
  { value: "plain", name: { "en-US": "Clean", "fr-CA": "Sobre", "zh-CN": "简洁字幕" } },
];

export function captionStyleSelectValue(style: CaptionStyle): CaptionStyle {
  return style === "plain" ? "plain" : "word_by_word";
}

/** 发到哪里：只有竖屏才分平台；发抖音的恒带「AI 生成」。 */
export function postTarget(
  value: Pick<FinishingValue, "platform" | "aiLabel">,
  vertical: boolean,
): { platform: "douyin" | null; aiLabel: boolean } {
  const platform = vertical ? value.platform : null;
  return { platform, aiLabel: value.aiLabel || platform === "douyin" };
}

/** 落款那两行字还不能用：出在哪一格。关着、或者没问题 → null。 */
export function finishingProblem(value: Pick<FinishingValue, "signoffEnabled" | "signoffBrand" | "signoffCta">) {
  const problem = value.signoffEnabled ? signoffTextProblem(value.signoffBrand, value.signoffCta) : null;
  return problem ? signoffProblemField(problem) : null;
}

/** 一行话说清这条片会带上什么：「字幕 · 片尾落款：Kiln & Clay」。 */
export function finishingSummary(
  value: FinishingValue,
  { hasLogo, vertical }: { hasLogo: boolean; vertical: boolean },
  locale: Locale,
): string {
  const copy = FINISHING_COPY[locale].carries;
  const name = value.signoffBrand.trim();
  const items = [
    value.captionsEnabled && copy.captions,
    value.cornerLogo && hasLogo && copy.logo,
    value.signoffEnabled && (name ? interpolate(copy.endCardNamed, { name }) : copy.endCard),
    postTarget(value, vertical).aiLabel && copy.aiLabel,
  ].filter((item): item is string => Boolean(item));
  if (items.length === 0) return copy.nothing;
  const [first, ...rest] = items;
  return [first.charAt(0).toLocaleUpperCase(locale) + first.slice(1), ...rest].join(" · ");
}
