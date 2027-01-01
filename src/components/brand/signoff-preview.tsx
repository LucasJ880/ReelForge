import { useLogoPlate } from "@/components/brand/use-logo-plate";
import { interpolate } from "@/i18n/translate";
import { FONT_LINE_HEIGHT_EM } from "@/lib/video-generation/burned-text";
import {
  signoffGeometry,
  signoffLogoGeometry,
  signoffTextLimit,
  type SignoffLine,
} from "@/lib/video-generation/brand-signoff";
import { cn } from "@/lib/utils";

const FRAME = { width: 1080, height: 1920 } as const;

export type SignoffPreviewCopy = {
  title: string;
  hint: string;
  scene: string;
  empty: string;
  /** 哪一行太长就说哪一行，{n} 是它的字数上限 */
  tooLong: { brand: string; cta: string };
};

/**
 * 片尾落款预览（2026-11-10）：品牌页原来只有两列输入框，填完不知道成片上长什么样。
 * 这里按合成器同一套版式（signoffGeometry / signoffLogoGeometry：位置、字号、断行、Logo 底板的比例与深浅）
 * 画一个 9:16 的示意帧——品牌名、行动指引、Logo 一改，预览跟着变。
 *
 * 是示意不是成片：底下是占位的「最后一个镜头」，字体与真实合成同一套（Noto Sans SC）。
 * 超出落款字数上限的部分不画，并写明最多几个字（创作页收不下超长的字，要在那里改短才能做）。
 * 纯展示：不发请求，不引服务端模块。
 */
export function SignoffPreview({
  brandName,
  cta,
  logoUrl,
  copy,
}: {
  brandName: string;
  cta: string;
  logoUrl: string;
  copy: SignoffPreviewCopy;
}) {
  const clip = (field: "brand" | "cta", value: string) => {
    const limit = signoffTextLimit(field, value);
    const characters = Array.from(value.trim());
    return {
      text: characters.slice(0, limit).join(""),
      tooLong: characters.length > limit ? interpolate(copy.tooLong[field], { n: limit }) : null,
    };
  };
  const { text: brand, tooLong: brandTooLong } = clip("brand", brandName);
  const { text: action, tooLong: actionTooLong } = clip("cta", cta);
  const text = signoffGeometry({ ...FRAME, brandName: brand, cta: action });
  /// 品牌名里没有画得出来的字（空着，或者只写了韩文、表情）就没有落款
  const drawn = text.brand.lines.length > 0;
  const logo = signoffLogoGeometry({ ...FRAME, text });
  const logoPlate = useLogoPlate(logoUrl);
  /// 画面尺寸 → 预览里的比例：位置用百分比，字号 / 内边距用容器宽度单位（预览多宽都按 1080 等比缩）
  const fromBottom = (y: number) => `${((1 - y / FRAME.height) * 100).toFixed(2)}%`;
  const cqw = (px: number) => `${((px / FRAME.width) * 100).toFixed(2)}cqw`;
  const centre = `${((text.x / FRAME.width) * 100).toFixed(2)}%`;
  const line = ({ lines, fontSize }: SignoffLine) => (
    /// 合成时的字号是整行高，CSS 的是字身高
    <span className="block whitespace-pre" style={{ fontSize: cqw(fontSize / FONT_LINE_HEIGHT_EM), lineHeight: FONT_LINE_HEIGHT_EM }}>
      {lines.join("\n")}
    </span>
  );

  return (
    <figure className="flex w-56 max-w-full shrink-0 flex-col gap-2" data-testid="signoff-preview">
      <figcaption className="text-meta font-medium text-muted-foreground">{copy.title}</figcaption>
      <div
        className="relative aspect-[9/16] w-full overflow-hidden rounded-(--radius-lg) border border-border bg-sunken"
        style={{ containerType: "inline-size" }}
        aria-hidden="true"
      >
        <p className="absolute inset-x-3 top-[38%] text-center text-data text-tertiary">{copy.scene}</p>
        {drawn ? (
          <>
            {logoUrl ? (
              <div
                /// 成片里 Logo 底下垫的就是这块：多半是白的，白色的透明底 Logo 垫深色
                className={cn("absolute -translate-x-1/2", logoPlate === "dark" ? "bg-(--overlay)" : "bg-foreground")}
                style={{ left: centre, bottom: fromBottom(logo.bottomY), padding: cqw(logo.pad) }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logoUrl}
                  alt=""
                  className="block object-contain"
                  style={{ maxWidth: cqw(logo.maxWidth), maxHeight: cqw(logo.maxHeight) }}
                />
              </div>
            ) : null}
            <div
              className="absolute w-max -translate-x-1/2 bg-(--overlay) text-center text-foreground"
              style={{
                left: centre,
                bottom: fromBottom(text.y + text.padding),
                padding: cqw(text.padding),
                fontFamily: '"Noto Sans SC", sans-serif',
              }}
            >
              <div className="font-bold">{line(text.brand)}</div>
              {text.cta ? line(text.cta) : null}
            </div>
          </>
        ) : null}
      </div>
      <p className="text-pretty text-data text-tertiary">{drawn ? (brandTooLong ?? actionTooLong ?? copy.hint) : copy.empty}</p>
    </figure>
  );
}
