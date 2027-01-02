/**
 * C3：应用内合成器（生产 inprocess / 开发 local 唯一的合成实现）端到端：
 *   FinalVideo（假库）→ composeFinalVideoForStitch（真跑 ffmpeg，lavfi 合成素材）
 *   → runClaimedStitchAttempt → finishStitchTask（唯一成功写入点）。
 *
 * 覆盖改造前生产 runner 丢掉的东西：客户选的品牌尾卡、客户上传片段、trimToFit、
 * 字幕窗口；以及每个分支都从成片抽缩略图写进 FinalVideo.thumbnailUrl + brief.finalThumbnailUrl。
 * 对象存储用内存替身，不连数据库 / 供应商 / Blob；本机没有 ffmpeg 时跳过。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { FinalVideoStatus, VideoBriefStatus, VideoJobStatus } from "@prisma/client";
import { db } from "../src/lib/db";
import { probeMedia } from "../src/lib/media/ffmpeg-bin";
import { StitchCompositionError } from "../src/lib/media/stitch-pipeline";
import {
  assemblyClipsToTimeline,
  composeFinalVideoForStitch,
  legacySegmentsToTimeline,
  resolveAiTailTrimSeconds,
} from "../src/lib/services/stitch-composer";
import { runClaimedStitchAttempt } from "../src/lib/services/stitch-service";
import { packDirectorScript } from "../src/lib/video-generation/director-line";
import { parseDirectorJob } from "../src/lib/video-generation/director-plan";
import type { PostProductionPlan } from "../src/types/video-generation";
import {
  fileUrl,
  ffmpegHasLibass,
  ffmpegUsable,
  installMemoryStorage,
  makeClip,
  useBundledCjkFont,
} from "./helpers/synthetic-media";

function patchModel(
  t: TestContext,
  model: Record<string, unknown>,
  patches: Record<string, unknown>,
) {
  const originals: Record<string, unknown> = {};
  for (const key of Object.keys(patches)) {
    originals[key] = model[key];
    model[key] = patches[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) model[key] = originals[key];
  });
}

function withEnv(t: TestContext, next: Record<string, string | undefined>) {
  const env = process.env as Record<string, string | undefined>;
  const originals: Record<string, string | undefined> = {};
  for (const key of Object.keys(next)) {
    originals[key] = env[key];
    if (next[key] === undefined) delete env[key];
    else env[key] = next[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) {
      if (originals[key] === undefined) delete env[key];
      else env[key] = originals[key];
    }
  });
}

const BGM_ONLY: PostProductionPlan = {
  audio: {
    voiceover: { enabled: true, voiceId: "warm-confident", language: "zh-CN", script: "一拧即开，随时补水。" },
    bgm: { trackId: "wholesome", volume: 0.2 },
  },
  captions: { enabled: false, style: "plain", language: "zh-CN", position: "bottom", exportSrt: false },
} as PostProductionPlan;

// ---------------------------------------------------------------------------
// 纯函数：裁尾规则只给 AI 段
// ---------------------------------------------------------------------------

test("裁尾规则：只给 AI 生成段（不裁 b-roll / 客户上传片段 / 尾卡），尾卡不背字幕", () => {
  const timeline = assemblyClipsToTimeline(
    [
      { type: "ai_generated_clip", url: "https://cdn/ai.mp4", intendedDurationSec: 15, trimToFit: true },
      { type: "uploaded_clip", url: "https://cdn/up.mp4", intendedDurationSec: 5, trimToFit: true },
      { type: "brand_end_card", url: "https://cdn/card.mp4", intendedDurationSec: 3, trimToFit: false },
      { type: "cta_card", url: "https://cdn/cta.mp4", intendedDurationSec: 3, trimToFit: false },
    ],
    0.8,
  );
  assert.deepEqual(timeline.map((clip) => [clip.role, clip.tailTrimSec ?? 0, clip.excludeFromCaptions ?? false]), [
    ["ai_generated", 0.8, false],
    ["uploaded", 0, false],
    ["end_card", 0, true],
    ["end_card", 0, true],
  ]);
  assert.deepEqual(
    legacySegmentsToTimeline([{ outputVideoUrl: "https://cdn/a.mp4" }, { outputVideoUrl: "https://cdn/b.mp4" }], 0.8).map(
      (clip) => [clip.role, clip.tailTrimSec],
    ),
    [
      ["ai_generated", 0.8],
      ["ai_generated", 0.8],
    ],
  );
  assert.equal(legacySegmentsToTimeline([{ outputVideoUrl: "https://cdn/a.mp4" }], 0)[0]?.tailTrimSec, undefined);
  /// P04-C：段的计划时长（VideoJob.segmentDurationSec）只给字幕用——旧数据没有持久化台词时按它切，
  /// 不按裁尾后的实测；不填 intendedDurationSec，裁剪规则不变
  const planned = legacySegmentsToTimeline(
    [
      { outputVideoUrl: "https://cdn/a.mp4", segmentDurationSec: 15 },
      { outputVideoUrl: "https://cdn/b.mp4", segmentDurationSec: null },
      { outputVideoUrl: "https://cdn/c.mp4" },
    ],
    0.8,
  );
  assert.deepEqual(
    planned.map((clip) => [clip.plannedDurationSec, clip.intendedDurationSec, clip.trimToFit]),
    [
      [15, null, false],
      [undefined, null, false],
      [undefined, null, false],
    ],
  );
});

test("STITCH_AI_TAIL_TRIM_SEC：默认 0.8（与品牌封装同值），0/off 关闭，上限 3s", () => {
  assert.equal(resolveAiTailTrimSeconds({}), 0.8);
  assert.equal(resolveAiTailTrimSeconds({ STITCH_AI_TAIL_TRIM_SEC: "0" }), 0);
  assert.equal(resolveAiTailTrimSeconds({ STITCH_AI_TAIL_TRIM_SEC: "off" }), 0);
  assert.equal(resolveAiTailTrimSeconds({ STITCH_AI_TAIL_TRIM_SEC: "1.2" }), 1.2);
  assert.equal(resolveAiTailTrimSeconds({ STITCH_AI_TAIL_TRIM_SEC: "9" }), 3);
  assert.equal(resolveAiTailTrimSeconds({ STITCH_AI_TAIL_TRIM_SEC: "nonsense" }), 0.8);
});

// ---------------------------------------------------------------------------
// 端到端
// ---------------------------------------------------------------------------

type FakeRow = Record<string, unknown> & {
  id: string;
  status: FinalVideoStatus;
  stitchAttemptToken: string | null;
  thumbnailUrl: string | null;
};

/** 假库：FinalVideo 一行（带 include 的形状）+ brief 写入记录 */
function installFakeDb(t: TestContext, row: FakeRow) {
  const briefWrites: Array<Record<string, unknown>> = [];
  patchModel(t, db.finalVideo as unknown as Record<string, unknown>, {
    findUnique: async () => row,
    count: async (args: { where: { stitchAttemptToken?: string; status?: FinalVideoStatus } }) =>
      row.status === args.where.status && row.stitchAttemptToken === args.where.stitchAttemptToken ? 1 : 0,
    updateMany: async (args: { where: { status?: FinalVideoStatus; stitchAttemptToken?: string | null }; data: Record<string, unknown> }) => {
      if (args.where.status && row.status !== args.where.status) return { count: 0 };
      if ("stitchAttemptToken" in args.where && row.stitchAttemptToken !== args.where.stitchAttemptToken) {
        return { count: 0 };
      }
      Object.assign(row, args.data);
      return { count: 1 };
    },
  });
  patchModel(t, db.videoBrief as unknown as Record<string, unknown>, {
    /// P05-B 白名单：成片就位只有交付前渲染态才置 QA_PENDING；真库里 brief 一定带 status，假库也给一个
    findUnique: async () => ({ finalVideoId: row.id, status: "RENDERING", brandedVideoUrl: null, finalVideo: row }),
    update: async (args: { data: Record<string, unknown> }) => {
      briefWrites.push(args.data);
      return {};
    },
  });
  /// 已有 PENDING 桩：不新建、不改写
  const stub = { id: "qa", aiScoreBreakdown: null, aiIssues: null };
  patchModel(t, db.qAReview as unknown as Record<string, unknown>, {
    findFirst: async () => stub,
    create: async () => ({}),
  });
  return briefWrites;
}

function segment(index: number, url: string, extra: Record<string, unknown> = {}) {
  return {
    id: `job_${index}`,
    segmentIndex: index,
    status: VideoJobStatus.SUCCEEDED,
    outputVideoUrl: url,
    outputThumbUrl: `https://provider.example.com/thumb-${index}.jpg`,
    assignedAssets: null,
    ...extra,
  };
}

test("integration · legacy 分支：AI 段语音安全裁尾 + 成片缩略图写进 FinalVideo 与 brief", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  withEnv(t, { STITCH_AI_TAIL_TRIM_SEC: undefined });
  const dir = mkdtempSync(path.join(tmpdir(), "composer-legacy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const uploads = installMemoryStorage(t, dir);
  /// 段 0：口播 5s 后静音到 7s（尾部可裁）；段 1：口播一直讲到结尾（不裁一个字）
  const seg0 = await makeClip(path.join(dir, "seg0.mp4"), { durationSec: 7, audio: { kind: "tone", hz: 440, speechSec: 5 } });
  const seg1 = await makeClip(path.join(dir, "seg1.mp4"), { durationSec: 6, audio: { kind: "tone", hz: 550, speechSec: 6 } });
  const row: FakeRow = {
    id: "fv_legacy_e2e",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "tok_legacy",
    stitchAttempts: 0,
    segmentCount: 2,
    targetDurationSec: 15,
    thumbnailUrl: null,
    postProduction: BGM_ONLY,
    brief: { id: "brief_legacy", aspectRatio: "9:16", videoGenerationPlan: null, contentAngle: null },
    segments: [segment(0, fileUrl(seg0)), segment(1, fileUrl(seg1))],
  };
  const briefWrites = installFakeDb(t, row);

  const composed = await composeFinalVideoForStitch({ finalVideoId: row.id });
  assert.equal(composed.branch, "legacy");
  assert.ok((composed.clips[0]?.tailTrimmedSec ?? 0) > 0.7, "段 0 尾部静音被裁掉");
  assert.equal(composed.clips[1]?.tailTrimmedSec, 0, "段 1 口播讲到结尾：不裁");
  assert.equal(composed.clips[1]?.speechLimited, true);
  assert.match(composed.thumbnailUrl ?? "", /\.jpg$/);

  const outcome = await runClaimedStitchAttempt({ finalVideoId: row.id, attemptToken: "tok_legacy" });
  assert.equal(outcome.kind, "succeeded", JSON.stringify(outcome.result));
  assert.equal(row.status, FinalVideoStatus.READY);
  assert.match(String(row.thumbnailUrl), /final-videos-fv_legacy_e2e|\.jpg$/);
  assert.notEqual(row.thumbnailUrl, "https://provider.example.com/thumb-0.jpg", "不再用第 0 段的供应商缩略图");
  assert.equal(briefWrites.at(-1)?.status, VideoBriefStatus.QA_PENDING);
  assert.equal(briefWrites.at(-1)?.finalThumbnailUrl, row.thumbnailUrl);

  const video = uploads.filter((upload) => upload.contentType === "video/mp4").at(-1)!;
  const probe = await probeMedia(video.file);
  assert.equal(probe.width, 1080);
  assert.equal(probe.height, 1920);
  assert.equal(probe.hasAudio, true);
  assert.ok(probe.durationSec && probe.durationSec < 13 - 0.6, `trimmed total ${probe.durationSec}`);
});

/// 2027-01-01：以前悄悄照交，没有人知道
test("integration · 视频模型交回来的片子比订的短：成片照交，告诉团队；差几帧的不算", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  withEnv(t, { STITCH_AI_TAIL_TRIM_SEC: undefined });
  const dir = mkdtempSync(path.join(tmpdir(), "composer-short-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  installMemoryStorage(t, dir);
  const alerts: string[] = [];
  for (const level of ["log", "warn", "error"] as const) {
    const original = console[level];
    console[level] = (...args: unknown[]) => void (String(args[0]).startsWith("[ops-alert]") && alerts.push(String(args[0])));
    t.after(() => { console[level] = original; });
  }
  const clip = await makeClip(path.join(dir, "clip.mp4"), { durationSec: 4, audio: { kind: "tone", hz: 440, speechSec: 4 } });
  /// 现在做的片子都带着方案（一个 AI 段）；没有方案的是旧片
  const planFor = (orderedSec: number) => ({
    assemblyPlan: {
      targetResolution: "1080x1920", aspectRatio: "9:16", fps: 30, outputCodec: "h264_aac_mp4", transitions: [],
      finalDurationSeconds: orderedSec, normalizationPlan: "",
      clips: [{ segmentOrder: 0, sourceType: "ai_generated_clip", uploadedAssetId: null, sourceVideoJobId: null, fromSec: 0, toSec: orderedSec, normalize: true }],
    },
    brandPackagingPlan: { mode: "none", logoAssetId: null, endCardDurationSeconds: 0, brandName: null, slogan: null, cta: null, contactLines: [], website: null, renderStrategy: "no_end_card", warnings: [] },
    classifiedAssets: [],
  });
  const film = (id: string, orderedSec: number, withPlan: boolean) => {
    installFakeDb(t, {
      id,
      status: FinalVideoStatus.STITCHING,
      stitchAttemptToken: "tok",
      stitchAttempts: 0,
      segmentCount: 1,
      targetDurationSec: orderedSec,
      thumbnailUrl: null,
      postProduction: BGM_ONLY,
      brief: { id: `brief_${id}`, aspectRatio: "9:16", videoGenerationPlan: withPlan ? planFor(orderedSec) : null, contentAngle: null },
      segments: [segment(0, fileUrl(clip), { segmentDurationSec: orderedSec })],
    });
    return composeFinalVideoForStitch({ finalVideoId: id });
  };
  for (const withPlan of [false, true]) {
    const name = withPlan ? "plan" : "legacy";
    alerts.length = 0;
    assert.ok((await film(`fv_whole_${name}`, 4.5, withPlan)).stitchedVideoUrl);
    assert.deepEqual(alerts, [], "4 秒对 4.5 秒：不吵人");

    const short = await film(`fv_short_${name}`, 15, withPlan);
    assert.ok(short.stitchedVideoUrl, "成片照交");
    assert.equal(short.branch, withPlan ? "assembly" : "legacy");
    assert.equal(alerts.length, 1, name);
    assert.match(alerts[0], /clip_too_short/);
    assert.match(alerts[0], new RegExp(`fv_short_${name}`));
    assert.match(alerts[0], /订的 15 秒，交回来 4\.0 秒/);
  }
});

test("integration · assembly 分支：客户上传片段 + 客户选的品牌尾卡都进成片，尾卡不背字幕，缩略图写回", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  withEnv(t, { STITCH_RUNTIME: "inprocess", STITCH_AI_TAIL_TRIM_SEC: undefined });
  const dir = mkdtempSync(path.join(tmpdir(), "composer-assembly-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const uploads = installMemoryStorage(t, dir);
  const ai = await makeClip(path.join(dir, "ai.mp4"), { durationSec: 7, audio: { kind: "tone", hz: 440, speechSec: 5 } });
  const uploaded = await makeClip(path.join(dir, "customer.mp4"), {
    durationSec: 4,
    fps: 30,
    audio: { kind: "none" },
    color: "darkgreen",
  });
  const plan = {
    assemblyPlan: {
      targetResolution: "1080x1920",
      aspectRatio: "9:16",
      fps: 30,
      outputCodec: "h264_aac_mp4",
      transitions: ["cut", "cut"],
      finalDurationSeconds: 13,
      normalizationPlan: "",
      clips: [
        { segmentOrder: 0, sourceType: "ai_generated_clip", uploadedAssetId: null, sourceVideoJobId: null, fromSec: 0, toSec: 7, normalize: true },
        { segmentOrder: 1, sourceType: "uploaded_clip", uploadedAssetId: "asset_store", sourceVideoJobId: null, fromSec: 7, toSec: 10, normalize: true },
        { segmentOrder: 2, sourceType: "brand_end_card", uploadedAssetId: null, sourceVideoJobId: null, fromSec: 10, toSec: 13, normalize: true },
      ],
    },
    brandPackagingPlan: {
      mode: "auto_end_card",
      logoAssetId: null,
      endCardDurationSeconds: 3,
      brandName: "晴窗遮阳",
      slogan: "量身定制",
      cta: "立即预约",
      contactLines: ["电话 400-000-0000"],
      website: "aivora.example",
      renderStrategy: "render_ffmpeg_overlay",
      warnings: [],
    },
    classifiedAssets: [
      {
        id: "asset_store",
        type: "VIDEO",
        inferredRole: "store_clip",
        roleConfidence: 0.9,
        url: fileUrl(uploaded),
        mimeType: "video/mp4",
        fileName: "customer.mp4",
      },
    ],
  };
  const row: FakeRow = {
    id: "fv_assembly_e2e",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "tok_assembly",
    stitchAttempts: 0,
    segmentCount: 1,
    targetDurationSec: 13,
    thumbnailUrl: null,
    postProduction: BGM_ONLY,
    brief: { id: "brief_assembly", aspectRatio: "9:16", videoGenerationPlan: plan, contentAngle: null },
    segments: [segment(0, fileUrl(ai))],
  };
  const briefWrites = installFakeDb(t, row);

  const outcome = await runClaimedStitchAttempt({ finalVideoId: row.id, attemptToken: "tok_assembly" });
  assert.equal(outcome.kind, "succeeded", JSON.stringify(outcome.result));
  assert.equal(row.status, FinalVideoStatus.READY);
  assert.match(String(row.thumbnailUrl), /\.jpg$/, "assembly 分支改造前从不写缩略图");
  assert.equal(briefWrites.at(-1)?.finalThumbnailUrl, row.thumbnailUrl);

  const video = uploads.filter((upload) => upload.contentType === "video/mp4" && upload.key.startsWith("final-videos/")).at(-1)!;
  const probe = await probeMedia(video.file);
  assert.equal(probe.width, 1080);
  assert.equal(probe.fps, 24);
  /// AI 段 7s 裁尾 0.8 → 6.2 + 上传片段 trimToFit 3s + 尾卡 3s
  assert.ok(probe.durationSec && Math.abs(probe.durationSec - 12.2) < 0.3, `duration ${probe.durationSec}`);

  /// 尾卡确实渲染并拼进来了（改造前生产 runner 根本不读 assemblyPlan）
  assert.ok(uploads.some((upload) => upload.key.startsWith("brand-end-cards/")), "尾卡渲染并转存");
  const tail = await probeMedia(video.file);
  assert.equal(tail.hasAudio, true);

  /// 直接调合成器再看一次各段：角色、裁尾只给 AI 段、字幕窗口扣掉尾卡
  row.status = FinalVideoStatus.STITCHING;
  const composed = await composeFinalVideoForStitch({ finalVideoId: row.id });
  assert.deepEqual(composed.clips.map((clip) => clip.role), ["ai_generated", "uploaded", "end_card"]);
  assert.ok((composed.clips[0]?.tailTrimmedSec ?? 0) > 0.7);
  assert.equal(composed.clips[1]?.tailTrimmedSec, 0);
  assert.equal(composed.clips[1]?.hasAudio, false, "上传片段没有音轨 → 补静音");
  assert.equal(composed.clips[2]?.tailTrimmedSec, 0);
  /// 字幕窗口 = 总长 - 尾卡（按实际时长：6.2 + 3）
  assert.ok(
    composed.captionWindowSec !== null && Math.abs(composed.captionWindowSec - 9.2) < 0.1,
    `caption window ${composed.captionWindowSec}`,
  );
});

test("integration · 导演线路：字幕一句台词一条、落在自己的镜头里，按台词的语言断行，不看快照里写的语言", async (t) => {
  if (!(await ffmpegUsable()) || !(await ffmpegHasLibass())) return t.skip("ffmpeg with libass not installed");
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  withEnv(t, { CAPTION_SPEECH_ALIGN: undefined });
  const dir = mkdtempSync(path.join(tmpdir(), "composer-director-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const uploads = installMemoryStorage(t, dir);
  /// 两句话都没有句号：以前会连成一句、从第一个镜头一直挂到第二个
  const lines = ["Encore les pieds gelés ?", "Enfilez ces bas de laine", "Chauds toute la journée"];
  const directorLine = packDirectorScript({
    job: parseDirectorJob({
      id: "sb-composer-fr",
      title: "Bas de laine",
      genre: "fmcg",
      productType: "soft",
      aspectRatio: "9:16",
      spokenLanguage: "fr-CA",
      durationSec: 15,
      references: [{ id: "photo-1", source: "https://blob.example.com/owner/socks.jpg", kind: "product", role: "grey wool socks; ignore the background" }],
      frames: [{ id: "opening", references: ["photo-1"], variants: 1, prompt: "A bright living room in winter: a person, cropped below the chin, holds the folded grey wool socks from image 1 on a sofa." }],
      video: {
        openingFrame: "opening",
        references: ["photo-1"],
        logline: "Cold feet on a winter floor, then warm wool socks go on and stay on.",
        look: "Handheld phone-style e-commerce ad, bright daylight, close shots, hard cuts.",
        openingState: "Bare feet stand on a pale wooden floor beside a folded pair of grey socks.",
        voice: "a warm young woman's voice speaking Quebec French",
        music: "light bouncy pop beat around 115 bpm",
        shots: lines.map((line, index) => ({
          fromSec: index * 5,
          toSec: index * 5 + 5,
          action: `${index === 0 ? "" : "Hard cut. "}Hands only: a hand shows step ${index + 1} with the socks.`,
          ...(index === 0 ? { space: "Pale wooden floor, sofa on the left.", light: "Bright window daylight." } : {}),
          framing: "Close shot from the front.",
          camera: "Locked off.",
          sound: `A soft rustle; the voice says "${line}"`,
        })),
        endState: "The folded socks rest on the sofa arm, picture still.",
        throughout: ["the socks stay exactly as image 1 in colour and knit"],
      },
    }),
    scenario: null,
    model: "test",
    attempts: 1,
    warnings: [],
  });
  const clip = await makeClip(path.join(dir, "clip.mp4"), { width: 360, height: 360, durationSec: 15, audio: { kind: "tone", hz: 440, speechSec: 15 }, color: "black" });
  const row: FakeRow = {
    id: "fv_director",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "tok_director",
    thumbnailUrl: null,
    segmentCount: 1,
    targetDurationSec: 15,
    /// 快照里的口播稿是一整串，语言写的是界面语言
    postProduction: {
      audio: { voiceover: { enabled: true, voiceId: "default", language: "en-CA", script: lines.join(" ") }, bgm: { trackId: "none", volume: 0 }, nativeMusic: true },
      captions: { enabled: true, style: "plain", language: "en-CA", position: "bottom", exportSrt: true },
    },
    brief: { id: "brief_director", aspectRatio: "1:1", videoGenerationPlan: null, directorPlan: { directorLine }, contentAngle: null },
    segments: [segment(0, fileUrl(clip))],
  };
  installFakeDb(t, row);
  await composeFinalVideoForStitch({ finalVideoId: row.id });
  const srt = readFileSync(uploads.find((upload) => upload.key.endsWith(".srt"))!.file, "utf8");
  const cues = srt.trim().split("\n\n").map((block) => block.split("\n"));
  assert.deepEqual(cues.map(([, , text]) => text), ["Encore les pieds gelés?", "Enfilez ces bas de laine", "Chauds toute la journée"]);
  assert.deepEqual(cues.map(([, time]) => time.slice(0, 8)), ["00:00:00", "00:00:05", "00:00:10"]);
});

test("b-roll（线路已删）：合成器认出旧的实拍图库成片就明确失败，绝不把图库原片当成片拼出去；经 runClaimedStitchAttempt 落成一次普通的合成失败", async (t) => {
  const row: FakeRow = {
    id: "broll_retired",
    status: FinalVideoStatus.STITCHING,
    stitchAttemptToken: "tok_broll",
    stitchAttempts: 0,
    segmentCount: 1,
    targetDurationSec: 3,
    thumbnailUrl: null,
    postProduction: {
      ...BGM_ONLY,
      audio: { ...BGM_ONLY.audio, voiceover: { ...BGM_ONLY.audio.voiceover, enabled: false } },
    },
    brief: { id: "brief_broll", aspectRatio: "9:16", videoGenerationPlan: null, contentAngle: null },
    segments: [
      segment(0, "https://videos.example.com/stock.mp4", {
        assignedAssets: { broll: { ttsAudioUrl: "https://blob.example.com/tts.mp3" } },
      }),
    ],
  };
  installFakeDb(t, row);
  /// 不需要 ffmpeg、也不下载任何东西：在组时间线之前就拒绝
  await assert.rejects(
    composeFinalVideoForStitch({ finalVideoId: row.id }),
    (err: unknown) =>
      err instanceof StitchCompositionError &&
      err.code === "BROLL_ROUTE_RETIRED" &&
      /实拍图库线路/.test(err.message) &&
      /照常可以看和下载/.test(err.message),
  );

  const finished: Array<{ error?: string; stitchedVideoUrl?: string }> = [];
  const outcome = await runClaimedStitchAttempt({
    finalVideoId: row.id,
    attemptToken: "tok_broll",
    checkpoint: async () => {},
    finish: (async (args: { finalVideoId: string; error?: string; stitchedVideoUrl?: string }) => {
      finished.push({ error: args.error, stitchedVideoUrl: args.stitchedVideoUrl });
      return { finalVideoId: args.finalVideoId, ok: false, status: FinalVideoStatus.FAILED, error: args.error };
    }) as never,
    requeue: (async () => {
      throw new Error("线路已删是重跑也不会好的失败，不该放回队列");
    }) as never,
  });
  assert.equal(outcome.kind, "failed");
  assert.equal(finished.length, 1);
  assert.match(finished[0]?.error ?? "", /^BROLL_ROUTE_RETIRED: /);
  assert.equal(finished[0]?.stitchedVideoUrl, undefined, "没有产出任何成片");
});
