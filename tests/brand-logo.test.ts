/**
 * 商家传上来的 Logo（2027-01-01）：什么样的图都先整理成一张扶正的小图；读不了的不让整条片子失败。
 * 右上角：填满颜色的徽章照原样放，不再变成一块空白的白圆。真跑 ffmpeg，图是现画的。
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import sharp, { type Sharp } from "sharp";
import { brandLogoProblem, fetchBrandLogo, readBrandLogo } from "@/lib/media/brand-logo";
import { runFfmpeg } from "@/lib/media/ffmpeg-bin";
import { composeAndPersistTimeline } from "@/lib/services/stitch-service";
import { cornerLogoGeometry } from "@/lib/video-generation/corner-logo";
import { installFilmDb } from "./helpers/film-db";
import { ffmpegUsable, fileUrl, installMemoryStorage, makeClip } from "./helpers/synthetic-media";

function workspace(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), "brand-logo-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const drawing = (width: number, height: number, body: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`));
/** 横竖几道杠当字：不依赖机器上装了什么字体 */
const letters = (x: number, y: number, size: number, ink: string) =>
  [0, 1, 2, 3].map((n) => `<path d="M${x + n * size} ${y} v${size} m0 ${-size / 2} h${size * 0.6} m0 ${-size / 2} v${size}" stroke="${ink}" stroke-width="${size * 0.16}" fill="none"/>`).join("");
const BADGE = `<circle cx="400" cy="400" r="390" fill="#b3261e"/>${letters(170, 330, 120, "#fff")}`;

test("Logo 整理成一张扶正的小图，并看像素定右上角怎么画", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t);
  const prepared = async (name: string, image: Sharp, format: "png" | "jpeg" | "webp" = "png") => {
    const source = path.join(dir, `${name}.source`);
    writeFileSync(source, await image.toFormat(format).toBuffer());
    const { width, height, mask, path: file } = await readBrandLogo(source, dir, name);
    const real = await sharp(file).metadata();
    assert.deepEqual([width, height, real.format], [real.width, real.height, "png"], name);
    return `${width}x${height} ${mask}`;
  };
  assert.equal(await prepared("badge", drawing(800, 800, BADGE)), "800x800 original", "圆徽章染成一色就只剩一个圆");
  assert.equal(await prepared("dark tile", drawing(600, 200, `<rect width="600" height="200" fill="#101418"/>${letters(60, 60, 80, "#fff")}`), "jpeg"), "600x200 original");
  assert.equal(await prepared("line art", drawing(600, 200, `<rect width="600" height="200" fill="#fff"/>${letters(60, 60, 80, "#222")}`), "webp"), "600x200 luma", "白底线稿：白底变透明");
  assert.equal(await prepared("wordmark", drawing(600, 200, letters(60, 60, 80, "#123a5a"))), "600x200 alpha");
  assert.equal(
    await prepared("two colours", drawing(700, 200, letters(40, 60, 80, "#b3261e") + letters(380, 60, 80, "#111"))),
    "700x200 alpha",
    "两种颜色的字染成一色照样认得出",
  );
  /// 尺寸：6000 像素的缩小（以前每条片都因为它超时），小的不放大
  assert.equal(await prepared("huge", drawing(6000, 3000, `<circle cx="1500" cy="1500" r="1400" fill="#1d5c3a"/>`)), "1000x500 alpha");
  assert.equal(await prepared("small", drawing(40, 20, letters(4, 4, 8, "#111"))), "40x20 alpha");
  /// 手机横着拍的：文件里存的是躺着的 200×600，方向写在 EXIF 里
  const sideways = drawing(600, 200, `<rect width="600" height="200" fill="#fff"/>${letters(60, 60, 80, "#222")}`).rotate(-90).withMetadata({ orientation: 6 });
  assert.equal(await prepared("sideways", sideways, "jpeg"), "600x200 luma");
  /// PNG 和 WebP 带着同一个标记也转正（以前只有 JPEG 转，另外两种躺着上片）
  assert.equal(await prepared("sideways png", sideways, "png"), "600x200 luma");
  assert.equal(await prepared("sideways webp", sideways, "webp"), "600x200 luma");
});

test("存品牌包之前就能问：坏的、会动的图当不了 Logo，和合成时的答案一样", async () => {
  const still = await drawing(400, 400, BADGE).png().toBuffer();
  assert.equal(await brandLogoProblem(still), null);
  assert.equal(await brandLogoProblem(await drawing(400, 400, BADGE).webp().toBuffer()), null);
  assert.equal(await brandLogoProblem(still.subarray(0, 200)), "unreadable");
  assert.equal(await brandLogoProblem(Buffer.from("<!doctype html><title>Not found</title>")), "unreadable");
  assert.equal(await brandLogoProblem(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`)), "unreadable", "SVG 不开");
  const frames = Buffer.concat([Buffer.alloc(40 * 40 * 4, 0x20), Buffer.alloc(40 * 40 * 4, 0xd0)]);
  const moving = await sharp(frames, { raw: { width: 40, height: 80, channels: 4, pageHeight: 40 } }).webp({ loop: 0, delay: [200, 200] }).toBuffer();
  assert.equal((await sharp(moving, { pages: -1 }).metadata()).pages, 2);
  assert.equal(await brandLogoProblem(moving), "animated");
  /// 像素太多的图是好图：说「太大」，不说「坏了」。只读文件头，不解像素
  const huge = await sharp({ create: { width: 10_000, height: 9_000, channels: 3, background: "#ffffff" }, limitInputPixels: false }).png({ compressionLevel: 9 }).toBuffer();
  assert.equal(await brandLogoProblem(huge), "too_large");
});

test("读不了的 Logo：不带它，不抛错；日志里说清是哪一条片", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t);
  const warnings = t.mock.method(console, "warn", () => {});
  const fetched = async (name: string, bytes: Buffer | string) => {
    const file = path.join(dir, `${name}.png`);
    writeFileSync(file, bytes);
    return fetchBrandLogo(fileUrl(file), { finalVideoId: "film-1", workDir: dir, name });
  };
  const intact = await drawing(400, 400, BADGE).png().toBuffer();
  assert.ok(await fetched("intact", intact));
  assert.equal(warnings.mock.callCount(), 0);
  assert.equal(await fetched("web-page", "<!doctype html><title>Not found</title>"), null);
  assert.equal(await fetched("cut-off", intact.subarray(0, 200)), null);
  /// 文本格式的播放列表会让 ffmpeg 去读别的文件：不开（同一个目录里的，ffmpeg 自己不拦）
  assert.equal(await fetched("playlist", "ffconcat version 1.0\nfile 'intact.png'\n"), null);
  assert.equal(await fetchBrandLogo(fileUrl(path.join(dir, "gone.png")), { finalVideoId: "film-1", workDir: dir, name: "gone" }), null);
  assert.equal(warnings.mock.callCount(), 4);
  for (const { arguments: line } of warnings.mock.calls) assert.match(JSON.stringify(line), /composing without it.*film-1/);
});

test("成片的右上角：徽章带着自己的颜色；Logo 坏了，片子照样交付", { timeout: 120_000 }, async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t);
  const uploads = installMemoryStorage(t, dir);
  t.mock.method(console, "warn", () => {});
  installFilmDb(t);
  const clip = await makeClip(path.join(dir, "clip.mp4"), { durationSec: 1, color: "0x8a8f94", audio: { kind: "tone", hz: 440, speechSec: 1 } });
  const badge = path.join(dir, "badge.png");
  await drawing(800, 800, BADGE).png().toFile(badge);
  const broken = path.join(dir, "broken.png");
  writeFileSync(broken, "not a picture");

  /// 角标那一块里最红的和最白的像素各有多少
  const cornerOf = async (logo: string) => {
    const before = uploads.length;
    await composeAndPersistTimeline({
      finalVideoId: "film-1",
      aspectRatio: "9:16",
      clips: [{ url: fileUrl(clip), intendedDurationSec: 1, trimToFit: true, role: "ai_generated" }],
      cornerLogoUrl: fileUrl(logo),
    });
    const film = uploads.slice(before).find(({ key }) => key.endsWith(".mp4"))!.file;
    const frame = path.join(dir, "frame.png");
    await runFfmpeg(["-y", "-loglevel", "error", "-ss", "0.5", "-i", film, "-frames:v", "1", frame], { timeoutMs: 30_000 });
    const { width, height } = await sharp(frame).metadata();
    const { x, y, logoWidth, logoHeight } = cornerLogoGeometry(width, height);
    const pixels = await sharp(frame).removeAlpha().extract({ left: x, top: y, width: logoWidth, height: logoHeight }).raw().toBuffer();
    let red = 0;
    let white = 0;
    for (let at = 0; at < pixels.length; at += 3) {
      const [r, g, b] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      if (r > 140 && g < 90 && b < 90) red += 1;
      else if (Math.min(r, g, b) > 200) white += 1;
    }
    return { red: red / (pixels.length / 3), white: white / (pixels.length / 3) };
  };
  const withBadge = await cornerOf(badge);
  assert.ok(withBadge.red > 0.4 && withBadge.white > 0.01 && withBadge.white < 0.2, `红 ${withBadge.red}，白 ${withBadge.white}`);
  assert.deepEqual(await cornerOf(broken), { red: 0, white: 0 });
});
