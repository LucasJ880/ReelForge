"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useLogoPlate } from "@/components/brand/use-logo-plate";
import type { Locale } from "@/i18n/config";
import { aiBadgeText, renderAiBadgeAss } from "@/lib/compliance/ai-generated-badge";
import { planCaptionCues, renderAssCaptions } from "@/lib/video-generation/audio-post-production";
import { signoffGeometry, signoffLogoGeometry, type SignoffLine } from "@/lib/video-generation/brand-signoff";
import { FONT_LINE_HEIGHT_EM } from "@/lib/video-generation/burned-text";
import { cornerLogoGeometry, cornerLogoMask, topCornersBottom } from "@/lib/video-generation/corner-logo";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import { cn } from "@/lib/utils";
import { FINISHING_COPY } from "./finishing-copy";
import { finishingSummary, postTarget, type FinishingValue } from "./finishing-value";

export type PictureShape = "9:16" | "16:9" | "1:1";

/** 烧进画面的一行字，单位是成片的像素。 */
export interface BurnedLine {
  lines: string[];
  /** 整行高（ASS 的 Fontsize） */
  fontSize: number;
  bold: boolean;
  /** 描边多粗；plate 为真时是底板比字多出来的一圈 */
  outline: number;
  plate: boolean;
  /** 描边（连同垫在它底下的阴影）或底板有多黑，0–1 */
  ink: number;
  /** ASS 的对齐：7 左上、8 上中、5 正中、2 下中 */
  align: number;
  /** 写死的落点（\pos）；没有就按边距摆 */
  at: { x: number; y: number } | null;
  marginL: number;
  marginR: number;
  marginV: number;
}

/**
 * 读合成器写出来的那份 ASS：画面多大，那一条字怎么摆。预览不另算一套数字，文件里写什么这里就画什么。
 * 样式里的颜色只取透明度：字是白的、边和底板是黑的（有测试盯着，文件里换了颜色测试会红）。
 */
export function readBurnedAss(ass: string): { width: number; height: number; line: BurnedLine | null } {
  const header = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, "mu").exec(ass)?.[1]);
  const row = (kind: "Style" | "Dialogue") => {
    const found = new RegExp(`^Format: (.*)\\n${kind}: (.*)$`, "mu").exec(ass);
    if (!found) return null;
    const names = found[1].split(", ");
    const values = found[2].split(",");
    /// 最后一格是字，里面可以有逗号
    return Object.fromEntries(names.map((name, at) => [name, at < names.length - 1 ? values[at] : values.slice(at).join(",")]));
  };
  const style = row("Style");
  const event = row("Dialogue");
  const frame = { width: header("PlayResX"), height: header("PlayResY") };
  if (!style || !event) return { ...frame, line: null };
  const [tags = "", text] = /^(?:\{(\\[^}]*)\})?(.*)$/u.exec(event.Text)!.slice(1);
  const tag = (pattern: RegExp) => pattern.exec(tags)?.slice(1).map(Number);
  /// &HAABBGGRR：AA 是透掉多少
  const clear = (colour: string) => Number.parseInt(colour.slice(2, 4), 16) / 255;
  const at = tag(/\\pos\((\d+),(\d+)\)/u);
  return {
    ...frame,
    line: {
      lines: text.split("\\N").map((line) => line.replace(/\\([\\{}])/gu, "$1")),
      fontSize: tag(/\\fs(\d+)/u)?.[0] ?? Number(style.Fontsize),
      bold: style.Bold !== "0",
      outline: Number(style.Outline),
      plate: style.BorderStyle === "3",
      /// 阴影就是描边那一圈往右下错 Shadow 像素，几乎整个垫在描边底下：两层透出来的光相乘
      ink: 1 - clear(style.OutlineColour) * (Number(style.Shadow) > 0 ? clear(style.BackColour) : 1),
      align: tag(/\\an(\d)/u)?.[0] ?? Number(style.Alignment),
      at: at ? { x: at[0], y: at[1] } : null,
      marginL: Number(style.MarginL),
      marginR: Number(style.MarginR),
      marginV: Number(style.MarginV),
    },
  };
}

/** 这条片的画面上会压什么、压在哪：两幅预览画的就是它。 */
export function pictureMarks(args: {
  aspectRatio: PictureShape;
  line: string | null;
  spokenLanguage: SpokenLanguage;
  value: FinishingValue;
  /** 右上角那个 Logo 的宽 ÷ 高；没有 Logo、没开、还没量出来都是 null */
  cornerLogoAspect: number | null;
}) {
  const { value, spokenLanguage, cornerLogoAspect } = args;
  const target = postTarget(value, args.aspectRatio === "9:16");
  const sheet = { aspectRatio: args.aspectRatio, position: value.captionPosition, style: value.captionStyle, platform: target.platform };
  const { width, height } = readBurnedAss(renderAssCaptions([], sheet));
  const badge = target.aiLabel
    ? { width, height, platform: target.platform, text: aiBadgeText({ platform: target.platform, language: spokenLanguage }) }
    : null;
  const cue = value.captionsEnabled
    ? /// 和成片同一条路切句：一句台词太长会切成几条字幕，画第一条
      planCaptionCues({ script: args.line ?? "", language: spokenLanguage, segments: [], captionSpanSec: 60 }).cues[0]
    : undefined;
  const endCard = value.signoffEnabled
    ? signoffGeometry({ width, height, platform: target.platform, brandName: value.signoffBrand, cta: value.signoffCta })
    : null;
  return {
    width,
    height,
    caption: cue
      ? readBurnedAss(renderAssCaptions([cue], { ...sheet, topInset: topCornersBottom({ badge, cornerLogoAspect, width, height }) })).line
      : null,
    badge: badge ? readBurnedAss(renderAiBadgeAss(badge)).line : null,
    cornerLogo: cornerLogoAspect ? cornerLogoGeometry(width, height, "top-right", cornerLogoAspect) : null,
    /// 品牌名里没有画得出来的字，成片就没有落款
    endCard: endCard && endCard.brand.lines.length > 0 ? { text: endCard, logo: signoffLogoGeometry({ width, height, text: endCard }) } : null,
  };
}

type Marks = ReturnType<typeof pictureMarks>;

const BURNED_FONT = 'var(--font-noto-sans-sc), "Noto Sans SC", sans-serif';
const black = (opacity: number) => `color-mix(in srgb, black ${Math.round(opacity * 100)}%, transparent)`;
const APPEAR = "animate-in fade-in-0 duration-200 motion-reduce:animate-none";

/** 成片的像素 → 预览里的长度：一律按框的宽度等比缩。 */
const scaleOf = (width: number) => (px: number) => `${((px / width) * 100).toFixed(3)}cqw`;

/// 合成时的字号是整行高，CSS 的是字身高
const typeOf = (fontSize: number, cq: (px: number) => string): CSSProperties => ({
  fontSize: cq(fontSize / FONT_LINE_HEIGHT_EM),
  lineHeight: FONT_LINE_HEIGHT_EM,
});

function Burned({ line, frame }: { line: BurnedLine; frame: { width: number; height: number } }) {
  const cq = scaleOf(frame.width);
  const edge = line.plate
    ? { padding: cq(line.outline), background: black(line.ink) }
    : /// 浏览器的描边骑在字的轮廓上，一半在里面被字盖住：写两倍才是外面那一圈
      { WebkitTextStroke: `${cq(line.outline * 2)} ${black(line.ink)}`, paintOrder: "stroke fill" };
  const place: CSSProperties = line.at
    ? { left: cq(line.at.x - line.outline), top: cq(line.at.y - line.outline) }
    : {
        left: cq((line.marginL + frame.width - line.marginR) / 2),
        ...(line.align === 8 ? { top: cq(line.marginV) } : line.align === 5 ? { top: "50%" } : { bottom: cq(line.marginV) }),
        translate: line.align === 5 ? "-50% -50%" : "-50% 0",
      };
  return (
    <span
      className={cn("absolute block w-max whitespace-pre text-center", APPEAR)}
      style={{ ...place, ...edge, ...typeOf(line.fontSize, cq), color: "white", fontWeight: line.bold ? 700 : 400 }}
    >
      {line.lines.join("\n")}
    </span>
  );
}

function EndCard({ card, logoUrl, frame }: { card: NonNullable<Marks["endCard"]>; logoUrl: string | null; frame: { width: number; height: number } }) {
  const cq = scaleOf(frame.width);
  const plate = useLogoPlate(logoUrl ?? "");
  const { text, logo } = card;
  const fromBottom = (y: number) => cq(frame.height - y);
  const row = ({ lines, fontSize }: SignoffLine) => (
    <span className="block whitespace-pre" style={typeOf(fontSize, cq)}>
      {lines.join("\n")}
    </span>
  );
  return (
    <>
      {logoUrl ? (
        <span
          /// 成片里 Logo 底下垫的就是这块：多半是白的，白色的透明底 Logo 垫深色
          className={cn("absolute block -translate-x-1/2", plate === "dark" ? "bg-(--overlay)" : "bg-surface", APPEAR)}
          style={{ left: cq(logo.centreX), bottom: fromBottom(logo.bottomY), padding: cq(logo.pad) }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoUrl} alt="" className="block object-contain" style={{ maxWidth: cq(logo.maxWidth), maxHeight: cq(logo.maxHeight) }} />
        </span>
      ) : null}
      <span
        className="absolute block w-max -translate-x-1/2 bg-(--overlay) text-center text-primary-foreground"
        style={{ left: cq(text.x), bottom: fromBottom(text.y + text.padding), padding: cq(text.padding) }}
      >
        <span className="block font-bold">{row(text.brand)}</span>
        {text.cta ? row(text.cta) : null}
      </span>
    </>
  );
}

/**
 * 角标怎么染，cornerLogoFilter 里的那几个数（有测试逐个对着滤镜串查）：白底线稿越深越不透明、再放大 lumaGain 倍；
 * 染白之后整体 opacity；底下一圈模糊（edgeBlur）的黑边，浓 edgeOpacity，往下错 edgeDrop 像素。
 */
export const CORNER_MARK = { lumaGain: 2.2, opacity: 0.92, edgeBlur: 4, edgeOpacity: 0.9, edgeDrop: 2 } as const;
const LOOK_AT_PX = 128;
const MARK_PX = 512;

/** 右上角那个 Logo 在成片里的样子：和合成器同一条规则看像素，该染白的染白。浏览器读不了这张图就什么都不画。 */
function useCornerMark(url: string | null): { src: string; aspect: number } | null {
  const [seen, setSeen] = useState<{ url: string; src: string; aspect: number } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (!current) return;
      const aspect = image.naturalWidth / image.naturalHeight;
      const pixels = (width: number, height: number) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(image, 0, 0, width, height);
        return { canvas, context, data: context.getImageData(0, 0, width, height) };
      };
      const mask = cornerLogoMask(pixels(LOOK_AT_PX, LOOK_AT_PX).data.data, LOOK_AT_PX);
      if (mask === "original") return setSeen({ url, src: url, aspect });
      const scale = Math.min(1, MARK_PX / Math.max(image.naturalWidth, image.naturalHeight));
      const { canvas, context, data } = pixels(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
      const rgba = data.data;
      for (let at = 0; at < rgba.length; at += 4) {
        const shape =
          mask === "alpha" ? rgba[at + 3] : Math.min(255, (255 - (0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2])) * CORNER_MARK.lumaGain);
        rgba.set([255, 255, 255, shape * CORNER_MARK.opacity], at);
      }
      context.putImageData(data, 0, 0);
      setSeen({ url, src: canvas.toDataURL(), aspect });
    };
    image.src = url;
    return () => {
      current = false;
    };
  }, [url]);
  return seen?.url === url ? seen : null;
}

/// 竖的和方的两幅并排（窄的手机上各占一半，中间留 1rem）；横的一幅一行
const FRAME_SHAPE: Record<PictureShape, { width: string; ratio: string }> = {
  "9:16": { width: "w-38 max-w-[calc(50%-0.5rem)] sm:w-50 sm:max-w-full", ratio: "aspect-[9/16]" },
  "1:1": { width: "w-38 max-w-[calc(50%-0.5rem)] sm:w-50 sm:max-w-full", ratio: "aspect-square" },
  "16:9": { width: "w-78 max-w-full", ratio: "aspect-video" },
};

function Frame({
  shape,
  picture,
  caption,
  width = FRAME_SHAPE[shape].width,
  children,
}: {
  shape: PictureShape;
  picture: string | null;
  caption: string;
  width?: string;
  children: ReactNode;
}) {
  return (
    <figure className={cn("flex flex-col gap-2", width, APPEAR)}>
      <div
        className={cn("relative overflow-hidden rounded-(--radius-lg) ring-1 ring-border", picture ? "bg-active" : "bg-stage", FRAME_SHAPE[shape].ratio)}
        style={{ containerType: "inline-size", fontFamily: BURNED_FONT }}
      >
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />
        ) : null}
        {children}
      </div>
      <figcaption className="text-meta text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

/**
 * 开拍前先看一眼：商家自己的那张画面上，开着的几样压在成片里真正的位置。左边一幅是播放的时候，
 * 开了片尾落款再多一幅最后两秒（字幕那时已经收掉，「AI 生成」小字和右上角的 Logo 还在）。
 * 位置、字号、断行都读自合成器写的那几份 ASS 和同一套版式函数；没有画面时是一块空的深色底。
 * 读屏只听一句话（开着哪几样），画面本身不念。
 */
export function PicturePreview({
  picture,
  aspectRatio,
  line,
  spokenLanguage,
  value,
  logoUrl,
  locale,
  className,
  endingOnly,
}: {
  /** 干净的画面（选中的开场画面、成片不带字的一帧）；还没有就是 null */
  picture: string | null;
  aspectRatio: PictureShape;
  /** 脚本的第一句台词 */
  line: string | null;
  spokenLanguage: SpokenLanguage;
  value: FinishingValue;
  /** 商家默认品牌的 Logo；没存过就是 null */
  logoUrl: string | null;
  locale: Locale;
  className?: string;
  /** 只画「最后两秒」那一幅，宽度由这里给（品牌页：一幅大的，落款有没有字都留着这一幅） */
  endingOnly?: { width: string };
}) {
  const copy = FINISHING_COPY[locale].picture;
  const cornerMark = useCornerMark(value.cornerLogo ? logoUrl : null);
  const marks = pictureMarks({ aspectRatio, line, spokenLanguage, value, cornerLogoAspect: cornerMark?.aspect ?? null });
  const frame = { shape: aspectRatio, picture };
  const cq = scaleOf(marks.width);
  /// 这两样从头挂到尾，两幅里都有
  const corners = (
    <>
      {marks.badge ? <Burned line={marks.badge} frame={marks} /> : null}
      {marks.cornerLogo && cornerMark ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cornerMark.src}
          alt=""
          className={cn("absolute", APPEAR)}
          style={{
            left: cq(marks.cornerLogo.x),
            top: cq(marks.cornerLogo.y),
            width: cq(marks.cornerLogo.logoWidth),
            height: cq(marks.cornerLogo.logoHeight),
            filter: `drop-shadow(0 ${cq(CORNER_MARK.edgeDrop)} ${cq(CORNER_MARK.edgeBlur * 2)} ${black(CORNER_MARK.edgeOpacity)})`,
          }}
        />
      ) : null}
    </>
  );
  return (
    <div className={className} data-testid="picture-preview">
      <p className="sr-only">{finishingSummary(value, { hasLogo: logoUrl !== null, vertical: aspectRatio === "9:16" }, locale)}</p>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-5" aria-hidden="true">
        {endingOnly ? null : (
          <Frame {...frame} caption={copy.playing}>
            {marks.caption ? <Burned line={marks.caption} frame={marks} /> : null}
            {corners}
          </Frame>
        )}
        {marks.endCard || endingOnly ? (
          <Frame {...frame} caption={copy.ending} width={endingOnly?.width}>
            {corners}
            {marks.endCard ? <EndCard card={marks.endCard} logoUrl={value.signoffLogo ? logoUrl : null} frame={marks} /> : null}
          </Frame>
        ) : null}
      </div>
    </div>
  );
}
