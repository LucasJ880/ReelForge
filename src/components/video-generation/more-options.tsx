"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { LogoThumb } from "@/components/brand/logo-thumb";
import { UnshownText } from "@/components/brand/unshown-text";
import { AudioCaptionControls } from "@/components/video-generation/audio-caption-controls";
import { PostTargetField } from "@/components/video-generation/create-choices";
import { SelectField, TextField, ToggleField, type FieldOption } from "@/components/video-generation/create-fields";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { interpolate } from "@/i18n/translate";
import type { CreateOptions } from "@/lib/create/create-draft";
import { postTarget } from "@/lib/create/creation-request";
import { HOOK_ANGLES, type HookAngleId } from "@/lib/create/hook-angles";
import { applyProductSize, detectProductSize, PRODUCT_SIZE_MAX, SIZE_LANGUAGE, stripProductSize } from "@/lib/create/product-size";
import { signoffTextProblem } from "@/lib/video-generation/brand-signoff";
import {
  DIRECTOR_DESCRIPTION_MIN,
  DIRECTOR_STYLE_GROUPS,
  DIRECTOR_STYLES,
  directorStyle,
  directorStyleText,
} from "@/lib/video-generation/director-line-policy";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 大按钮差片尾那行字时，把焦点带到这两格 */
export const SIGNOFF_BRAND_ID = "create-signoff-brand";
export const SIGNOFF_CTA_ID = "create-signoff-cta";

interface OptionsCopy {
  style: string;
  styleAuto: string;
  styleAutoHint: string;
  opening: string;
  openingAuto: string;
  openingHint: string;
  size: string;
  sizePlaceholder: string;
  sizeHint: string;
  sizeLater: string;
  voice: string;
  cornerLogo: string;
  cornerLogoHint: string;
  cornerLogoMissing: string;
  openBrand: string;
  aiLabel: string;
  aiLabelHint: string;
  aiLabelDouyin: string;
  /** 收起来时那一行 */
  inUse: { style: string; opening: string; ownScript: string; on: string; captions: string; logo: string; aiLabel: string; endCard: string };
}

const COPY: Record<Locale, OptionsCopy> = {
  "zh-CN": {
    style: "风格",
    styleAuto: "自动匹配（推荐）",
    styleAutoHint: "AI 导演按你的商品和描述定拍法。想换一种感觉就在这里挑。",
    opening: "换个开头",
    openingAuto: "让 AI 导演定",
    openingHint: "头两秒决定别人划不划走。同一件商品换个开头，就是另一条视频。",
    size: "商品尺寸",
    sizePlaceholder: "例：直径约 8 厘米，一只手能握住",
    sizeHint: "写上实际大小，商品在画面里不容易忽大忽小。填好会在描述最后加一行。",
    sizeLater: "先写好上面的描述，这里就能填。",
    voice: "台词、配乐和音效都由 AI 导演写进脚本，和画面一起做出来。写了自己的口播稿，它就照着你的稿子排。",
    cornerLogo: "全程在右上角挂上 Logo",
    cornerLogoHint: "用你默认品牌包里的 Logo。文字和线条的 Logo 变成白色，整块颜色的徽章保留原色。透明底的 PNG 效果最好。",
    cornerLogoMissing: "想在右上角挂 Logo，先到「品牌」页给默认品牌包传一张（透明底 PNG 最好）。",
    openBrand: "去品牌页",
    aiLabel: "在画面角上标出「AI 生成」",
    aiLabelHint: "TikTok、Instagram、YouTube 都要求标明 AI 做的视频。打开后，画面左上角会一直有一行小字。要现在定：视频做好之后就加不上、也去不掉了。发布时，平台自己的 AI 标签也要打开。",
    aiLabelDouyin: "发抖音的片子一定要带，已经替你打开。",
    inUse: {
      style: "风格：{name}",
      opening: "开头：{name}",
      ownScript: "用你自己的口播稿",
      on: "已开：{list}",
      captions: "字幕",
      logo: "右上角 Logo",
      aiLabel: "「AI 生成」小字",
      endCard: "片尾落款",
    },
  },
  "en-US": {
    style: "Video style",
    styleAuto: "Let the AI director decide",
    styleAutoHint: "The AI director picks a style that suits your product and description. You can also choose one yourself.",
    opening: "Change the opening",
    openingAuto: "Let the AI director decide",
    openingHint: "Sets the first two seconds, when people decide whether to keep watching.",
    size: "Product size",
    sizePlaceholder: "e.g. 8 cm, fits in one hand",
    sizeHint: "The real size helps your product keep the same size from shot to shot. It is added as a last line to your description.",
    sizeLater: "Write your description above first, then fill this in.",
    voice: "The AI director writes the spoken lines, music and sound into the script, and they are made together with the picture. If you write your own script, it follows yours.",
    cornerLogo: "Keep your logo in the top-right corner",
    cornerLogoHint: "Uses the logo from your default brand kit. Lettering and line logos turn white; coloured badges keep their colours. A PNG with a transparent background works best.",
    cornerLogoMissing: "To show your logo in the top-right corner, first add one to your default brand kit on the Brand page. A PNG with a transparent background works best.",
    openBrand: "Open the Brand page",
    aiLabel: "Show an “AI-generated” label in the video",
    aiLabelHint: "TikTok, Instagram and YouTube want AI videos labelled. This adds small text in the top-left corner. Choose it now: once the video is made, it can't be added or removed. When you post, also turn on the app's own AI setting.",
    aiLabelDouyin: "Douyin requires this label, so it is on for you.",
    inUse: {
      style: "Style: {name}",
      opening: "Opening: {name}",
      ownScript: "Your own script",
      on: "On: {list}",
      captions: "captions",
      logo: "corner logo",
      aiLabel: "AI label",
      endCard: "end card",
    },
  },
  "fr-CA": {
    style: "Style de vidéo",
    styleAuto: "Choix automatique (recommandé)",
    styleAutoHint: "Le réalisateur IA choisit un style qui convient à votre produit et à votre description. Pour une autre ambiance, choisissez-en un ici.",
    opening: "Début de la vidéo",
    openingAuto: "Laisser le réalisateur IA décider",
    openingHint: "On décide en quelques secondes de regarder ou de passer. Choisissez ce que les gens voient en premier.",
    size: "Dimensions du produit",
    sizePlaceholder: "p. ex. 8\u00a0cm, tient dans la main",
    sizeHint: "Ses vraies dimensions aident votre produit à garder la même taille d'un plan à l'autre. Elles s'ajoutent à la fin de votre description.",
    sizeLater: "Écrivez d'abord votre description ci-dessus, puis remplissez ce champ.",
    voice: "Le réalisateur IA prévoit les répliques, la musique et les sons dans le scénario, et tout est créé en même temps que l'image. Si vous écrivez votre propre texte, il le suit.",
    cornerLogo: "Afficher votre logo dans le coin supérieur droit",
    cornerLogoHint: "C'est le logo de votre marque par défaut. Les lettres et les dessins au trait deviennent blancs; un écusson en couleur garde ses couleurs. Un PNG à fond transparent donne le meilleur résultat.",
    cornerLogoMissing: "Pour afficher votre logo dans le coin supérieur droit, ajoutez-le d'abord à votre marque par défaut, dans la page Marque. Un PNG à fond transparent donne le meilleur résultat.",
    openBrand: "Ouvrir la page Marque",
    aiLabel: "Afficher la mention «\u00a0Généré par IA\u00a0» dans la vidéo",
    aiLabelHint: "TikTok, Instagram et YouTube demandent d'identifier les vidéos faites avec l'IA. Cette option ajoute un petit texte dans le coin supérieur gauche; elle se choisit maintenant, pas une fois la vidéo créée. Au moment de publier, activez aussi la mention IA de l'application.",
    aiLabelDouyin: "Douyin exige cette mention; elle est activée pour vous.",
    inUse: {
      style: "Style\u00a0: {name}",
      opening: "Début\u00a0: {name}",
      ownScript: "Votre propre texte",
      on: "Inclus\u00a0: {list}",
      captions: "sous-titres",
      logo: "logo dans le coin",
      aiLabel: "mention IA",
      endCard: "carte de fin",
    },
  },
};

/**
 * 收起来时那一行：商家挑的风格和开头、自己写的口播稿，还有开着的几样。
 * 从欢迎页的风格、「换个开头」点进来的，这里不写就像没选上；自己写的稿子决定每一句台词，藏着不提会带进商家没想到的片里。
 * 脚本写好之后，前三样已经定在脚本里、改不了了，就不再提。
 */
export function optionsInUse(
  options: CreateOptions,
  { hasLogo, scriptWritten }: { hasLogo: boolean; scriptWritten: boolean },
  locale: Locale,
): string {
  const copy = COPY[locale].inUse;
  const style = scriptWritten ? null : directorStyle(options.styleTemplateId);
  const opening = scriptWritten ? null : HOOK_ANGLES.find((angle) => angle.id === options.openingAngle);
  const on = [
    options.captionsEnabled && copy.captions,
    options.cornerLogo && hasLogo && copy.logo,
    postTarget(options).aiLabel && copy.aiLabel,
    options.signoffEnabled && copy.endCard,
  ].filter(Boolean);
  return [
    style && interpolate(copy.style, { name: directorStyleText(style, locale).name }),
    opening && interpolate(copy.opening, { name: opening[locale].label }),
    !scriptWritten && options.voiceoverScript.trim() && copy.ownScript,
    on.length > 0 && interpolate(copy.on, { list: on.join(" · ") }),
  ]
    .filter(Boolean)
    .join(" · ");
}

interface FinishingProps {
  options: CreateOptions;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  /** 提交途中锁住；其余时候一直能改 */
  disabled: boolean;
  /** 自己工作区品牌包里的 Logo；没有就不摆 Logo 开关 */
  logoUrl: string | null;
  /** 按了大按钮，差的正是品牌名 */
  brandNameMissing: boolean;
  onChange: (patch: Partial<CreateOptions>) => void;
}

/**
 * 「更多设置」：默认值都替商家定好，一项不动也能出片。
 * 选定开场画面之前全部能改；脚本写好之后只留不改画面的那几项（`scriptWritten`），提交那一刻才取值。
 */
export function MoreOptions({
  scriptWritten,
  prompt,
  onPromptChange,
  children,
  ...finishing
}: FinishingProps & {
  scriptWritten: boolean;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  /** 品牌尾卡那一行（入口已下线，见 brand-end-card-policy） */
  children?: ReactNode;
}) {
  const { options, spokenLanguage, locale, disabled, onChange } = finishing;
  const copy = COPY[locale];
  return (
    <div className="divide-y divide-border rounded-(--radius-card) border border-border bg-surface">
      {scriptWritten ? (
        options.aspectRatio === "9:16" ? (
          <Row>
            <div className="max-w-xs">
              <PostTargetField options={options} locale={locale} disabled={disabled} onChange={onChange} />
            </div>
          </Row>
        ) : null
      ) : (
        <Row>
          <div className="grid gap-4 md:grid-cols-2">
            <StyleField options={options} locale={locale} disabled={disabled} onChange={onChange} />
            <OpeningField options={options} locale={locale} disabled={disabled} onChange={onChange} />
          </div>
          <TextField
            label={copy.size}
            value={detectProductSize(prompt) ?? ""}
            maxLength={PRODUCT_SIZE_MAX}
            placeholder={copy.sizePlaceholder}
            /// 尺寸是描述最后的一行：描述还空着就没有地方加
            disabled={disabled || stripProductSize(prompt).length < DIRECTOR_DESCRIPTION_MIN}
            hint={stripProductSize(prompt).length < DIRECTOR_DESCRIPTION_MIN ? copy.sizeLater : copy.sizeHint}
            onChange={(size) => onPromptChange(applyProductSize(prompt, size, SIZE_LANGUAGE[spokenLanguage]))}
          />
        </Row>
      )}
      <Row>
        {scriptWritten ? null : <p className="text-pretty text-meta text-tertiary">{copy.voice}</p>}
        <AudioCaptionControls
          value={options}
          spokenLanguage={spokenLanguage}
          locale={locale}
          disabled={disabled}
          scriptWritten={scriptWritten}
          onChange={onChange}
        />
      </Row>
      <Row>
        <CornerLogoField {...finishing} />
        <AiLabelField {...finishing} />
      </Row>
      <Row data-testid="streamlined-signoff">
        <SignoffFields {...finishing} />
      </Row>
      {children}
    </div>
  );
}

function Row({ children, ...props }: { children: ReactNode; "data-testid"?: string }) {
  return <div {...props} className="space-y-4 p-4 md:p-5">{children}</div>;
}

type FieldProps = Pick<FinishingProps, "options" | "locale" | "disabled" | "onChange">;

/** 风格卡：按 带货 / 种草 / 质感 / 剧情 / 场景 分组；选中的拍出来是什么感觉，写在下面一行。 */
function StyleField({ options, locale, disabled, onChange }: FieldProps) {
  const copy = COPY[locale];
  const selected = directorStyle(options.styleTemplateId);
  const styles: FieldOption[] = DIRECTOR_STYLE_GROUPS.flatMap((group) =>
    DIRECTOR_STYLES.filter((style) => style.group === group.id).map((style) => ({
      value: style.id,
      label: directorStyleText(style, locale).name,
      group: group.name[locale],
    })),
  );
  return (
    <SelectField
      label={copy.style}
      value={options.styleTemplateId ?? "auto"}
      disabled={disabled}
      options={[{ value: "auto", label: copy.styleAuto }, ...styles]}
      hint={selected ? directorStyleText(selected, locale).hint : copy.styleAutoHint}
      onChange={(value) => onChange({ styleTemplateId: value === "auto" ? null : value })}
      data-testid="streamlined-generation-mode"
    />
  );
}

/** 换个开头：同一件商品换一种开场再拍一条。只交给 AI 导演照着写第一个镜头，不往描述里塞句子。 */
function OpeningField({ options, locale, disabled, onChange }: FieldProps) {
  const copy = COPY[locale];
  const selected = HOOK_ANGLES.find((angle) => angle.id === options.openingAngle);
  return (
    <SelectField
      label={copy.opening}
      value={options.openingAngle ?? "auto"}
      disabled={disabled}
      options={[
        { value: "auto", label: copy.openingAuto },
        ...HOOK_ANGLES.map((angle) => ({ value: angle.id, label: angle[locale].label })),
      ]}
      hint={selected ? selected[locale].direction : copy.openingHint}
      onChange={(value) => onChange({ openingAngle: value === "auto" ? null : (value as HookAngleId) })}
      data-testid="hook-angles"
    />
  );
}

/** 右上角 Logo：每条单独勾、默认不带。这里只是一个开关，用哪张图由服务端按账号取（自己工作区的默认品牌包）。 */
function CornerLogoField({ options, locale, disabled, logoUrl, onChange }: FinishingProps) {
  const copy = COPY[locale];
  if (!logoUrl) {
    return (
      <div data-testid="streamlined-corner-logo">
        <p className="text-pretty text-meta text-muted-foreground">{copy.cornerLogoMissing}</p>
        <Link href="/app/brands" className="inline-flex min-h-11 items-center text-meta text-accent underline-offset-4 hover:underline md:min-h-9">{copy.openBrand}</Link>
      </div>
    );
  }
  return (
    <ToggleField
      label={copy.cornerLogo}
      hint={copy.cornerLogoHint}
      media={<LogoThumb url={logoUrl} />}
      checked={options.cornerLogo}
      disabled={disabled}
      onChange={(cornerLogo) => onChange({ cornerLogo })}
      data-testid="streamlined-corner-logo"
    />
  );
}

/** 「AI 生成」角标：默认不带，商家自己开；发抖音的恒带，开关亮着但关不掉。 */
function AiLabelField({ options, locale, disabled, onChange }: FieldProps) {
  const copy = COPY[locale];
  const { platform, aiLabel } = postTarget(options);
  const required = platform === "douyin";
  return (
    <ToggleField
      label={copy.aiLabel}
      hint={required ? copy.aiLabelDouyin : copy.aiLabelHint}
      checked={aiLabel}
      disabled={disabled || required}
      onChange={(checked) => onChange({ aiLabel: checked })}
      data-testid="ai-label"
    />
  );
}

/**
 * 片尾落款：最后两秒在画面上压品牌名和一句行动指引，每条单独勾、默认不带。
 * 预填的名字可能比放得下的长：一打开就标出来，不等写完脚本、挑完画面才被拒。
 */
function SignoffFields({ options, locale, disabled, logoUrl, brandNameMissing, onChange }: FinishingProps) {
  const copy = getPlatformCopy(locale).library.signoff;
  const problem = signoffTextProblem(options.signoffBrand, options.signoffCta);
  return (
    <>
      <ToggleField
        label={copy.title}
        hint={copy.hint}
        checked={options.signoffEnabled}
        disabled={disabled}
        onChange={(signoffEnabled) => onChange({ signoffEnabled })}
      />
      {options.signoffEnabled ? (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <TextField
                id={SIGNOFF_BRAND_ID}
                label={copy.brandLabel}
                value={options.signoffBrand}
                placeholder={copy.brandPlaceholder}
                disabled={disabled}
                hint={problem === "brand_missing" ? copy.brandRequired : undefined}
                error={problem === "brand_too_long" ? copy.brandTooLong : brandNameMissing ? copy.brandRequired : null}
                onChange={(signoffBrand) => onChange({ signoffBrand })}
              />
              <UnshownText text={options.signoffBrand} locale={locale} />
            </div>
            <div className="min-w-0">
              <TextField
                id={SIGNOFF_CTA_ID}
                label={copy.ctaLabel}
                value={options.signoffCta}
                placeholder={copy.ctaPlaceholder}
                disabled={disabled}
                error={problem === "cta_too_long" ? copy.ctaTooLong : null}
                onChange={(signoffCta) => onChange({ signoffCta })}
              />
              <UnshownText text={options.signoffCta} locale={locale} />
            </div>
          </div>
          {logoUrl ? (
            <ToggleField
              label={copy.logoToggle}
              hint={copy.logoHint}
              media={<LogoThumb url={logoUrl} />}
              checked={options.signoffLogo}
              disabled={disabled}
              onChange={(signoffLogo) => onChange({ signoffLogo })}
              data-testid="streamlined-signoff-logo"
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
