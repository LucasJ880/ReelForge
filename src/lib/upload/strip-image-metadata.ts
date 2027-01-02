import { crc32 } from "node:zlib";
import sharp from "sharp";

import { detectMediaMime } from "@/lib/upload/media-file-validation";
import { MAX_UPLOAD_BYTES } from "@/lib/upload/upload-policy";

/**
 * 去掉上传图片里的元数据：拍摄地点（GPS）、时间、机型、编辑记录、内嵌缩略图、实况照片跟在后面的那段视频。
 *
 * 手机原图常带着拍摄地点——在家做生意的店主，那就是家庭住址；而素材地址拿到链接就能打开，还要交给供应商读。
 * 只在文件容器这一层摘段落，不重新压缩：像素与色彩描述文件一个字节都不动，不吃内存，也不会把商品图压糊。
 *
 * 唯一的例外是靠「拍摄方向」标记摆正的照片（手机竖拍的多半是）：把像素真的转正、标记去掉，同一种格式重新存一份。
 * 素材地址要交给写脚本、出图、出片的模型去读，它们认不认这个标记没有保证，不认的话商品就是躺着的。
 * 转过的这一份是重新存的，不是逐字节的原图：JPEG 按 92 的质量重新压一遍；PNG 无损，但 16 位的存成 8 位、
 * 调色板和隔行的存成普通真彩色；黑白和印刷四色的图存成彩色。没有标记的图不受影响。
 * 转不了（图像库读不了、太大、转完对不上）就退回老办法：只摘段落、标记留着，绝不因此传不了图。
 */

/// 普通照片几十段，PNG 大图也就上万段；再多就是故意做出来耗内存的文件，不处理
const MAX_PIECES = 200_000;

function keep(pieces: Buffer[], piece: Buffer): void {
  if (pieces.length >= MAX_PIECES) throw new Error("too many segments");
  pieces.push(piece);
}

/// Exif 在 JPEG 里带这个前缀
const EXIF_PREFIX = Buffer.from("Exif\0\0", "latin1");
const ORIENTATION_TAG = 0x0112;

/// 只写了拍摄方向这一项的 Exif
function orientationOnly(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write("MM\0*", 0, "latin1");
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(ORIENTATION_TAG, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  return tiff;
}

/// 影响画面的附加段：JFIF 头、色彩描述文件、Adobe 的颜色变换标记。其余附加段与注释都不留
function isJpegMetadata(marker: number, payload: Buffer): boolean {
  if (marker === 0xfe) return true;
  if (marker < 0xe0 || marker > 0xef) return false;
  const keep: Record<number, string> = { 0xe0: "JFIF\0", 0xe2: "ICC_PROFILE\0", 0xee: "Adobe" };
  return !keep[marker] || !payload.toString("latin1", 0, 12).startsWith(keep[marker]);
}

function stripJpeg(input: Buffer, orientation: number): Buffer {
  const head = [input.subarray(0, 2)];
  const rest: Buffer[] = [];
  let offset = 2;
  while (offset < input.length) {
    const start = input.indexOf(0xff, offset);
    let at = start;
    while (at >= 0 && input[at + 1] === 0xff) at += 1;
    const marker = at < 0 ? undefined : input[at + 1];
    if (marker === undefined) throw new Error("JPEG marker expected");
    if (marker === 0xd9) {
      /// 到这里图就完了，后面跟着的（实况照片的视频、多图文件的第二张）不要
      rest.push(input.subarray(start, at + 2));
      break;
    }
    const end = at + 2 + input.readUInt16BE(at + 2);
    if (end < at + 4 || end > input.length) throw new Error("JPEG segment length is wrong");
    const segment = input.subarray(start, end);
    const payload = input.subarray(at + 4, end);
    offset = end;
    if (isJpegMetadata(marker, payload)) continue;
    keep(marker === 0xe0 ? head : rest, segment);
    if (marker !== 0xda) continue;
    /// 压缩数据一直到下一个真正的标记：FF00 是转义，FFD0–FFD7 是复位标记，都还在数据里
    let next = offset;
    while (next < input.length) {
      const code = input[next] === 0xff ? input[next + 1] : 0;
      if (code !== undefined && code !== 0 && (code & 0xf8) !== 0xd0) break;
      next += 1;
    }
    keep(rest, input.subarray(offset, next));
    offset = next;
  }
  if (orientation === 1) return Buffer.concat([...head, ...rest]);
  const exif = Buffer.concat([EXIF_PREFIX, orientationOnly(orientation)]);
  const segmentHead = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([...head, segmentHead, exif, ...rest]);
}

/// 影响画面的辅助块：透明、色彩、像素密度、动图。文字、时间、Exif 与不认识的都不留
const PNG_VISUAL_CHUNKS = new Set(
  "tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV mDCv cLLI cLLi bKGD hIST pHYs sPLT acTL fcTL fdAT".split(" "),
);

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "latin1");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), data.length + 8);
  return chunk;
}

function stripPng(input: Buffer, orientation: number): Buffer {
  const kept: Buffer[] = [];
  let offset = 8;
  for (let type = ""; type !== "IEND"; ) {
    const end = offset + 12 + input.readUInt32BE(offset);
    if (end > input.length) throw new Error("PNG chunk runs past the end of the file");
    type = input.toString("latin1", offset + 4, offset + 8);
    const chunk = input.subarray(offset, end);
    offset = end;
    /// 类型首字母大写的是关键块，少了就画不出来
    if (/^[A-Z]/.test(type) || PNG_VISUAL_CHUNKS.has(type)) keep(kept, chunk);
  }
  const [header, ...rest] = kept;
  const exif = orientation === 1 ? [] : [pngChunk("eXIf", orientationOnly(orientation))];
  return Buffer.concat([input.subarray(0, 8), header, ...exif, ...rest]);
}

const WEBP_VISUAL_CHUNKS = new Set(["VP8X", "ICCP", "ANIM", "ANMF", "ALPH", "VP8 ", "VP8L"]);
/// VP8X 头里「有 Exif」「有 XMP」两个标志位：块去掉了，标志也要跟着清
const WEBP_EXIF_FLAG = 0x08;
const WEBP_XMP_FLAG = 0x04;

function stripWebp(input: Buffer, orientation: number): Buffer {
  const fileEnd = 8 + input.readUInt32LE(4);
  if (fileEnd > input.length) throw new Error("WebP file is cut short");
  const kept: Buffer[] = [];
  let extended: Buffer | null = null;
  let offset = 12;
  while (offset + 8 <= fileEnd) {
    const type = input.toString("latin1", offset, offset + 4);
    const size = input.readUInt32LE(offset + 4);
    const dataEnd = offset + 8 + size;
    if (dataEnd > fileEnd) throw new Error("WebP chunk runs past the end of the file");
    let chunk = input.subarray(offset, Math.min(dataEnd + (size % 2), fileEnd));
    if (type === "VP8X") chunk = extended = Buffer.from(chunk);
    if (WEBP_VISUAL_CHUNKS.has(type)) keep(kept, chunk);
    offset = dataEnd + (size % 2);
  }
  if (extended) {
    extended[8] &= ~(WEBP_EXIF_FLAG | WEBP_XMP_FLAG);
    if (orientation !== 1) {
      extended[8] |= WEBP_EXIF_FLAG;
      const exif = orientationOnly(orientation);
      const chunkHead = Buffer.from("EXIF\0\0\0\0", "latin1");
      chunkHead.writeUInt32LE(exif.length, 4);
      kept.push(chunkHead, exif);
    }
  }
  const output = Buffer.concat([input.subarray(0, 12), ...kept]);
  output.writeUInt32LE(output.length - 8, 4);
  return output;
}

const STRIPPERS: Record<string, (input: Buffer, orientation: number) => Buffer> = {
  "image/jpeg": stripJpeg,
  "image/png": stripPng,
  "image/webp": stripWebp,
};

/// 摘完之后必须还是同一张图：格式、尺寸、方向、通道、帧数都对得上
async function shape(image: Buffer) {
  const { format, width, height, orientation = 1, channels, pages = 1 } = await sharp(image).metadata();
  return { format, width, height, orientation, channels, pages };
}

/// 转正要把整张图解开再存一遍。实测（2027-01-02）：5000 万像素、32 MB 的 JPEG，进程内存多占约 500 MB，用 4 秒。
/// 手机主摄最大就是这个量级；再大的不转，标记留着。一次只转一张：一轮九张同时传上来，不能九份内存叠在一起
const MAX_TURN_PIXELS = 64_000_000;
let turning: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = turning.then(work, work);
  turning = run.catch(() => undefined);
  return run;
}
/// 肉眼看不出重新压过；原图是 4:4:4 的照样 4:4:4
const TURNED_JPEG_QUALITY = 92;

/// WebP 是不是无损的：容器里的图像块叫 VP8L
function isLosslessWebp(input: Buffer): boolean {
  for (let offset = 12; offset + 8 <= input.length; ) {
    const name = input.toString("latin1", offset, offset + 4);
    if (name === "VP8L") return true;
    if (name === "VP8 ") return false;
    offset += 8 + input.readUInt32LE(offset + 4) + (input.readUInt32LE(offset + 4) % 2);
  }
  return false;
}

/**
 * 把靠标记摆正的照片转成像素本身就是正的：同一种格式，色彩描述文件留着（手机拍的是 Display P3，丢了商品颜色就偏），
 * 别的元数据一概不写。转不了返回 null，并留一行日志。
 */
async function turnedUpright(input: Buffer, before: Awaited<ReturnType<typeof shape>>): Promise<Buffer | null> {
  try {
    if (before.pages > 1) throw new Error("animated");
    const picture = sharp(input, { limitInputPixels: MAX_TURN_PIXELS }).rotate().keepIccProfile();
    const { chromaSubsampling, isProgressive } = await sharp(input).metadata();
    const output =
      before.format === "jpeg"
        ? await picture
            .jpeg({ quality: TURNED_JPEG_QUALITY, chromaSubsampling: chromaSubsampling === "4:4:4" ? "4:4:4" : "4:2:0", progressive: isProgressive })
            .toBuffer()
        : before.format === "png"
          ? await picture.png().toBuffer()
          : await picture.webp(isLosslessWebp(input) ? { lossless: true } : { quality: TURNED_JPEG_QUALITY }).toBuffer();
    if (output.length > MAX_UPLOAD_BYTES) throw new Error("turned copy is over the upload limit");
    const sideways = before.orientation >= 5;
    const expected = { ...before, orientation: 1, width: sideways ? before.height : before.width, height: sideways ? before.width : before.height };
    /// 通道数不比：黑白照、印刷四色的图转完存成普通的彩色图，看上去一样，模型也更认得
    const [wanted, got] = [expected, await shape(output)].map((image) => JSON.stringify({ ...image, channels: null }));
    if (wanted !== got) throw new Error(`image changed: ${wanted} -> ${got}`);
    return output;
  } catch (error) {
    console.warn("[upload] photo was not turned upright, keeping its orientation flag", error instanceof Error ? error.message : "UnknownError");
    return null;
  }
}

/**
 * 没有可去的东西（或不是图片）就返回传进来的那个对象，调用方用 `===` 判断要不要换文件。
 * 摘不了（文件结构读不懂、摘完对不上）也原样返回：不能因为这一步让商家传不了图。
 */
export async function withoutImageMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const strip = STRIPPERS[detectMediaMime(bytes) ?? ""];
  if (!strip) return bytes;
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    /// 方向问图像库，不自己读：带两段 Exif、或写法少见的图，两边读得不一样就会白白放弃，把地点留在图里
    const before = await shape(input);
    const turned = before.orientation === 1 ? null : await oneAtATime(() => turnedUpright(input, before));
    if (turned) return turned;
    const output = strip(input, before.orientation);
    /// 只会少、不会多：长度没变就是没有可去的
    if (output.length === input.length) return bytes;
    const [was, is] = [before, await shape(output)].map((image) => JSON.stringify(image));
    if (was !== is) throw new Error(`image changed: ${was} -> ${is}`);
    return output;
  } catch (error) {
    console.warn("[upload] image metadata was not removed", error instanceof Error ? error.message : "UnknownError");
    return bytes;
  }
}
