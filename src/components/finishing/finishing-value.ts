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
  /** Logo 的素材编号：下单时交给服务端的就是它 */
  logoAssetId: string | null;
  isDefault: boolean;
}

type BrandChoice = Pick<FinishingValue, "brandId" | "logoAssetId" | "signoffBrand">;

/**
 * 这条片用的是哪个品牌：先认记下来的那个；没记、或者它已经不在了（换了设备、改成片、再做一条、品牌移走了），
 * 认快照里那张 Logo 是谁的，再认落款上写的名字，都认不出就是默认的（排在最前的那个）。没存过品牌 = null。
 */
export function chosenBrand(brands: readonly FinishingBrand[], value: BrandChoice): FinishingBrand | null {
  const name = value.signoffBrand.trim();
  return (
    brands.find((brand) => brand.id === value.brandId) ??
    brands.find((brand) => brand.logoAssetId !== null && brand.logoAssetId === value.logoAssetId) ??
    brands.find((brand) => name !== "" && brand.brandName === name) ??
    brands[0] ??
    null
  );
}

/** 这条片角上和片尾用的那张 Logo：选定的那个品牌的。它没有 Logo 就是 null，不拿别的品牌的图顶上。 */
export function chosenLogo(brands: readonly FinishingBrand[], value: BrandChoice): { assetId: string; url: string } | null {
  const brand = chosenBrand(brands, value);
  return brand?.logoAssetId && brand.logoUrl ? { assetId: brand.logoAssetId, url: brand.logoUrl } : null;
}

/**
 * 换一个品牌要改哪几项：Logo 一定跟着换。落款的名字和那句话，开着落款、或者还是原来那个品牌的原话（没写过也算）才换；
 * 落款关着、商家又自己改过字，就不动她写的。
 */
export function brandChange(brands: readonly FinishingBrand[], value: FinishingValue, next: FinishingBrand): Partial<FinishingValue> {
  const previous = chosenBrand(brands, value);
  const name = value.signoffBrand.trim();
  const untouched = name === "" || (name === previous?.brandName && value.signoffCta.trim() === previous.cta);
  return {
    brandId: next.id,
    logoAssetId: next.logoAssetId ?? undefined,
    ...(value.signoffEnabled || untouched ? { signoffBrand: next.brandName, signoffCta: next.cta } : {}),
  };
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
