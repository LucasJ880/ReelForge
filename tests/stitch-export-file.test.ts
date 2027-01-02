/**
 * 交到客户手里的那个文件（2026-12-31）：断了一截的片段不当成片交付、没有口播的片响度也正常、
 * 声音不提前、落款出现时字幕收掉、封面是停住的商品、导出参数。真跑 ffmpeg，素材都是 lavfi 合成的。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, truncateSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { aiBadgeGeometry } from "@/lib/compliance/ai-generated-badge";
import { runFfmpeg } from "@/lib/media/ffmpeg-bin";
import { composeTimeline, stitchKeyframeArgs, StitchCompositionError } from "@/lib/media/stitch-pipeline";
import { ambientLoudnessFilter, buildAudioFilterPlan } from "@/lib/video-generation/audio-post-production";
import { signoffGeometry, signoffLogoGeometry } from "@/lib/video-generation/brand-signoff";
import { cornerLogoGeometry } from "@/lib/video-generation/corner-logo";
import type { PostProductionPlan } from "@/types/video-generation";
import { ffmpegHasLibass, ffmpegUsable, toneMeanVolumeDb, useBundledCjkFont } from "./helpers/synthetic-media";

const QUIET_FFMPEG = ["-y", "-hide_banner", "-loglevel", "error"];
const ENCODE = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-movflags", "+faststart"];

function workspace(t: TestContext, name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `${name}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const SILENT_FILM: PostProductionPlan = {
  audio: { voiceover: { enabled: false, voiceId: "default", language: "en-CA", script: "" }, bgm: { trackId: "none", volume: 0 }, nativeMusic: true },
  captions: { enabled: false, style: "plain", language: "en-CA", position: "bottom", exportSrt: false },
};

test("片段的文件断了一截：按坏片段报错，不把画面停住的半条片交出去；完整的照常出片", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t, "export-damaged");
  const intact = path.join(dir, "intact.mp4");
  await runFfmpeg(
    [...QUIET_FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=360x360:r=24:d=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", ...ENCODE, intact],
    { timeoutMs: 60_000 },
  );
  const compose = (clip: string, name: string) =>
    composeTimeline({
      clips: [{ path: clip, intendedDurationSec: 6, trimToFit: true, role: "ai_generated" }],
      aspectRatio: "1:1",
      postProduction: null,
      workDir: path.join(dir, name),
    });
  /// 断得多（画面早早停住）和断得少（缺口不到两秒，补的末帧会把帧数凑够）都要认出来
  for (const share of [0.45, 0.9]) {
    const damaged = path.join(dir, `damaged-${share}.mp4`);
    await runFfmpeg([...QUIET_FFMPEG, "-i", intact, "-c", "copy", "-movflags", "+faststart", damaged], { timeoutMs: 30_000 });
    truncateSync(damaged, Math.round(statSync(damaged).size * share));
    await assert.rejects(
      compose(damaged, `damaged-${share}`),
      (error: unknown) => error instanceof StitchCompositionError && error.code === "CLIP_UNREADABLE",
      `只剩 ${share * 100}% 的文件`,
    );
  }
  /// 文件本身完整，只是画面比声音早停了三秒：ffmpeg 不会报错，要靠数帧认出来
  const pictureStops = path.join(dir, "picture-stops.mp4");
  await runFfmpeg(
    [...QUIET_FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=360x360:r=24:d=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", ...ENCODE, pictureStops],
    { timeoutMs: 60_000 },
  );
  await assert.rejects(
    compose(pictureStops, "picture-stops"),
    (error: unknown) => error instanceof StitchCompositionError && error.code === "CLIP_UNREADABLE" && !/cut short/.test(error.message),
  );
  const whole = await compose(intact, "intact");
  assert.ok(Math.abs(whole.durationSec - 6) < 0.1);
});

test("片尾的 Logo：白色的透明底 Logo 底下是深色，字看得见；深色的 Logo 底下是白色", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t, "export-logo-plate");
  const clip = path.join(dir, "clip.mp4");
  await runFfmpeg(
    [...QUIET_FFMPEG, "-f", "lavfi", "-i", "color=c=0xc8c8c8:s=360x640:r=24:d=6", "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-t", "6", ...ENCODE, clip],
    { timeoutMs: 60_000 },
  );
  /// 一半透明、中间一块实心的标
  const endCard = async (name: string, ink: number) => {
    const mark = await sharp({ create: { width: 60, height: 60, channels: 4, background: { r: ink, g: ink, b: ink, alpha: 1 } } }).png().toBuffer();
    const signoffLogoPath = path.join(dir, `${name}.png`);
    await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: mark, left: 70, top: 20 }])
      .png()
      .toFile(signoffLogoPath);
    const film = await composeTimeline({
      clips: [{ path: clip, intendedDurationSec: 6, trimToFit: true, role: "ai_generated" }],
      aspectRatio: "9:16",
      postProduction: { ...SILENT_FILM, signoff: { enabled: true, brandName: "Norda", logo: true } },
      signoffLogoPath,
      workDir: path.join(dir, name),
    });
    const frame = path.join(dir, `${name}-end.png`);
    await runFfmpeg([...QUIET_FFMPEG, "-ss", "5.6", "-i", film.videoPath, "-frames:v", "1", frame], { timeoutMs: 30_000 });
    const { width, height } = await sharp(frame).metadata();
    const geometry = signoffLogoGeometry({ width, height, text: signoffGeometry({ width, height, brandName: "Norda" }) });
    const centreY = Math.round(geometry.bottomY - geometry.pad - geometry.maxHeight / 2);
    const level = async (x: number) =>
      (await sharp(frame).extract({ left: x, top: centreY, width: 2, height: 2 }).greyscale().raw().toBuffer())[0]!;
    return { mark: await level(geometry.centreX - 1), plate: await level(Math.round(geometry.centreX - geometry.maxHeight * 0.8)) };
  };
  const white = await endCard("white", 255);
  assert.ok(white.mark > 220 && white.plate < 120, `白标 ${white.mark}，底板 ${white.plate}`);
  const black = await endCard("black", 0);
  assert.ok(black.mark < 40 && black.plate > 220, `黑标 ${black.mark}，底板 ${black.plate}`);
});

test("没有口播的片：环境声整体抬到 / 压到正常响度，不冒尖；只有底噪或空音轨就不抬", async (t) => {
  /// 量出来的响度 → 抬多少（最多 24 dB），低于 -50 LUFS 不动
  assert.match(ambientLoudnessFilter(-28, "[acat]")!.filterComplex, /^\[acat\]volume=12dB,alimiter=limit=0\.841:level=0\[aout\]$/);
  assert.match(ambientLoudnessFilter(-9.5, "[acat]")!.filterComplex, /volume=-6\.5dB/);
  assert.match(ambientLoudnessFilter(-49, "[acat]")!.filterComplex, /volume=24dB/);
  assert.equal(ambientLoudnessFilter(-50.1, "[acat]"), null);
  assert.equal(ambientLoudnessFilter(Number.NEGATIVE_INFINITY, "[acat]"), null);

  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t, "export-loudness");
  const loudnessOf = async (file: string) => {
    const { stderr } = await runFfmpeg(["-hide_banner", "-nostats", "-i", file, "-vn", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], { timeoutMs: 30_000 });
    const read = (pattern: RegExp) => Number(pattern.exec(stderr)?.[1]);
    return { lufs: read(/\bI:\s+(-?[\d.]+) LUFS/u), peak: read(/Peak:\s+(-?[\d.]+|-inf) dBFS/u) };
  };
  const delivered = async (name: string, source: string, gainDb: number) => {
    const clip = path.join(dir, `${name}.mp4`);
    await runFfmpeg(
      [...QUIET_FFMPEG, "-f", "lavfi", "-i", "color=black:s=360x360:r=24:d=3", "-f", "lavfi", "-i", source, "-af", `volume=${gainDb}dB`, "-t", "3", ...ENCODE, clip],
      { timeoutMs: 60_000 },
    );
    const film = await composeTimeline({
      clips: [{ path: clip, intendedDurationSec: 3, trimToFit: true, role: "ai_generated" }],
      aspectRatio: "1:1",
      postProduction: SILENT_FILM,
      workDir: path.join(dir, name),
    });
    return { before: await loudnessOf(clip), after: await loudnessOf(film.videoPath) };
  };
  const quiet = await delivered("quiet", "sine=frequency=1000:duration=3", -14);
  assert.ok(quiet.before.lufs < -30, `素材 ${quiet.before.lufs} LUFS`);
  assert.ok(Math.abs(quiet.after.lufs + 16) <= 1, `轻的应抬到 -16，实际 ${quiet.after.lufs} LUFS`);
  const loud = await delivered("loud", "sine=frequency=1000:duration=3", 18);
  assert.ok(loud.before.lufs > -6 && Math.abs(loud.after.lufs + 16) <= 1, `响的应压到 -16：${loud.before.lufs} → ${loud.after.lufs} LUFS`);
  assert.ok(loud.after.peak <= -1, `峰值 ${loud.after.peak} dBTP`);
  const hiss = await delivered("hiss", "anoisesrc=color=white:amplitude=0.001:duration=3", 0);
  assert.ok(hiss.before.lufs < -50, `底噪 ${hiss.before.lufs} LUFS`);
  assert.ok(Math.abs(hiss.after.lufs - hiss.before.lufs) <= 1, `底噪不该抬：${hiss.before.lufs} → ${hiss.after.lufs} LUFS`);
});

test("有台词、音轨却是静音的片：按没有人声报错，不交一条没人说话的片；说得很轻的照常出片、抬到正常响度", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = workspace(t, "export-silent-voice");
  const spoken: PostProductionPlan = {
    ...SILENT_FILM,
    audio: { ...SILENT_FILM.audio, voiceover: { ...SILENT_FILM.audio.voiceover, enabled: true, script: "Order yours today." } },
  };
  const compose = async (name: string, source: string, postProduction = spoken) => {
    const clip = path.join(dir, `${name}.mp4`);
    await runFfmpeg(
      [...QUIET_FFMPEG, "-f", "lavfi", "-i", "color=black:s=360x360:r=24:d=3", "-f", "lavfi", "-i", source, "-t", "3", ...ENCODE, clip],
      { timeoutMs: 60_000 },
    );
    return composeTimeline({
      clips: [{ path: clip, intendedDurationSec: 3, trimToFit: true, role: "ai_generated" }],
      aspectRatio: "1:1",
      postProduction,
      workDir: path.join(dir, name),
    });
  };
  const silence = "anullsrc=channel_layout=stereo:sample_rate=44100";
  for (const [name, source] of [["empty", silence], ["hiss", "anoisesrc=color=white:amplitude=0.001:duration=3"]] as const) {
    await assert.rejects(
      compose(name, source),
      (error: unknown) => error instanceof StitchCompositionError && error.code === "VOICEOVER_TRACK_MISSING",
      name,
    );
  }
  /// 本来就没有台词的片，静音是正常的
  await compose("no-lines", silence, { ...spoken, audio: { ...spoken.audio, voiceover: { ...spoken.audio.voiceover, script: "" } } });
  const quiet = await compose("quiet", "sine=frequency=440:duration=3,volume=-22dB");
  const level = await toneMeanVolumeDb(quiet.videoPath, 440, { fromSec: 0.5, durationSec: 2 });
  assert.ok(level !== null && level > -22, `素材约 -43 dB，成片 ${level} dB`);
});

test("曲库的配乐在片尾收住，不突然断掉", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const out = path.join(workspace(t, "export-music-end"), "music.wav");
  const plan = buildAudioFilterPlan({ bgmVolume: 0.3, hasNativeAudio: false, bgmInputIndex: 0, durationSec: 6 });
  await runFfmpeg(
    [...QUIET_FFMPEG, "-f", "lavfi", "-i", "sine=frequency=440", "-filter_complex", plan.filterComplex, "-map", plan.outputLabel!, "-t", "6", out],
    { timeoutMs: 30_000 },
  );
  const level = (fromSec: number) => toneMeanVolumeDb(out, 440, { fromSec, durationSec: 0.1 });
  const [playing, ending] = [await level(4.5), await level(5.88)];
  assert.ok(playing !== null && ending !== null && ending < playing - 12, `中间 ${playing} dB，最后 ${ending} dB`);
});

/** ASS / SRT 的时间 → 毫秒 */
const clockMs = (stamp: string) => {
  const [hours, minutes, seconds] = stamp.replace(",", ".").split(":").map(Number);
  return Math.round((hours * 3_600 + minutes * 60 + seconds) * 1_000);
};
const dialoguesIn = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("Dialogue:"))
    .map((line) => {
      const [, start, end, ...rest] = line.split(",");
      return { startMs: clockMs(start), endMs: clockMs(end), text: rest.slice(6).join(",") };
    });

test("一条完整的导演线路成片：落款等台词说完、字幕让位、声音对得上、封面干净、导出参数", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t, "export-film");
  /// 前 4 秒红、后 3 秒绿（收尾的商品镜头）；音轨比画面晚 0.5 秒开始
  const clip = path.join(dir, "clip.mp4");
  await runFfmpeg(
    [
      ...QUIET_FFMPEG,
      "-f", "lavfi", "-i", "color=red:s=360x640:r=24:d=4",
      "-f", "lavfi", "-i", "color=green:s=360x640:r=24:d=3",
      "-itsoffset", "0.5", "-f", "lavfi", "-i", "sine=frequency=440:duration=6.5",
      "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-map", "2:a",
      ...ENCODE, clip,
    ],
    { timeoutMs: 60_000 },
  );
  const line = (text: string, startMs: number, wordMs: number) =>
    text.split(" ").map((word, index) => ({ text: word, startMs: startMs + index * wordMs, endMs: startMs + (index + 1) * wordMs }));
  const script = "Cold hands every winter?\nIt’s only 49.99 $ today.";
  const workDir = path.join(dir, "work");
  const film = await composeTimeline({
    clips: [{ path: clip, intendedDurationSec: 7, trimToFit: true, role: "ai_generated" }],
    aspectRatio: "9:16",
    postProduction: {
      ...SILENT_FILM,
      audio: { ...SILENT_FILM.audio, voiceover: { ...SILENT_FILM.audio.voiceover, enabled: true, script } },
      captions: { ...SILENT_FILM.captions, enabled: true, style: "word_by_word", exportSrt: true },
      signoff: { enabled: true, brandName: "Maple & Main", cta: "Shop online" },
    },
    /// 识别器听到的全是别的话：字幕要落回镜头脚本的时间
    transcribeSpeech: async () => [{ text: "merci", startMs: 0, endMs: 500 }],
    scriptSpeechWords: [...line("Cold hands every winter?", 200, 400), ...line("It’s only 49.99 $ today.", 4_000, 280)],
    extractThumbnail: true,
    workDir,
  });
  assert.equal(film.captionSource, "script");

  /// 落款平时在 4.8 秒出现；最后一句说到 5.4 秒，等它说完。烧进画面的字幕这时收掉，字幕文件照原来的时间
  const [card] = dialoguesIn(path.join(workDir, "brand-signoff.ass"));
  const burned = dialoguesIn(path.join(workDir, "captions.ass"));
  assert.ok(Math.abs(card.startMs - 5_400) <= 20, `落款 ${card.startMs}ms 出现`);
  assert.ok(burned.every((cue) => cue.endMs <= card.startMs), JSON.stringify(burned));
  assert.match(burned.at(-1)!.text, /It's only\\N49\.99 \$ today\.|It's only 49\.99 \$ today\./u);
  const srt = readFileSync(film.srtPath!, "utf8");
  assert.match(srt, /It’s only 49\.99 \$ today\./u);
  assert.ok(clockMs([...srt.matchAll(/--> ([\d:,]+)/gu)].at(-1)![1]) > card.startMs + 300, "字幕文件不因为落款截短");

  /// 声音：前 0.5 秒是静音，之后才有声。以前整条声音会提前半秒，对不上口型
  const level = (fromSec: number) => toneMeanVolumeDb(film.videoPath, 440, { fromSec, durationSec: 0.3 });
  const [before, after] = [await level(0.05), await level(0.8)];
  assert.ok(before !== null && after !== null && before < after - 20, `开头 ${before} dB，0.8 秒处 ${after} dB`);

  /// 封面：取自原片结尾的商品镜头（绿），上面没有字幕、落款
  const { channels } = await sharp(film.thumbnailPath!).stats();
  assert.ok(channels[1].mean > 100 && channels[0].max < 60, `封面不是干净的结尾画面：${JSON.stringify(channels.map(({ mean, max }) => ({ mean, max })))}`);

  /// 导出参数：48k 声音、BT.709 标记、关键帧最多隔两秒
  const { stderr } = await runFfmpeg(["-hide_banner", "-skip_frame", "nokey", "-i", film.videoPath, "-map", "0:v", "-fps_mode", "passthrough", "-f", "null", "-"], { timeoutMs: 30_000 });
  assert.match(stderr, /Audio: aac[^\n]*48000 Hz/u);
  assert.match(stderr, /Video: h264[^\n]*bt709/u);
  const keyframes = Number([...stderr.matchAll(/frame=\s*(\d+)/gu)].at(-1)?.[1]);
  assert.ok(keyframes >= 4, `7 秒的片只有 ${keyframes} 个关键帧`);
  assert.deepEqual([stitchKeyframeArgs("24"), stitchKeyframeArgs("30000/1001")], [["-g", "48"], ["-g", "60"]]);
});

test("字幕在顶上：排在「AI 生成」角标和右上 Logo 下面，落款出来时照常放完；字幕在底部：让给落款，来不及看的那句放进落款", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const dir = workspace(t, "export-caption-positions");
  const clip = path.join(dir, "clip.mp4");
  await runFfmpeg(
    [...QUIET_FFMPEG, "-f", "lavfi", "-i", "color=black:s=360x640:r=24:d=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", ...ENCODE, clip],
    { timeoutMs: 30_000 },
  );
  /// 竖着的 Logo（宽是高的一半）：挂在角上和方形的一样高，不再往下占
  const cornerLogoAspect = 0.5;
  const compose = async (position: "top" | "bottom") => {
    const workDir = path.join(dir, position);
    await composeTimeline({
      clips: [{ path: clip, intendedDurationSec: 6, trimToFit: true, role: "ai_generated" }],
      aspectRatio: "9:16",
      postProduction: {
        audio: { ...SILENT_FILM.audio, voiceover: { ...SILENT_FILM.audio.voiceover, enabled: true, script: "Warm feet all day.\nOrder yours today." } },
        captions: { ...SILENT_FILM.captions, enabled: true, position },
        aiLabel: true,
        cornerLogo: true,
        signoff: { enabled: true, brandName: "Maple & Main" },
      },
      /// 最后一句 4.0–5.2 秒；落款等不到它说完，4.8 秒就得出来
      scriptSpeechWords: [
        ["Warm", 300], ["feet", 700], ["all", 1_100], ["day.", 1_500],
        ["Order", 4_000], ["yours", 4_400], ["today.", 4_800],
      ].map(([text, startMs]) => ({ text: String(text), startMs: Number(startMs), endMs: Number(startMs) + 400 })),
      cornerLogoAspect,
      workDir,
    });
    const captions = path.join(workDir, "captions.ass");
    const style = readFileSync(captions, "utf8").split("\n").find((line) => line.startsWith("Style: Captions,"))!;
    const [card] = dialoguesIn(path.join(workDir, "brand-signoff.ass"));
    assert.ok(Math.abs(card.startMs - 4_800) <= 20, `落款 ${card.startMs}ms 出现`);
    return { card, last: dialoguesIn(captions).at(-1)!, marginV: Number(style.split(",")[21]) };
  };

  const top = await compose("top");
  const frame = { width: 1080, height: 1920 };
  const badge = aiBadgeGeometry({ ...frame, text: "AI-generated" });
  const logo = cornerLogoGeometry(frame.width, frame.height, "top-right", cornerLogoAspect);
  assert.equal(logo.logoHeight, cornerLogoGeometry(frame.width, frame.height).logoHeight);
  assert.ok(top.marginV > badge.y + badge.fontSize + badge.padding, `字幕从 ${top.marginV} 开始，角标到 ${badge.y + badge.fontSize + badge.padding}`);
  assert.ok(top.marginV > logo.y + logo.logoHeight, `字幕从 ${top.marginV} 开始，Logo 到 ${logo.y + logo.logoHeight}`);
  assert.ok(top.last.endMs >= 5_200, `最后一条字幕 ${top.last.endMs}ms 就没了`);
  assert.doesNotMatch(top.card.text, /Order yours/u, "画面顶上还放着，落款里不重复");

  const bottom = await compose("bottom");
  assert.equal(bottom.last.endMs, bottom.card.startMs);
  assert.match(bottom.card.text, /Maple & Main.*Order yours today\.$/u);
});
