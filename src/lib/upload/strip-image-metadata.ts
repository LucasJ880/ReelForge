import { crc32 } from "node:zlib";
import sharp from "sharp";

import { detectMediaMime } from "@/lib/upload/media-file-validation";

/**
 * 去掉上传图片里的元数据：拍摄地点（GPS）、时间、机型、编辑记录、内嵌缩略图、实况照片跟在后面的那段视频。
 *
 * 手机原图常带着拍摄地点——在家做生意的店主，那就是家庭住址；而素材地址拿到链接就能打开，还要交给供应商读。
 * 只在文件容器这一层摘段落，不重新压缩：像素与色彩描述文件一个字节都不动，不吃内存，也不会把商品图压糊。
 * 拍摄方向是唯一留下的一项：手机竖拍的照片靠它摆正，一起去掉图就横过来了。
 */

/// 普通照片几十段，PNG 大图也就上万段；再多就是故意做出来耗内存的文件，不处理
const MAX_PIECES = 200_000;

function keep(pieces: Buffer[], piece: Buffer): void {
  if (pieces.length >= MAX_PIECES) throw new Error("too many segments");
  pieces.push(piece);
}

/// Exif 在 JPEG 里带这个前缀；WebP 有的软件带、有的不带
const EXIF_PREFIX = Buffer.from("Exif\0\0", "latin1");
const ORIENTATION_TAG = 0x0112;

function readOrientation(block: Buffer): number {
  const tiff = block.subarray(0, EXIF_PREFIX.length).equals(EXIF_PREFIX) ? block.subarray(EXIF_PREFIX.length) : block;
  const littleEndian = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (littleEndian ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  try {
    const directory = littleEndian ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let index = 0; index < u16(directory); index += 1) {
      const entry = directory + 2 + index * 12;
      if (u16(entry) !== ORIENTATION_TAG) continue;
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  } catch {
    // Exif 本身是坏的：当作没写方向，看图软件也读不出来
  }
  return 1;
}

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

function stripJpeg(input: Buffer): Buffer {
  const head = [input.subarray(0, 2)];
  const rest: Buffer[] = [];
  let orientation = 1;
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
    if (isJpegMetadata(marker, payload)) {
      if (marker === 0xe1 && payload.subarray(0, 6).equals(EXIF_PREFIX)) orientation = readOrientation(payload);
      continue;
    }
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

function stripPng(input: Buffer): Buffer {
  const kept: Buffer[] = [];
  let orientation = 1;
  let offset = 8;
  for (let type = ""; type !== "IEND"; ) {
    const end = offset + 12 + input.readUInt32BE(offset);
    if (end > input.length) throw new Error("PNG chunk runs past the end of the file");
    type = input.toString("latin1", offset + 4, offset + 8);
    const chunk = input.subarray(offset, end);
    offset = end;
    if (type === "eXIf") orientation = readOrientation(chunk.subarray(8, -4));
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

function stripWebp(input: Buffer): Buffer {
  const fileEnd = 8 + input.readUInt32LE(4);
  if (fileEnd > input.length) throw new Error("WebP file is cut short");
  const kept: Buffer[] = [];
  let extended: Buffer | null = null;
  let orientation = 1;
  let offset = 12;
  while (offset + 8 <= fileEnd) {
    const type = input.toString("latin1", offset, offset + 4);
    const size = input.readUInt32LE(offset + 4);
    const dataEnd = offset + 8 + size;
    if (dataEnd > fileEnd) throw new Error("WebP chunk runs past the end of the file");
    let chunk = input.subarray(offset, Math.min(dataEnd + (size % 2), fileEnd));
    if (type === "EXIF") orientation = readOrientation(input.subarray(offset + 8, dataEnd));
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

const STRIPPERS: Record<string, (input: Buffer) => Buffer> = {
  "image/jpeg": stripJpeg,
  "image/png": stripPng,
  "image/webp": stripWebp,
};

/// 摘完之后必须还是同一张图：格式、尺寸、方向、通道、帧数都对得上
async function shape(image: Buffer): Promise<string> {
  const { format, width, height, orientation = 1, channels, pages = 1 } = await sharp(image).metadata();
  return JSON.stringify({ format, width, height, orientation, channels, pages });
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
    const output = strip(input);
    /// 只会少、不会多：长度没变就是没有可去的
    if (output.length === input.length) return bytes;
    const [before, after] = await Promise.all([shape(input), shape(output)]);
    if (before !== after) throw new Error(`image changed: ${before} -> ${after}`);
    return output;
  } catch (error) {
    console.warn("[upload] image metadata was not removed", error instanceof Error ? error.message : "UnknownError");
    return bytes;
  }
}
