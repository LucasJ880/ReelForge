import { readFile } from "node:fs/promises";
import path from "node:path";
import { downloadToFile } from "@/lib/media/clip-download";
import { runStitchStep, StitchBudgetExceededError, type MediaBudget } from "@/lib/media/stitch-pipeline";
import { cornerLogoMask, type CornerLogoMask } from "@/lib/video-generation/director-plan";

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
/// 文件没有扩展名，按内容认；只认这几种图，别的格式（会去读别的文件的那些）一概不开
const PICTURE_FORMATS = "png_pipe,jpeg_pipe,webp_pipe";

/** 本地的一张图 → 小 PNG。读不了就抛错。 */
export async function readBrandLogo(source: string, workDir: string, name: string, budget?: MediaBudget): Promise<BrandLogo> {
  const logo = path.join(workDir, `${name}.png`);
  const sample = path.join(workDir, `${name}.rgba`);
  const fitted = `scale=w='min(iw,${MAX_SIDE})':h='min(ih,${MAX_SIDE})':force_original_aspect_ratio=decrease:flags=area`;
  await runStitchStep(
    [
      "-y", "-loglevel", "error", "-format_whitelist", PICTURE_FORMATS, "-max_pixels", String(MAX_PIXELS), "-i", source,
      "-filter_complex",
      `[0:v]format=rgba,${fitted},split[logo][small];[small]scale=${SAMPLE_SIDE}:${SAMPLE_SIDE}:flags=area[sample]`,
      "-map", "[logo]", "-frames:v", "1", logo,
      "-map", "[sample]", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", sample,
    ],
    { step: "probe", label: name, mediaSec: 1, budget },
  );
  /// PNG 的宽高固定写在文件头的第 16 和第 20 个字节
  const header = await readFile(logo);
  return {
    path: logo,
    width: header.readUInt32BE(16),
    height: header.readUInt32BE(20),
    mask: cornerLogoMask(await readFile(sample), SAMPLE_SIDE),
  };
}

/** 按地址取来再准备好；地址失效、图读不了都返回 null 并记一条日志。 */
export async function fetchBrandLogo(
  url: string,
  args: { finalVideoId: string; workDir: string; name: string; budget?: MediaBudget },
): Promise<BrandLogo | null> {
  const source = path.join(args.workDir, `${args.name}.source`);
  try {
    await downloadToFile(url, source, { index: 0, budget: args.budget, once: true });
    return await readBrandLogo(source, args.workDir, args.name, args.budget);
  } catch (error) {
    if (error instanceof StitchBudgetExceededError) throw error;
    console.warn(`[stitch] ${args.name} not usable; composing without it`, {
      finalVideoId: args.finalVideoId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
