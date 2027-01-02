import { z } from "zod";
import { burnedText, FONT_LINE_HEIGHT_EM, isMostlyCjk, layoutBurnedText } from "@/lib/video-generation/burned-text";
import { captionMarginsFor } from "@/lib/video-generation/platform-safe-zone";

/**
 * 片尾落款（2026-11-10）：成片最后约两秒，在真实画面上压一行品牌名 + 一行行动指引。
 *
 * 为什么是落款而不是尾卡：10-28 撤掉片尾品牌卡，是因为它硬切到一张跟片子无关的卡（CEO 拍保温杯，
 * 片尾冒出窗帘厂的 logo）。落款压在片子自己最后一个镜头上，没有切换；文字由合成时直接烧上去，
 * 不经过视频模型，不会走样。每条片子单独勾选、默认不带，品牌名与行动指引由商家在这条片子上确认。
 *
 * 纯函数 + zod：客户端表单、接口、合成器与测试共用，不引服务端模块。
 */
/** 最多写多少个字符；中文一个字顶两个字母宽，上限小一些（signoffTextLimit） */
export const SIGNOFF_BRAND_MAX = 40;
export const SIGNOFF_CTA_MAX = 48;
const SIGNOFF_BRAND_MAX_CJK = 24;
const SIGNOFF_CTA_MAX_CJK = 28;
/** 落款出现的时长（秒）：平时这么久；最后一句台词说到片尾时让它先说完，但至少留 1.2 秒，不然没看清就结束了 */
export const SIGNOFF_DURATION_SEC = 2.2;
export const SIGNOFF_MIN_DURATION_SEC = 1.2;
/** 淡入（毫秒） */
export const SIGNOFF_FADE_IN_MS = 250;
/** 成片短于这个就不落款（两秒多的落款压在三四秒的片子上喧宾夺主） */
export const SIGNOFF_MIN_VIDEO_SEC = 6;
/** 必须等于 media-fonts 的 CJK_FONT_FAMILY（与字幕、AI 角标同一套字） */
export const SIGNOFF_FONT_FAMILY = "Noto Sans SC";

/** 这一行最多写几个字符，看写的是什么字。 */
export function signoffTextLimit(field: "brand" | "cta", text: string): number {
  if (isMostlyCjk(text.trim())) return field === "brand" ? SIGNOFF_BRAND_MAX_CJK : SIGNOFF_CTA_MAX_CJK;
  return field === "brand" ? SIGNOFF_BRAND_MAX : SIGNOFF_CTA_MAX;
}

const fitsSignoff = (field: "brand" | "cta", text: string) => text.trim().length <= signoffTextLimit(field, text);

export const signoffSettingsSchema = z
  .object({
    enabled: z.boolean(),
    brandName: z
      .string()
      .trim()
      .refine((text) => fitsSignoff("brand", text), { message: "片尾落款的品牌名太长，请改短一些。", params: { problem: "brand_too_long" } }),
    cta: z
      .string()
      .trim()
      .refine((text) => fitsSignoff("cta", text), { message: "片尾落款的行动指引太长，请改短一些。", params: { problem: "cta_too_long" } })
      .nullable()
      .optional(),
    /// 落款上方带不带品牌 Logo 图。只是一个开关：用哪张图由服务端在合成时取成片主人自己工作区的默认品牌包，
    /// 客户端传不了图片地址（不给别人的品牌、也不给任意外链留口子）。
    logo: z.boolean().optional(),
  })
  .strict()
  .refine((value) => !value.enabled || value.brandName.length > 0, {
    message: "开启片尾落款要填品牌名。",
    path: ["brandName"],
    params: { problem: "brand_missing" },
  });

export type SignoffSettings = z.infer<typeof signoffSettingsSchema>;

/** 商家写的字原样上屏，只去掉会被 ASS 当成指令的字符、换行，和字体画不出来的字；一个都不剩就是空的。 */
function signoffText(text: string | null | undefined): string {
  return burnedText((text ?? "").replace(/[{}\\\r\n]/gu, "")).trim();
}

export const SIGNOFF_PROBLEMS = ["brand_missing", "brand_too_long", "cta_too_long"] as const;
export type SignoffProblem = (typeof SIGNOFF_PROBLEMS)[number];

/** 这个问题出在表单的哪一格（创作页 next-step 里的叫法，页面拿到就能把那一格标出来）。 */
export const signoffProblemField = (problem: SignoffProblem) => (problem === "cta_too_long" ? "signoff_cta" : "signoff_brand");

/** 这两行字能不能落款：创作页边填边提示，提交时用同一条规则。null = 可以。 */
export function signoffTextProblem(brandName: string, cta?: string | null): SignoffProblem | null {
  if (!signoffText(brandName)) return "brand_missing";
  if (!fitsSignoff("brand", brandName)) return "brand_too_long";
  return fitsSignoff("cta", cta ?? "") ? null : "cta_too_long";
}

/**
 * 请求里的落款被上面那份规则拒了：是哪一种、接口回给调用方的那句话（就是规则上写的那句，只此一份）。
 * 落款没问题、或者形状根本不对 → null。
 */
export function signoffRefusal(signoff: unknown): { problem: SignoffProblem; message: string } | null {
  const parsed = signoffSettingsSchema.safeParse(signoff);
  if (parsed.success) return null;
  for (const problem of SIGNOFF_PROBLEMS) {
    const issue = parsed.error.issues.find((entry) => entry.code === "custom" && entry.params?.problem === problem);
    if (issue) return { problem, message: issue.message };
  }
  return null;
}

/** 要不要烧：开着，而且写了画得出来的字。 */
export function signoffActive(signoff: SignoffSettings | null | undefined): signoff is SignoffSettings {
  return Boolean(signoff?.enabled && (signoffText(signoff.brandName) || signoffText(signoff.cta)));
}

/**
 * 落款的时间窗：口播主片段的最后两秒多（有尾卡类片段时不压到尾卡上）。
 * 成片太短 → null（不落款）。
 */
export function signoffWindow(
  totalSec: number,
  captionWindowSec?: number | null,
): { startSec: number; endSec: number } | null {
  const endSec = captionWindowSec && captionWindowSec > 0 ? Math.min(totalSec, captionWindowSec) : totalSec;
  if (!(endSec >= SIGNOFF_MIN_VIDEO_SEC)) return null;
  return { startSec: Math.max(0, endSec - SIGNOFF_DURATION_SEC), endSec };
}

/** 最后一句台词还没说完：落款等它说完再出来，字幕先把话放完。等得再久也要留出 SIGNOFF_MIN_DURATION_SEC。 */
export function signoffAfterSpeech(
  window: { startSec: number; endSec: number },
  speechEndSec: number,
): { startSec: number; endSec: number } {
  const latest = window.endSec - SIGNOFF_MIN_DURATION_SEC;
  return { ...window, startSec: Math.min(latest, Math.max(window.startSec, speechEndSec)) };
}

/** 看完一行字大约要多久：外文一个字符 60 毫秒，中文一个字 150 毫秒，最少 1.2 秒 */
const readingMs = (text: string) => Math.max(1_200, Array.from(text).length * (isMostlyCjk(text) ? 150 : 60));

/**
 * 商家没写行动指引时，落款的第二行放什么：最后一句台词（多半正是「现在就下单」）的字幕让落款挤得来不及看，
 * 就放在这一行接着给人看。来得及看的、落款放不下的，第二行照旧空着。
 */
export function spokenCtaForSignoff(
  lastCaption: { text: string; startMs: number; endMs: number } | undefined,
  signoffStartMs: number,
): string | null {
  if (!lastCaption || lastCaption.endMs <= signoffStartMs) return null;
  const text = lastCaption.text.replace(/\n/gu, isMostlyCjk(lastCaption.text) ? "" : " ");
  return signoffStartMs - lastCaption.startMs < readingMs(text) && fitsSignoff("cta", text) ? text : null;
}

export interface SignoffLine {
  /** 已经断好行、换掉画不好的字符 */
  lines: string[];
  /** ASS 的字号（整行高） */
  fontSize: number;
}

export interface SignoffGeometry {
  brand: SignoffLine;
  cta: SignoffLine | null;
  /** 底板比文字块每边多出这么多 */
  padding: number;
  /** 文字块底边中点（\an2） */
  x: number;
  y: number;
  /** 底板的上沿（Logo 坐在它上面） */
  plateTop: number;
}

/** 字可以缩到这个比例，好让一行字还是一行；再长就折成两行 */
const SIGNOFF_MIN_SCALE = 0.72;

/**
 * 落款的版式：坐在底部字幕的位置上（落款出来时字幕已经收掉），和字幕同一条中线、同一条底线，
 * 不往上压到画面中间的商品，也不落进平台的按钮和文案区。太长的字先缩一点、再折成两行，不出安全区。
 * 合成器与品牌页预览共用。
 */
export function signoffGeometry(args: {
  width: number;
  height: number;
  platform?: string | null;
  brandName: string;
  cta?: string | null;
}): SignoffGeometry {
  const shortSide = Math.min(args.width, args.height);
  const margins = captionMarginsFor({ ...args, position: "bottom" });
  const padding = Math.round(shortSide * 0.024);
  const roomPx = args.width - margins.marginL - margins.marginR - padding * 2;
  const line = (text: string | null | undefined, size: number): SignoffLine => {
    const fontSize = Math.round(shortSide * size);
    const { lines, scale } = layoutBurnedText(signoffText(text), (roomPx * FONT_LINE_HEIGHT_EM) / fontSize, SIGNOFF_MIN_SCALE);
    return { lines, fontSize: Math.floor(fontSize * scale) };
  };
  const brand = line(args.brandName, 0.085);
  const cta = signoffText(args.cta) ? line(args.cta, 0.058) : null;
  const y = args.height - margins.marginV - padding;
  const textHeight = brand.lines.length * brand.fontSize + (cta ? cta.lines.length * cta.fontSize : 0);
  return {
    brand,
    cta,
    padding,
    x: Math.round((margins.marginL + args.width - margins.marginR) / 2),
    y,
    plateTop: y - textHeight - padding,
  };
}

export interface SignoffLogoGeometry {
  /// Logo 缩进这个框里（保持比例）
  maxWidth: number;
  maxHeight: number;
  /// 底板的内边距（Logo 直接压在画面上常常看不清，底下垫一块）
  pad: number;
  /// 底板的中线与底边（在落款文字块上方留一条缝）
  centreX: number;
  bottomY: number;
}

/** Logo 的落点：和落款文字同一条中线，坐在文字底板的正上方。 */
export function signoffLogoGeometry(args: { width: number; height: number; text: SignoffGeometry }): SignoffLogoGeometry {
  const shortSide = Math.min(args.width, args.height);
  const maxHeight = Math.round(shortSide * 0.085);
  return {
    maxWidth: Math.round(args.width * 0.42),
    maxHeight,
    pad: Math.max(4, Math.round(maxHeight * 0.14)),
    centreX: args.text.x,
    bottomY: args.text.plateTop - Math.round(shortSide * 0.012),
  };
}

export type SignoffLogoPlate = "light" | "dark";

/**
 * Logo 底下垫哪种底板，看它自己的像素定（RGBA，一格四个数）。多半的 Logo 是给浅色背景设计的，垫白色；
 * 透明底、看得见的部分以白色和很浅的颜色为主的，垫白色就成了一块空白方块，改垫和落款文字一样的深色。
 * 自己带着不透明底的图（JPEG）不分深浅，照旧白色。合成器和品牌页预览共用。
 */
export function signoffLogoPlate(rgba: ArrayLike<number>): SignoffLogoPlate {
  let visible = 0;
  let pale = 0;
  let dark = 0;
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    if (rgba[at + 3]! < 128) continue;
    visible += 1;
    const luma = 0.2126 * rgba[at]! + 0.7152 * rgba[at + 1]! + 0.0722 * rgba[at + 2]!;
    if (luma > 200) pale += 1;
    else if (luma < 90) dark += 1;
  }
  const transparentGround = visible < (rgba.length / 4) * 0.95;
  return transparentGround && pale > visible * 0.3 && pale > dark ? "dark" : "light";
}

/// 深色和落款文字的底板同一种黑（见 renderSignoffAss 的 BackColour）
const LOGO_PLATE_COLOR: Record<SignoffLogoPlate, string> = { light: "white@0.94", dark: "black@0.56" };

/**
 * 把 Logo 叠到画面上的滤镜串（纯函数）。Logo 输入是一张循环成与成片等长的静帧：
 * 缩进框里 → 垫一整块底板 → 透明度从落款开始那一刻淡入（之前全透明）→ 叠在文字块上方居中。
 */
export function buildSignoffLogoFilter(args: {
  inputIndex: number;
  sourceLabel: string;
  outputLabel: string;
  geometry: SignoffLogoGeometry;
  plate?: SignoffLogoPlate;
  startSec: number;
}): string {
  const { geometry } = args;
  const start = args.startSec.toFixed(3);
  const fade = (SIGNOFF_FADE_IN_MS / 1000).toFixed(3);
  return (
    `[${args.inputIndex}:v:0]scale=w=${geometry.maxWidth}:h=${geometry.maxHeight}:force_original_aspect_ratio=decrease:flags=lanczos,` +
    `format=rgba,pad=iw+${geometry.pad * 2}:ih+${geometry.pad * 2}:${geometry.pad}:${geometry.pad}:color=white@0,split[signfg][signbase];` +
    /// 整块底板（连 Logo 自己的透明处也垫上）：pad 只给四周加边，透明底的 Logo 中间还是透的
    `[signbase]drawbox=x=0:y=0:w=iw:h=ih:color=${LOGO_PLATE_COLOR[args.plate ?? "light"]}:t=fill:replace=1[signplate];` +
    `[signplate][signfg]overlay=format=auto,fade=t=in:st=${start}:d=${fade}:alpha=1[signlogo];` +
    `${args.sourceLabel}[signlogo]overlay=x=${geometry.centreX}-w/2:y=${geometry.bottomY}-h:enable='gte(t,${start})':eof_action=repeat${args.outputLabel}`
  );
}

function assTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 100));
  const cs = total % 100;
  const s = Math.floor(total / 100) % 60;
  const m = Math.floor(total / 6000) % 60;
  const h = Math.floor(total / 360000);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/**
 * 落款 ASS：白字，品牌名粗体、行动指引小一号，底下垫一整块半透明黑底板；淡入不淡出（片子到这就结束）。
 * 底板用 BorderStyle 4：整段文字共一块。BorderStyle 3 是每行一块，两行叠在一起的地方会多出一条深色。
 */
export function renderSignoffAss(args: {
  width: number;
  height: number;
  geometry: SignoffGeometry;
  startSec: number;
  endSec: number;
}): string {
  const { brand, cta, padding, x, y } = args.geometry;
  const text = [
    ...(brand.lines.length > 0 ? [`{\\b1}${brand.lines.join("\\N")}{\\b0}`] : []),
    ...(cta ? [`{\\fs${cta.fontSize}}${cta.lines.join("\\N")}`] : []),
  ].join("\\N");
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${args.width}
PlayResY: ${args.height}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Signoff,${SIGNOFF_FONT_FAMILY},${brand.fontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H70000000,0,0,0,0,100,100,0,0,4,0,${padding},2,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 8,${assTime(args.startSec)},${assTime(args.endSec + 1)},Signoff,,0,0,0,,{\\an2\\pos(${x},${y})\\fad(${SIGNOFF_FADE_IN_MS},0)}${text}
`;
}
