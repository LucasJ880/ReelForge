/**
 * 真把字烧出来、看像素（2026-12-31）：英、法、中的字幕，落款和「AI 生成」角标，都落在平台界面盖不到的地方。
 * 断行靠的是一张从字体文件里量出来的字宽表（burned-text）；哪天换了字体而表没跟着换，这里会先红。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { aiBadgeText, renderAiBadgeAss } from "@/lib/compliance/ai-generated-badge";
import { runFfmpeg } from "@/lib/media/ffmpeg-bin";
import { ensureMediaFonts } from "@/lib/media/media-fonts";
import { buildDeterministicCues, renderAssCaptions } from "@/lib/video-generation/audio-post-production";
import { renderSignoffAss, signoffGeometry } from "@/lib/video-generation/brand-signoff";
import { FONT_LINE_HEIGHT_EM, frenchSpacing, layoutBurnedText, textWidthEm } from "@/lib/video-generation/burned-text";
import { ffmpegHasLibass, ffmpegUsable, useBundledCjkFont } from "./helpers/synthetic-media";

interface InkBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 在纯灰画面上烧一份 ASS，每秒取一帧，返回每帧的灰度像素 */
async function burn(dir: string, ass: string, frame: { width: number; height: number; seconds: number; level: number }): Promise<Buffer[]> {
  const file = path.join(dir, "text.ass");
  const raw = path.join(dir, "frames.raw");
  writeFileSync(file, ass, "utf8");
  const level = frame.level.toString(16).padStart(2, "0");
  await runFfmpeg(
    [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", `color=c=0x${level}${level}${level}:s=${frame.width}x${frame.height}:r=2:d=${frame.seconds}`,
      /// 取每一秒的后半秒：切换的那一帧上下两条都可能在
      "-vf", `format=gray,ass=filename='${file}':fontsdir='${ensureMediaFonts().fontDir}',select='mod(n\\,2)'`,
      "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", raw,
    ],
    { timeoutMs: 60_000 },
  );
  const data = readFileSync(raw);
  const size = frame.width * frame.height;
  return Array.from({ length: data.length / size }, (_, index) => data.subarray(index * size, (index + 1) * size));
}

/** 和底色不一样的像素围成的方框 */
function inkBox(pixels: Buffer, width: number, level: number): InkBox | null {
  const box = { left: width, right: -1, top: -1, bottom: -1 };
  for (let index = 0; index < pixels.length; index++) {
    if (Math.abs(pixels[index] - level) <= 24) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    if (x < box.left) box.left = x;
    if (x > box.right) box.right = x;
    if (box.top < 0) box.top = y;
    box.bottom = y;
  }
  return box.right < 0 ? null : box;
}

function workspace(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), "burned-picture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const LINES = [
  "Order yours today, it ships from St. John's.",
  "WOW! MAMMOTH WINTER WARMTH, MADE IN WINNIPEG",
  "The handle stays cool, so grab it bare-handed.",
  frenchSpacing("Commandez dès aujourd’hui, à 49,99 $ seulement."),
  frenchSpacing("Tissé à Québec, créé près de chez vous, « fait main »."),
  frenchSpacing("Élégance Été Çà Où Ÿ Œuvre ÀÉÈÊËÎÏÔÙÛÜ"),
  "现磨咖啡豆今天下单立减十元包邮到家",
  "NORDA 户外背包，今天下单立减 20%！",
];

test("字幕烧出来在安全区里、最多两行，量宽的表没有少算", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t);
  const cues = LINES.flatMap((line) => buildDeterministicCues(line, 30).map((cue) => cue.text)).map((text, index) => ({
    index: index + 1,
    text,
    startMs: index * 1_000,
    endMs: (index + 1) * 1_000,
  }));
  const shapes = [
    { aspectRatio: "9:16", width: 1080, height: 1920, platform: null, safe: { left: 0.18, right: 0.82, top: 0.15, bottom: 0.65 }, fontSize: 88 },
    { aspectRatio: "9:16", width: 1080, height: 1920, platform: "douyin", safe: { left: 0.04, right: 0.86, top: 0.1, bottom: 0.8 }, fontSize: 88 },
    { aspectRatio: "1:1", width: 1080, height: 1080, platform: null, safe: { left: 0.06, right: 0.94, top: 0.5, bottom: 0.94 }, fontSize: 72 },
  ] as const;
  for (const { aspectRatio, width, height, platform, safe, fontSize } of shapes) {
    const ass = renderAssCaptions(cues, { aspectRatio, position: "bottom", style: "word_by_word", platform, language: "fr-CA" });
    const frames = await burn(dir, ass, { width, height, seconds: cues.length, level: 0 });
    assert.equal(frames.length, cues.length);
    frames.forEach((pixels, index) => {
      const box = inkBox(pixels, width, 0);
      const label = `${aspectRatio} ${platform ?? "通用"}「${cues[index].text}」${JSON.stringify(box)}`;
      assert.ok(box, label);
      /// 字母四周还有 6 像素的描边
      assert.ok(box.left - 6 >= width * safe.left && box.right + 6 <= width * safe.right, `左右出界：${label}`);
      assert.ok(box.top - 6 >= height * safe.top && box.bottom + 6 <= height * safe.bottom, `上下出界：${label}`);
      assert.ok(box.bottom - box.top <= fontSize * 2, `超过两行：${label}`);
      const drawn = /\{\\fs(\d+)\}/u.exec(ass.split("\n").filter((line) => line.startsWith("Dialogue:"))[index]);
      const em = Number(drawn?.[1] ?? fontSize) / FONT_LINE_HEIGHT_EM;
      const room = (width - (platform === "douyin" ? 80 + 152 : aspectRatio === "1:1" ? 160 : 195 + 195) - 13) * FONT_LINE_HEIGHT_EM / fontSize;
      const widest = Math.max(...layoutBurnedText(cues[index].text, room, 0.94).lines.map(textWidthEm));
      assert.ok(box.right - box.left <= widest * em + 2, `量宽少算了：${label}，按表 ${(widest * em).toFixed(0)}`);
    });
  }
});

test("落款：底板在安全区里、是一整块（两行交界处没有更深的一条），文字都在底板上", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t);
  const names: Array<[string, string | null]> = [
    ["Maple & Main Home Goods Co.", "Shop at mapleandmain.ca"],
    ["Établissements Québécois de Courtepointe", "Livraison gratuite dès 49,99 $"],
    ["盟信家纺", "点主页下单，三条包邮"],
    ["WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW", null],
  ];
  for (const [brandName, cta] of names) {
    const frame = { width: 1080, height: 1920 };
    const geometry = signoffGeometry({ ...frame, brandName, cta });
    const ass = renderSignoffAss({ ...frame, geometry, startSec: 0, endSec: 1 });
    const [pixels] = await burn(dir, ass, { ...frame, seconds: 1, level: 200 });
    const box = inkBox(pixels, frame.width, 200);
    const label = `「${brandName}」${JSON.stringify(box)}`;
    assert.ok(box && box.left >= 1080 * 0.18 && box.right <= 1080 * 0.82 && box.bottom <= 1920 * 0.65, label);
    /// 合成器和预览按 plateTop 摆 Logo：烧出来的底板上沿就该在那里
    assert.ok(Math.abs(box.top - geometry.plateTop) <= 3, `底板上沿 ${box.top}，版式说 ${geometry.plateTop}：${label}`);
    const counts = new Map<number, number>();
    for (const value of pixels) if (value < 176) counts.set(value, (counts.get(value) ?? 0) + 1);
    const plate = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const darker = [...counts].filter(([value]) => value < plate - 12).reduce((sum, [, count]) => sum + count, 0);
    assert.equal(darker, 0, `底板有更深的地方（${darker} 个像素）：${label}`);
  }
});

test("「AI 生成」角标：三种语言都在安全区的左上角", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t);
  for (const language of ["en-CA", "fr-CA", "zh-CN"]) {
    const ass = renderAiBadgeAss({ width: 1080, height: 1920, text: aiBadgeText({ language }) });
    const [pixels] = await burn(dir, ass, { width: 1080, height: 1920, seconds: 1, level: 200 });
    const box = inkBox(pixels, 1080, 200);
    assert.ok(box && box.left >= 1080 * 0.06 - 1 && box.top >= 1920 * 0.15, `${language} ${JSON.stringify(box)}`);
    assert.ok(box.right < 1080 * 0.45 && box.bottom < 1920 * 0.25, `${language} ${JSON.stringify(box)}`);
  }
});
