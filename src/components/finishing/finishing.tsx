"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { LogoThumb } from "@/components/brand/logo-thumb";
import { UnshownText } from "@/components/brand/unshown-text";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SwitchRow } from "@/components/ui/switch-row";
import type { Locale } from "@/i18n/config";
import { formatNumber } from "@/i18n/format";
import { signoffTextLimit, signoffTextProblem } from "@/lib/video-generation/brand-signoff";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { cn } from "@/lib/utils";
import type { CaptionPosition, CaptionStyle } from "@/types/video-generation";
import { FINISHING_COPY } from "./finishing-copy";
import {
  CAPTION_STYLE_OPTIONS,
  brandChange,
  captionStyleSelectValue,
  chosenBrand,
  chosenLogo,
  postTarget,
  type FinishingBrand,
  type FinishingValue,
} from "./finishing-value";

/** 按了按钮、落款还差字时，把焦点带到这两格 */
export const FINISHING_BRAND_NAME_ID = "finishing-brand-name";
export const FINISHING_CTA_ID = "finishing-closing-line";
/** 片尾落款那一块：脚本里最后一句写不下「去哪里买」时，指到这里 */
export const FINISHING_END_CARD_ID = "finishing-end-card";

/**
 * 开关一栏、画面预览一栏（<PicturePreview> 写在前面：手机上它在开关上面）。电脑上预览那一栏一直留着两幅的位置，
 * 打开片尾落款多出一幅时，别的都不动。
 */
export const FINISHING_BESIDE_PICTURE =
  "grid gap-6 lg:grid-cols-[minmax(0,1fr)_12.5rem] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-14";
/** 预览那一块：电脑上在右边，跟着页面停在眼前 */
export const PICTURE_BESIDE_FINISHING = "lg:sticky lg:top-6 lg:order-last";

const POSITIONS: readonly CaptionPosition[] = ["bottom", "center", "top"];

/**
 * 画面上加什么：字幕、右上角 Logo、片尾落款、「AI 生成」小字；中文界面或普通话的片子另有「发到哪里」，
 * 存了不止一个品牌的店在 Logo 上面多一行「品牌」，它管着下面两样：角上和片尾的 Logo、落款的名字和那句话。
 * 受控：值和改动都在外面，这里不发请求、不存东西。每样一个开关，打开了才看得到细项。
 */
export function Finishing({
  value,
  onChange,
  locale,
  spokenLanguage,
  vertical,
  brands,
  shopName,
  scriptId,
  aiLabel = "choose",
  checked = false,
  disabled = false,
}: {
  value: FinishingValue;
  onChange: (patch: Partial<FinishingValue>) => void;
  locale: Locale;
  /** 这条片念的语言：普通话的片子在英语、法语界面里也能选「发到哪里」 */
  spokenLanguage: SpokenLanguage;
  /** 9:16：只有竖屏才分平台 */
  vertical: boolean;
  /** 商家自己存的品牌，新视频用的那个在最前；成片上的 Logo 是选定的那个的（没选过就是它的；可以没有 Logo）。没存过 = 空 */
  brands: readonly FinishingBrand[];
  /** 店名：没存过品牌时，落款的名字先填它 */
  shopName: string;
  /** 开着的那份脚本：去「品牌」页存 Logo 的链接带着它，存好了回得来 */
  scriptId?: string;
  /** 视频还没做：可以选。做好之后改不了，只说这条带没带 */
  aiLabel?: "choose" | "carried" | "absent";
  /** 已经按过按钮：没碰过的格子也把差的写出来 */
  checked?: boolean;
  disabled?: boolean;
}) {
  const copy = FINISHING_COPY[locale];
  const brand = chosenBrand(brands, value);
  const logoUrl = chosenLogo(brands, value)?.url ?? null;
  const target = postTarget(value, vertical);
  const asksTarget = vertical && (locale === "zh-CN" || spokenLanguage === "zh-CN");
  const [noLogoBefore, noLogoAfter] = copy.noLogo.split("{link}");

  return (
    <div role="group" aria-label={copy.title} data-testid="finishing" className="divide-y divide-border">
      {asksTarget ? (
        <Part>
          <Field label={copy.target.name} hint={target.platform === "douyin" ? copy.target.douyinHint : copy.target.anyHint}>
            {(props) => (
              <NativeSelect
                {...props}
                value={target.platform ?? "any"}
                disabled={disabled}
                data-testid="post-target"
                className="max-w-xs"
                onChange={(event) => onChange({ platform: event.target.value === "douyin" ? "douyin" : null })}
              >
                <option value="any">{copy.target.any}</option>
                <option value="douyin">{copy.target.douyin}</option>
              </NativeSelect>
            )}
          </Field>
        </Part>
      ) : null}

      <Part>
        <SwitchRow
          label={copy.captions.name}
          hint={copy.captions.hint}
          checked={value.captionsEnabled}
          disabled={disabled}
          onChange={(captionsEnabled) => onChange({ captionsEnabled })}
          data-testid="finishing-captions"
        />
        {value.captionsEnabled ? (
          <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
            <Field label={copy.captions.style}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={captionStyleSelectValue(value.captionStyle)}
                  disabled={disabled}
                  onChange={(event) => onChange({ captionStyle: event.target.value as CaptionStyle })}
                >
                  {CAPTION_STYLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.name[locale]}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label={copy.captions.position}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={value.captionPosition}
                  disabled={disabled}
                  onChange={(event) => onChange({ captionPosition: event.target.value as CaptionPosition })}
                >
                  {POSITIONS.map((position) => <option key={position} value={position}>{copy.captions.positions[position]}</option>)}
                </NativeSelect>
              )}
            </Field>
          </div>
        ) : null}
      </Part>

      {brands.length > 1 ? (
        <Part>
          <Field label={copy.brand}>
            {(props) => (
              <NativeSelect
                {...props}
                value={brand?.id}
                disabled={disabled}
                data-testid="finishing-brand"
                className="max-w-xs"
                onChange={(event) => {
                  const next = brands.find((entry) => entry.id === event.target.value);
                  if (next) onChange(brandChange(brands, value, next));
                }}
              >
                {brands.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </NativeSelect>
            )}
          </Field>
        </Part>
      ) : null}

      <Part>
        {logoUrl ? (
          <SwitchRow
            label={copy.cornerLogo.name}
            hint={copy.cornerLogo.hint}
            media={<LogoThumb url={logoUrl} />}
            checked={value.cornerLogo}
            disabled={disabled}
            onChange={(cornerLogo) => onChange({ cornerLogo })}
            data-testid="finishing-corner-logo"
          />
        ) : (
          <div data-testid="finishing-no-logo">
            <p className="text-body font-medium text-foreground">{copy.cornerLogo.name}</p>
            <p className="text-pretty text-meta text-muted-foreground">
              {noLogoBefore}
              <Link href={scriptId ? `/app/brands?back=${encodeURIComponent(scriptId)}` : "/app/brands"} className="rounded-(--radius-sm) text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {copy.brandPage}
              </Link>
              {noLogoAfter}
            </p>
          </div>
        )}
      </Part>

      <Part id={FINISHING_END_CARD_ID}>
        <SwitchRow
          label={copy.endCard.name}
          hint={copy.endCard.hint}
          checked={value.signoffEnabled}
          disabled={disabled}
          onChange={(signoffEnabled) =>
            onChange({
              signoffEnabled,
              /// 打开时名字还空着：先填选定的品牌，没存过品牌就填店名
              ...(signoffEnabled && !value.signoffBrand.trim()
                ? { signoffBrand: brand?.brandName ?? shopName, signoffCta: value.signoffCta || (brand?.cta ?? "") }
                : {}),
            })
          }
          data-testid="finishing-end-card"
        />
        {value.signoffEnabled ? (
          <EndCard value={value} onChange={onChange} locale={locale} spokenLanguage={spokenLanguage} logoUrl={logoUrl} checked={checked} disabled={disabled} />
        ) : null}
      </Part>

      <Part>
        {aiLabel === "choose" ? (
          <SwitchRow
            label={copy.aiLabel.name}
            /// 做好之后改不了：这一句用正文的字号，别的说明还是小字
            hint={<span className="text-body">{target.platform === "douyin" ? copy.aiLabel.douyin : copy.aiLabel.hint}</span>}
            checked={target.aiLabel}
            disabled={disabled || target.platform === "douyin"}
            onChange={(checkedNow) => onChange({ aiLabel: checkedNow })}
            data-testid="finishing-ai-label"
          />
        ) : (
          <div data-testid="finishing-ai-label">
            <p className="text-body font-medium text-foreground">{copy.aiLabel.name}</p>
            <p className="text-pretty text-meta text-muted-foreground">{copy.aiLabel[aiLabel]}</p>
          </div>
        )}
      </Part>
    </div>
  );
}

function Part({ id, children }: { id?: string; children: ReactNode }) {
  /// 有 id 的那一块是页内链接的落点：焦点跟过去，下一次 Tab 从这里接着走
  return <div id={id} tabIndex={id ? -1 : undefined} className="py-4 outline-none first:pt-0 last:pb-0">{children}</div>;
}

/** 带标签的一格；说明和报错跟着它一起念。 */
function Field({
  id,
  label,
  hint,
  error,
  aside,
  children,
}: {
  id?: string;
  label: string;
  hint?: string;
  error?: string | null;
  /** 标签右边的小字（字数） */
  aside?: ReactNode;
  children: (props: { id: string; "aria-describedby": string | undefined; "aria-invalid": boolean | undefined }) => ReactNode;
}) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  const noteId = `${fieldId}-note`;
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={fieldId} className="text-meta font-medium text-muted-foreground">{label}</label>
        {aside}
      </div>
      {children({ id: fieldId, "aria-describedby": error || hint ? noteId : undefined, "aria-invalid": error ? true : undefined })}
      {error ? (
        <p id={noteId} role="alert" className="text-pretty text-meta text-danger">{error}</p>
      ) : hint ? (
        <p id={noteId} className="text-pretty text-meta text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** 落款打开之后：名字、结尾那句话和它还剩几个字、带不带 Logo。 */
function EndCard({
  value,
  onChange,
  locale,
  spokenLanguage,
  logoUrl,
  checked,
  disabled,
}: {
  value: FinishingValue;
  onChange: (patch: Partial<FinishingValue>) => void;
  locale: Locale;
  spokenLanguage: SpokenLanguage;
  logoUrl: string | null;
  checked: boolean;
  disabled: boolean;
}) {
  const copy = FINISHING_COPY[locale].endCard;
  /// 名字那一格空着离开过，才说它空着：刚打开就报错，人还没来得及写
  const [left, setLeft] = useState(false);
  const problem = signoffTextProblem(value.signoffBrand, value.signoffCta);
  const brandError =
    problem === "brand_too_long" ? copy.brandTooLong : problem === "brand_missing" && (left || checked) ? copy.brandMissing : null;
  const ctaLength = value.signoffCta.trim().length;
  const ctaLimit = signoffTextLimit("cta", value.signoffCta);
  return (
    <div className="mt-3 space-y-3">
        <Field id={FINISHING_BRAND_NAME_ID} label={copy.brandName} error={brandError}>
          {(props) => (
            <Input
              {...props}
              type="text"
              value={value.signoffBrand}
              placeholder={copy.brandPlaceholder}
              disabled={disabled}
              onBlur={() => setLeft(true)}
              onChange={(event) => onChange({ signoffBrand: event.target.value })}
            />
          )}
        </Field>
        <UnshownText text={value.signoffBrand} locale={locale} />
        <Field
          id={FINISHING_CTA_ID}
          label={copy.cta}
          hint={copy.ctaIn[spokenLanguage]}
          error={problem === "cta_too_long" ? copy.ctaTooLong : null}
          aside={
            ctaLength > 0 ? (
              <span className={cn("text-meta tabular-nums", ctaLength > ctaLimit ? "text-danger" : "text-tertiary")} data-testid="finishing-cta-count">
                {formatNumber(locale, ctaLength)} / {formatNumber(locale, ctaLimit)}
              </span>
            ) : null
          }
        >
          {(props) => (
            <Input
              {...props}
              type="text"
              value={value.signoffCta}
              placeholder={copy.ctaPlaceholder}
              disabled={disabled}
              onChange={(event) => onChange({ signoffCta: event.target.value })}
            />
          )}
        </Field>
        <UnshownText text={value.signoffCta} locale={locale} />
        {logoUrl ? (
          <SwitchRow
            label={copy.logo}
            media={<LogoThumb url={logoUrl} />}
            checked={value.signoffLogo}
            disabled={disabled}
            onChange={(signoffLogo) => onChange({ signoffLogo })}
            data-testid="finishing-end-card-logo"
          />
        ) : null}
    </div>
  );
}
