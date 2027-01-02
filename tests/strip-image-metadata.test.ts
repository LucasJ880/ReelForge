import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import { withoutImageMetadata } from "../src/lib/upload/strip-image-metadata";

/**
 * 上传的照片去掉拍摄地点等元数据；靠「拍摄方向」标记摆正的照片，像素真的转正、标记去掉。
 * 用真的编码器做带元数据的图，再用它读回来核对。
 */

const [WIDTH, HEIGHT] = [48, 32];
const PLACE = "49 Maple Crescent, Guelph";
const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description exif:GPSLatitude="43,32.7N" photoshop:City="${PLACE}"/></rdf:RDF></x:xmpmeta>`;
const PHONE_EXIF = {
  IFD0: { Make: "PhoneMaker", Model: "Model 9", Artist: PLACE },
  IFD3: {
    GPSLatitudeRef: "N",
    GPSLatitude: "43/1 32/1 4212/100",
    GPSLongitudeRef: "W",
    GPSLongitude: "80/1 14/1 5364/100",
    GPSAreaInformation: PLACE,
  },
};

/// 左右两半颜色不同、右下再放一块：转了方向、串了通道都看得出来
function picture(orientation?: number) {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      pixels.set(y > 20 && x > 36 ? [20, 200, 40] : x < WIDTH / 2 ? [210, 40, 30] : [30, 60, 220], (y * WIDTH + x) * 3);
    }
  }
  const image = sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } });
  return orientation === undefined ? image : image.withMetadata({ orientation });
}

type Format = "jpeg" | "png" | "webp";
const FORMATS: Format[] = ["jpeg", "png", "webp"];
const pixelsOf = (bytes: Uint8Array) => sharp(bytes).raw().toBuffer();
const upright = (bytes: Uint8Array) => sharp(bytes).rotate().raw().toBuffer({ resolveWithObject: true });
const SECRETS = [PLACE, "PhoneMaker", "Model 9", "GPSLatitude", "xmpmeta"];

/** 重新压过的图和原图是不是同一张：一样大，平均每个颜色值差不到 6（无损的格式差 0）。 */
function samePicture(now: Awaited<ReturnType<typeof upright>>, was: Awaited<ReturnType<typeof upright>>): boolean {
  if (now.info.width !== was.info.width || now.info.height !== was.info.height || now.data.length !== was.data.length) return false;
  let off = 0;
  for (let index = 0; index < now.data.length; index += 1) off += Math.abs(now.data[index]! - was.data[index]!);
  return off / now.data.length < 6;
}

/** 存着的像素里（不看任何标记），那块绿的在哪个角。 */
async function greenCorner(bytes: Uint8Array): Promise<string> {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const corners = { "top-left": [2, 2], "top-right": [info.width - 3, 2], "bottom-left": [2, info.height - 3], "bottom-right": [info.width - 3, info.height - 3] };
  const green = Object.entries(corners).filter(([, [x, y]]) => {
    const at = (y! * info.width + x!) * info.channels;
    return data[at + 1]! > 140 && data[at]! < 110 && data[at + 2]! < 110;
  });
  return green.map(([name]) => name).join("+");
}

async function phonePhoto(format: Format, orientation: number): Promise<Buffer> {
  return picture(orientation)
    .withIccProfile("p3")
    .withExifMerge(PHONE_EXIF)
    .withXmp(XMP)
    .toFormat(format, { quality: 92 })
    .toBuffer();
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

for (const format of FORMATS) {
  test(`${format}：竖拍的照片存下来像素就是竖的：方向标记、拍摄地点、机型、文字说明都没了，色彩描述文件还在`, async () => {
    const photo = await phonePhoto(format, 6);
    const before = await sharp(photo).metadata();
    assert.ok(before.exif && before.xmp && before.icc, "the fixture really carries metadata");
    assert.ok(photo.includes("GPSLatitude") || photo.includes(PLACE));

    const clean = await withoutImageMetadata(photo);
    assert.notEqual(clean, photo);
    for (const secret of SECRETS) assert.equal(Buffer.from(clean).includes(secret), false, secret);
    const after = await sharp(clean).metadata();
    assert.deepEqual([after.format, after.width, after.height], [before.format, HEIGHT, WIDTH], "a portrait photo is stored as a portrait");
    assert.deepEqual([after.orientation, after.exif, after.xmp], [undefined, undefined, undefined]);
    assert.deepEqual(after.icc, before.icc, "Display P3 stays, or the product's colour shifts");
    assert.ok(samePicture(await upright(clean), await upright(photo)));
    assert.equal(await greenCorner(clean), "bottom-left", "the block from the bottom right is where a quarter turn puts it");
  });

  test(`${format}：八种方向：转过的、镜像的都摆正，标记不留；没写方向、写着「正常」的一个像素都不动`, async () => {
    /// 存着的图里绿块在右下角；看图软件照标记摆正之后它在哪个角
    const shownAt = ["", "bottom-right", "bottom-left", "top-left", "top-right", "bottom-right", "bottom-left", "top-left", "top-right"];
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const photo = await phonePhoto(format, orientation);
      const clean = await withoutImageMetadata(photo);
      const after = await sharp(clean).metadata();
      assert.deepEqual([after.orientation, after.exif], [undefined, undefined], `orientation ${orientation}`);
      for (const secret of SECRETS) assert.equal(Buffer.from(clean).includes(secret), false, secret);
      assert.deepEqual(after.icc, (await sharp(photo).metadata()).icc);
      assert.ok(samePicture(await upright(clean), await upright(photo)), `orientation ${orientation}`);
      assert.equal(await greenCorner(clean), shownAt[orientation], `orientation ${orientation}`);
      if (orientation === 1) assert.deepEqual(await pixelsOf(clean), await pixelsOf(photo), "nothing is re-compressed");
    }
  });

  test(`${format}：没有元数据就一个字节都不动，还是同一个对象；处理过的再传一次也不动`, async () => {
    const plain = await picture().withIccProfile("srgb").toFormat(format).toBuffer();
    assert.equal(await withoutImageMetadata(plain), plain);
    const clean = await withoutImageMetadata(await phonePhoto(format, 8));
    assert.equal(await withoutImageMetadata(clean), clean);
  });

  test(`${format}：截断、乱改长度、塞满垃圾的文件不抛错，也不会变成另一张图`, async (t) => {
    t.mock.method(console, "warn", () => undefined);
    const photo = await phonePhoto(format, 6);
    const reference = await pixelsOf(photo);
    for (let cut = 0; cut < photo.length; cut += 37) {
      const broken = Buffer.from(photo.subarray(0, cut));
      await withoutImageMetadata(broken);
      const scrambled = Buffer.from(photo);
      scrambled[cut] ^= 0xff;
      const result = await withoutImageMetadata(scrambled);
      if (result === scrambled) continue;
      const [was, now] = await Promise.all([upright(scrambled), upright(result)].map((work) => work.catch(() => null)));
      assert.equal(now === null, was === null, `byte ${cut}`);
      if (now && was) assert.ok(samePicture(now, was), `byte ${cut}`);
      assert.ok(now === null || now.data.length === reference.length);
    }
  });
}

test("JPEG：注释、图片编辑记录、实况照片带的视频、多图文件的第二张都去掉", async () => {
  const photo = await picture().jpeg({ quality: 92 }).toBuffer();
  const secondPhoto = await phonePhoto("jpeg", 1);
  const extras = [
    jpegSegment(0xfe, Buffer.from(`shot at ${PLACE}`)),
    jpegSegment(0xed, Buffer.from(`Photoshop 3.0\0${PLACE}`)),
    jpegSegment(0xe2, Buffer.from(`MPF\0${PLACE}`)),
    jpegSegment(0xeb, Buffer.from(`JP${PLACE}`)),
  ];
  const loaded = Buffer.concat([
    photo.subarray(0, 2),
    ...extras,
    photo.subarray(2),
    secondPhoto,
    Buffer.from(`....ftypmp42${PLACE}`),
  ]);
  assert.deepEqual(Buffer.from(await withoutImageMetadata(loaded)), photo);
});

test("JPEG：两段 Exif 写着不同的方向、方向用少见的数字类型写：地点照样去掉，方向跟看图软件读到的一样", async (t) => {
  const warned = t.mock.method(console, "warn", () => undefined);
  const exifOf = async (orientation: number) => (await sharp(await phonePhoto("jpeg", orientation)).metadata()).exif!;
  const asLong = Buffer.from(await exifOf(6));
  const littleEndian = asLong.includes("II*");
  const tag = asLong.indexOf(Buffer.from(littleEndian ? [0x12, 0x01, 3, 0] : [0x01, 0x12, 0, 3]));
  assert.ok(tag > 0, "the fixture really has a direction written as SHORT");
  asLong.set(littleEndian ? [0x12, 0x01, 4, 0, 1, 0, 0, 0, 6, 0, 0, 0] : [0x01, 0x12, 0, 4, 0, 0, 0, 1, 0, 0, 0, 6], tag);
  const plain = await picture().jpeg({ quality: 92 }).toBuffer();
  for (const blocks of [[await exifOf(6), await exifOf(1)], [await exifOf(1), await exifOf(6)], [asLong]]) {
    const photo = Buffer.concat([plain.subarray(0, 2), ...blocks.map((block) => jpegSegment(0xe1, block)), plain.subarray(2)]);
    const clean = Buffer.from(await withoutImageMetadata(photo));
    assert.equal(clean.includes(PLACE), false);
    assert.ok(samePicture(await upright(clean), await upright(photo)));
  }
  assert.equal(warned.mock.callCount(), 0);
});

test("JPEG：渐进式、带复位标记、标记前有填充字节的都认得；印刷四色图的颜色标记留着", async () => {
  const progressive = await picture(3).withExifMerge(PHONE_EXIF).jpeg({ progressive: true }).toBuffer();
  const clean = await withoutImageMetadata(progressive);
  assert.equal(Buffer.from(clean).includes("PhoneMaker"), false);
  assert.ok(samePicture(await upright(clean), await upright(progressive)));
  assert.deepEqual([(await sharp(clean).metadata()).isProgressive, await greenCorner(clean)], [true, "top-left"]);

  const plain = await picture().jpeg().toBuffer();
  const padded = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xff]), plain.subarray(2)]);
  assert.equal(await withoutImageMetadata(padded), padded, "padding is not metadata");

  const cmyk = await picture().toColourspace("cmyk").jpeg().toBuffer();
  assert.ok(cmyk.includes("Adobe"));
  const withNote = Buffer.concat([cmyk.subarray(0, 2), jpegSegment(0xfe, Buffer.from(PLACE)), cmyk.subarray(2)]);
  assert.deepEqual(Buffer.from(await withoutImageMetadata(withNote)), cmyk);
});

test("动图留着每一帧；透明底留着", async () => {
  const frames = Buffer.concat([0, 120, 240].map((value) => Buffer.alloc(20 * 20 * 4, value)));
  const animated = await sharp(frames, { raw: { width: 20, height: 60, channels: 4, pageHeight: 20 } })
    .withExif(PHONE_EXIF)
    .webp({ loop: 0, delay: [80, 80, 80], lossless: true })
    .toBuffer();
  assert.equal((await sharp(animated).metadata()).pages, 3);
  const clean = await withoutImageMetadata(animated);
  assert.notEqual(clean, animated);
  const after = await sharp(clean).metadata();
  assert.deepEqual([after.pages, after.hasAlpha, after.exif], [3, true, undefined]);
  assert.deepEqual(
    await sharp(clean, { pages: -1 }).raw().toBuffer(),
    await sharp(animated, { pages: -1 }).raw().toBuffer(),
  );
});

test("不是图片的不碰；读不懂结构的图原样返回并留一行日志，不带文件内容", async (t) => {
  const warnings = t.mock.method(console, "warn", () => undefined);
  const video = Buffer.from(`\0\0\0\x18ftypmp42 ${PLACE}`, "latin1");
  assert.equal(await withoutImageMetadata(video), video);
  assert.equal(warnings.mock.callCount(), 0);

  const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), Buffer.from(PLACE)]);
  assert.equal(await withoutImageMetadata(broken), broken);
  assert.equal(warnings.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls[0].arguments), /Maple/);
});

test("故意切成几百万段的文件：到上限就放弃，不吃光内存", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  const tiny = Buffer.from([0xff, 0xdb, 0x00, 0x02]);
  const hostile = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(tiny.length * 2_000_000, tiny)]);
  const started = process.hrtime.bigint();
  assert.equal(await withoutImageMetadata(hostile), hostile);
  assert.ok(Number(process.hrtime.bigint() - started) < 2e9);
});

test("转正时不多丢画质：4:4:4 的 JPEG 还是 4:4:4，无损的 WebP 还是无损，PNG 一个像素都不差", async () => {
  const sharpColour = await picture(6).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
  assert.equal((await sharp(await withoutImageMetadata(sharpColour)).metadata()).chromaSubsampling, "4:4:4");
  const ordinary = await picture(6).jpeg({ quality: 90 }).toBuffer();
  assert.equal((await sharp(await withoutImageMetadata(ordinary)).metadata()).chromaSubsampling, "4:2:0");
  for (const lossless of [await picture(8).webp({ lossless: true }).toBuffer(), await picture(8).png().toBuffer()]) {
    const clean = await withoutImageMetadata(lossless);
    assert.equal((await sharp(clean).metadata()).orientation, undefined);
    assert.deepEqual((await upright(clean)).data, (await upright(lossless)).data);
  }
});

test("黑白照、印刷四色的图带着方向标记：一样转正（存成普通的彩色图），不再躺着", async (t) => {
  const warned = t.mock.method(console, "warn", () => undefined);
  /// 方向标记直接写进文件：让编码器带着标记存，它会顺手把图转成彩色
  const flag = (await sharp(await picture(6).jpeg().toBuffer()).metadata()).exif!;
  const flagged = (jpeg: Buffer) => Buffer.concat([jpeg.subarray(0, 2), jpegSegment(0xe1, flag), jpeg.subarray(2)]);
  for (const [name, photo] of [
    ["grey jpeg", flagged(await picture().greyscale().toColourspace("b-w").jpeg().toBuffer())],
    ["cmyk jpeg", flagged(await picture().toColourspace("cmyk").jpeg().toBuffer())],
  ] as const) {
    const before = await sharp(photo).metadata();
    assert.deepEqual([before.orientation, before.channels !== 3], [6, true], `${name}: the fixture is not an ordinary colour photo`);
    const clean = await withoutImageMetadata(photo);
    const after = await sharp(clean).metadata();
    assert.deepEqual([after.width, after.height, after.orientation], [HEIGHT, WIDTH, undefined], name);
    /// 亮度照原样跟着转了：转正的原图和存下来的图，各压成黑白再比
    const shown = await sharp(clean).greyscale().raw().toBuffer({ resolveWithObject: true });
    const wanted = await sharp(photo).rotate().greyscale().raw().toBuffer({ resolveWithObject: true });
    assert.ok(samePicture(shown, wanted), name);
  }
  assert.equal(warned.mock.callCount(), 0);
});

test("转不了的（这里是带方向标记的动图）：照老办法只去掉拍摄地点，标记留着，日志里记一行，上传照常", async (t) => {
  const warned = t.mock.method(console, "warn", () => undefined);
  const frames = Buffer.concat([0, 120].map((value) => Buffer.alloc(20 * 20 * 4, value)));
  const animated = await sharp(frames, { raw: { width: 20, height: 40, channels: 4, pageHeight: 20 } })
    .withMetadata({ orientation: 6 })
    .withExifMerge({ IFD0: { Artist: PLACE } })
    .webp({ loop: 0, delay: [80, 80], lossless: true })
    .toBuffer();
  assert.equal((await sharp(animated).metadata()).orientation, 6, "the fixture really carries the flag");
  const clean = await withoutImageMetadata(animated);
  const after = await sharp(clean).metadata();
  assert.deepEqual([after.orientation, after.pages], [6, 2]);
  assert.equal(Buffer.from(clean).includes(PLACE), false);
  assert.equal(warned.mock.callCount(), 1);
  assert.match(String(warned.mock.calls[0].arguments[0]), /not turned upright/u);
});

test("一轮几张同时传上来（转正在里面排着队做）：每一张都转对，谁也不丢", async () => {
  const photos = await Promise.all([3, 6, 8, 2, 5].map((orientation) => phonePhoto("jpeg", orientation)));
  const clean = await Promise.all(photos.map((photo) => withoutImageMetadata(photo)));
  for (const [index, result] of clean.entries()) {
    assert.equal((await sharp(result).metadata()).orientation, undefined);
    assert.ok(samePicture(await upright(result), await upright(photos[index]!)));
  }
});
