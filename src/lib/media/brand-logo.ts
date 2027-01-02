import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { downloadToFile } from "@/lib/media/clip-download";
import { StitchBudgetExceededError, type MediaBudget } from "@/lib/media/stitch-pipeline";
import { cornerLogoMask, type CornerLogoMask } from "@/lib/video-generation/corner-logo";

/**
 * 合成要用的品牌 Logo（片尾落款、右上角标）：先变成一张小的、摆正了的 PNG，量好宽高，再交给合成。
 *
 * 商家传上来的什么都有：六千像素的设计稿（合成时每一帧都重新解一次，整条片跟着超时）、会动的 WebP、传到一半断掉的
 * PNG、手机拍的名片（存着是横的，靠一个标记转正）。直接拿去合成，坏一张图就拖垮整条片。先过这一步，
 * 读不了的当作没有 Logo：点缀不值得让商家等十分钟再拿到一句「没做成」。
 */
export interface BrandLogo {
  path: string;
  width: number;
  height: number;
  /** 挂在角上时怎么画 */
  mask: CornerLogoMask;
}

/// 落款里最宽的一格在横片上是 806 像素
const MAX_SIDE = 1000;
/// 再大的图不解：三万像素见方的一张 PNG，光解开就要三个多 GB 内存
const MAX_PIXELS = 80_000_000;
const SAMPLE_SIDE = 128;
/// 按内容认，只认这几种；SVG 之类会去读别的文件的格式一概不开
const PICTURE_FORMATS: ReadonlyArray<string | undefined> = ["png", "jpeg", "webp"];

/** 这张图当不了 Logo：读不了（坏了、不是图），像素太多（图是好的，只是解不起），或者是会动的（落款和角标是一张静止的图）。 */
export type BrandLogoProblem = "unreadable" | "too_large" | "animated";

class BrandLogoError extends Error {
  constructor(readonly problem: BrandLogoProblem) {
    super(`brand logo ${problem}`);
    this.name = "BrandLogoError";
  }
}

/** 一张图（文件或字节）→ 摆正、缩小的 PNG，外加一小块取样。方向标记三种格式都认。 */
async function prepareBrandLogo(source: string | Buffer) {
  try {
    /// 先只读文件头看尺寸（不解像素）：太大的图是好图，要说「太大」，不说「坏了」
    const { format, pages = 1, width = 0, height = 0, pageHeight = height } = await sharp(source, { limitInputPixels: false, pages: -1 }).metadata();
    if (!PICTURE_FORMATS.includes(format)) throw new BrandLogoError("unreadable");
    if (pages > 1) throw new BrandLogoError("animated");
    if (width * pageHeight > MAX_PIXELS) throw new BrandLogoError("too_large");
    const picture = sharp(source, { limitInputPixels: MAX_PIXELS });
    const logo = await picture
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
    const sample = await sharp(logo.data).resize(SAMPLE_SIDE, SAMPLE_SIDE, { fit: "fill" }).ensureAlpha().raw().toBuffer();
    return { png: logo.data, width: logo.info.width, height: logo.info.height, mask: cornerLogoMask(sample, SAMPLE_SIDE) };
  } catch (error) {
    throw error instanceof BrandLogoError ? error : new BrandLogoError("unreadable");
  }
}

/** 存品牌包之前问一句：这张图合成时用得上吗。用得上 → null。和合成走同一条路，所以答案不会两样。 */
export async function brandLogoProblem(bytes: Buffer): Promise<BrandLogoProblem | null> {
  try {
    await prepareBrandLogo(bytes);
    return null;
  } catch (error) {
    return (error as BrandLogoError).problem;
  }
}

/** 本地的一张图 → 小 PNG。读不了就抛错。 */
export async function readBrandLogo(source: string, workDir: string, name: string): Promise<BrandLogo> {
  const { png, ...logo } = await prepareBrandLogo(source);
  const file = path.join(workDir, `${name}.png`);
  await writeFile(file, png);
  return { path: file, ...logo };
}

/** 按地址取来再准备好；地址失效、图读不了都返回 null 并记一条日志。 */
export async function fetchBrandLogo(
  url: string,
  args: { finalVideoId: string; workDir: string; name: string; budget?: MediaBudget },
): Promise<BrandLogo | null> {
  const source = path.join(args.workDir, `${args.name}.source`);
  try {
    await downloadToFile(url, source, { index: 0, budget: args.budget, once: true });
    return await readBrandLogo(source, args.workDir, args.name);
  } catch (error) {
    if (error instanceof StitchBudgetExceededError) throw error;
    console.warn(`[stitch] ${args.name} not usable; composing without it`, {
      finalVideoId: args.finalVideoId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
