import assert from "node:assert/strict";
import test from "node:test";
import {
  BGM_TRACKS,
  buildAudioFilterPlan,
  buildDeterministicCues,
  buildWindowedCues,
  captionWindowsFromSegments,
  planCaptionCues,
  renderAssCaptions,
  renderSrtCaptions,
  splitScriptByDurations,
  type CaptionCue,
} from "../src/lib/video-generation/audio-post-production";

test("allocates the full probed duration by readable token weight", () => {
  const cues = buildDeterministicCues("第一句。Second sentence!", 8);
  assert.equal(cues[0]?.startMs, 0);
  assert.equal(cues.at(-1)?.endMs, 8_000);
  assert.ok(cues.every((cue) => cue.endMs > cue.startMs));
  assert.deepEqual(
    cues.map((cue) => cue.text).join(""),
    "第一句。Second sentence!",
  );
});

test("caption serialization is deterministic and escapes ASS control text", () => {
  const cues = buildDeterministicCues("新品 {ready}。Try it now!", 6);
  const firstSrt = renderSrtCaptions(cues);
  const secondSrt = renderSrtCaptions(cues);
  assert.equal(firstSrt, secondSrt);
  assert.match(firstSrt, /00:00:00,000/);
  assert.match(firstSrt, /00:00:06,000/);

  const ass = renderAssCaptions(cues, {
    aspectRatio: "9:16",
    position: "bottom",
    style: "word_by_word",
  });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  assert.match(ass, /\\\{ready\\\}/);
  assert.doesNotMatch(ass, /Math\.random/);
});

test("FFmpeg plan ducks licensed BGM under native speech", () => {
  const plan = buildAudioFilterPlan({
    bgmVolume: 0.25,
    hasNativeAudio: true,
    durationSec: 8,
  });
  assert.match(plan.filterComplex, /sidechaincompress/);
  assert.match(plan.filterComplex, /volume=0\.25/);
  assert.match(plan.filterComplex, /atrim=end=8/);
  assert.match(plan.filterComplex, /afade=t=out:st=7\.2:d=0\.8/);
  assert.match(plan.filterComplex, /loudnorm=I=-16:TP=-1\.5/);
  assert.deepEqual(plan.bgmInputArgs, ["-stream_loop", "-1"]);
});

test("licensed BGM catalog has an explicit no-music option and attribution", () => {
  assert.deepEqual(BGM_TRACKS[0], {
    id: "none",
    label: "不添加音乐",
    path: null,
  });
  /// 2026-11-10 曲库从 1 首扩到 8 首（目录在 bgm-catalog）；最早那首照旧在，署名信息不变
  assert.deepEqual(BGM_TRACKS.find((track) => track.id === "wholesome"), {
    id: "wholesome",
    label: "Wholesome",
    path: "scripts/assets/pet-kit-bgm.mp3",
    license: "CC BY 4.0",
    author: "Kevin MacLeod",
  });
  assert.equal(BGM_TRACKS.filter((track) => track.path !== null).length, 8);
});

test("english scripts split at sentence and phrase boundaries, never mid-phrase", () => {
  /// 0804 brand-logo 验收回归：旧逻辑不认 ASCII 句号 + 空格/逗号同权，
  /// 烧出 “Not in this bedroom. Custom blackout / curtains from …” 这类腰斩字幕。
  /// 2026-12-31 有意改：竖版字幕放大、让开平台按钮列之后一行更窄，长的那句从两条变成三条，仍断在词组之间
  const script =
    "Morning glare again? Not in this bedroom. Custom blackout curtains from SunnyShutter, measured and made for your exact window. Soft light when you want it, total blackout when you need it.";
  const cues = buildDeterministicCues(script, 14.3);
  assert.deepEqual(
    cues.map((cue) => cue.text),
    [
      "Morning glare again?",
      "Not in this bedroom.",
      "Custom blackout curtains",
      "from SunnyShutter,",
      "measured and made for your exact window.",
      "Soft light when you want it,",
      "total blackout when you need it.",
    ],
  );
  assert.ok(cues.every((cue) => cue.text === cue.text.trim()));
  assert.equal(cues.at(-1)?.endMs, 14_300);
});

test("decimal points do not split sentences", () => {
  const cues = buildDeterministicCues("Only $19.99 today. Grab yours now!", 6);
  assert.deepEqual(
    cues.map((cue) => cue.text),
    ["Only $19.99 today.", "Grab yours now!"],
  );
});

// ---------------------------------------------------------------------------
// P04-B：样式与段窗口
// ---------------------------------------------------------------------------

test("karaoke / word_by_word 都是整句渲染，与 1025 之前完全一致", () => {
  const cues = buildDeterministicCues("一拧即开，随时补水。点击下方链接立即预约。", 6);
  const baseline = renderAssCaptions(cues, { aspectRatio: "9:16", position: "bottom", style: "word_by_word" });
  const karaoke = renderAssCaptions(cues, { aspectRatio: "9:16", position: "bottom", style: "karaoke" });
  const karaokeDialogues = karaoke.split("\n").filter((line) => line.startsWith("Dialogue:"));
  assert.equal(karaokeDialogues.length, cues.length);
  assert.ok(karaokeDialogues.every((line) => line.includes(",Captions,,") && !line.includes("\\kf")));
  assert.equal(
    karaoke.split("\n").filter((line) => line.startsWith("Dialogue:")).join("\n"),
    baseline.split("\n").filter((line) => line.startsWith("Dialogue:")).join("\n"),
  );
  assert.doesNotMatch(karaoke, /^Style: Karaoke/mu);
});

// renderAssCaptions 的完整输出，逐字节锁住：三种样式都不许变。
// 2026-12-31 有意改过一次样式行：竖版 58→88、横版 48→72，描边跟着加粗（4→6、细体 2→4），竖版边距让开各平台的界面。
const GOLDEN_PLAIN =
  "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Captions,Noto Sans SC,88,&H00FFFFFF,&H0000D7FF,&H90000000,&H50000000,0,0,0,0,100,100,0,0,1,4,1,2,195,195,687,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:03.03,Captions,,0,0,0,,一拧即开，随时补水。\nDialogue: 0,0:00:03.03,0:00:06.00,Captions,,0,0,0,,点击下方链接立即预约。\n";
const GOLDEN_WORD_BY_WORD =
  "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Captions,Noto Sans SC,88,&H00FFFFFF,&H0000D7FF,&H90000000,&H50000000,-1,0,0,0,100,100,0,0,1,6,1,2,195,195,687,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:03.03,Captions,,0,0,0,,一拧即开，随时补水。\nDialogue: 0,0:00:03.03,0:00:06.00,Captions,,0,0,0,,点击下方链接立即预约。\n";
const GOLDEN_KARAOKE =
  "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Captions,Noto Sans SC,88,&H00FFFFFF,&H0000D7FF,&H90000000,&H50000000,-1,0,0,0,100,100,0,0,1,6,1,2,195,195,687,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:03.03,Captions,,0,0,0,,一拧即开，随时补水。\nDialogue: 0,0:00:03.03,0:00:06.00,Captions,,0,0,0,,点击下方链接立即预约。\n";
const GOLDEN_EN_16_9_TOP =
  "[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Captions,Noto Sans SC,72,&H00FFFFFF,&H0000D7FF,&H90000000,&H50000000,-1,0,0,0,100,100,0,0,1,6,1,8,80,80,90,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.85,Captions,,0,0,0,,Morning glare again?\nDialogue: 0,0:00:01.85,0:00:04.00,Captions,,0,0,0,,Not in this bedroom.\n";

test("golden：plain / word_by_word / karaoke 输出逐字节不变", () => {
  const cues = buildDeterministicCues("一拧即开，随时补水。点击下方链接立即预约。", 6);
  const golden = { plain: GOLDEN_PLAIN, word_by_word: GOLDEN_WORD_BY_WORD, karaoke: GOLDEN_KARAOKE } as const;
  for (const style of ["plain", "word_by_word", "karaoke"] as const) {
    assert.equal(renderAssCaptions(cues, { aspectRatio: "9:16", position: "bottom", style }), golden[style], style);
  }
  const en = buildDeterministicCues("Morning glare again? Not in this bedroom.", 4);
  assert.equal(
    renderAssCaptions(en, { aspectRatio: "16:9", position: "top", style: "word_by_word" }),
    GOLDEN_EN_16_9_TOP,
  );
});

test("planCaptionCues：台词优先用派发 chunk；没有 chunk 按计划时长切；窗口位置按实测；裁尾后实测不等长字幕 chunk 仍等于派发 chunk", () => {
  const script =
    "Morning glare again? Not in this bedroom. Custom blackout curtains from SunnyShutter, measured and made for your exact window. Soft light when you want it, total blackout when you need it. Book a free measure today.";
  /// 派发：三个 AI 段计划各 15s（当前规划器恒 15s）
  const dispatchChunks = splitScriptByDurations(script, [15, 15, 15]);
  assert.equal(dispatchChunks.length, 3);
  /// 合成：语音安全裁尾后实测 14.2 / 15 / 13.6
  const segments = [
    { durationSec: 14.2, plannedDurationSec: 15, captioned: true },
    { durationSec: 15, plannedDurationSec: 15, captioned: true },
    { durationSec: 13.6, plannedDurationSec: 15, captioned: true },
  ];
  const windows = [
    [0, 14_200],
    [14_200, 29_200],
    [29_200, 42_800],
  ] as const;
  const textIn = (cues: CaptionCue[], [startMs, endMs]: readonly [number, number]) =>
    cues
      .filter((cue) => cue.startMs >= startMs && cue.endMs <= endMs)
      .map((cue) => cue.text)
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();
  const squash = (value: string) => value.replace(/\s+/gu, " ").trim();

  const withChunks = planCaptionCues({ script, segments, captionSpanSec: 42.8, voiceoverChunks: dispatchChunks });
  assert.equal(withChunks.source, "chunks");
  const withoutChunks = planCaptionCues({ script, segments, captionSpanSec: 42.8 });
  assert.equal(withoutChunks.source, "planned");
  for (const [index, window] of windows.entries()) {
    assert.equal(textIn(withChunks.cues, window), squash(dispatchChunks[index]), `chunks path, window ${index}`);
    assert.equal(textIn(withoutChunks.cues, window), squash(dispatchChunks[index]), `planned path, window ${index}`);
  }
  /// 每个 cue 都落在某个实测窗口里（位置按实测，不按计划）
  for (const cue of [...withChunks.cues, ...withoutChunks.cues]) {
    assert.ok(windows.some(([s, e]) => cue.startMs >= s && cue.endMs <= e), `cue [${cue.startMs}, ${cue.endMs}]`);
  }
  assert.equal(withChunks.cues.at(-1)?.endMs, 42_800);

  /// chunk 数与背字幕的段数对不上（assembly 跳过了一个 AI 段）→ 不敢用，按计划时长重切
  const mismatch = planCaptionCues({ script, segments: segments.slice(0, 2), captionSpanSec: 29.2, voiceoverChunks: dispatchChunks });
  assert.equal(mismatch.source, "planned");
  /// 中间夹上传片段：它不开窗、不背字幕；没有计划时长的段退回实测
  const mixed = planCaptionCues({
    script,
    segments: [
      { durationSec: 5, captioned: true },
      { durationSec: 3, captioned: false },
      { durationSec: 15, captioned: true },
    ],
    captionSpanSec: 23,
  });
  assert.equal(mixed.source, "planned");
  assert.ok(mixed.cues.every((cue) => cue.endMs <= 5_000 || (cue.startMs >= 8_000 && cue.endMs <= 23_000)));
  /// 字幕窗口（主片 20s）裁掉尾部
  assert.ok(planCaptionCues({ script, segments, captionSpanSec: 20 }).cues.every((cue) => cue.endMs <= 20_000));
  /// 没有背字幕的段（b-roll）→ 整片均分
  const uniform = planCaptionCues({
    script,
    segments: [{ durationSec: 4, captioned: false }, { durationSec: 4, captioned: false }],
    captionSpanSec: 8,
  });
  assert.equal(uniform.source, "uniform");
  assert.equal(uniform.cues.at(-1)?.endMs, 8_000);
});

test("buildWindowedCues：每段只背自己那句、段内按字重均分、任何 cue 不跨段", () => {
  const windows = [
    { startMs: 0, endMs: 5_000 },
    { startMs: 5_000, endMs: 20_000 },
    { startMs: 23_000, endMs: 28_000 },
  ];
  const chunks = [
    "先看它如何改变日常。",
    "一拧即开，随时补水，轻巧便携，单手开盖，通勤路上再也不漏水。",
    "点击下方链接立即预约。",
  ];
  const cues = buildWindowedCues(chunks, windows);
  assert.ok(cues.length >= 4);
  assert.deepEqual(cues.map((cue) => cue.index), cues.map((_, index) => index + 1));
  for (const cue of cues) {
    const home = windows.find((window) => cue.startMs >= window.startMs && cue.endMs <= window.endMs);
    assert.ok(home, `cue ${cue.index} [${cue.startMs}, ${cue.endMs}] crosses a window`);
    assert.ok(cue.endMs > cue.startMs);
  }
  /// 每个窗口的字幕文本拼起来就是该段的台词；窗口铺满
  for (const [index, window] of windows.entries()) {
    const inWindow = cues.filter((cue) => cue.startMs >= window.startMs && cue.endMs <= window.endMs);
    assert.equal(inWindow.map((cue) => cue.text).join(""), chunks[index].replace(/\s+/gu, ""));
    assert.equal(inWindow[0]?.startMs, window.startMs);
    assert.equal(inWindow.at(-1)?.endMs, window.endMs);
  }
  /// 窗口之间的空档（22s 的上传片段）没有字幕
  assert.ok(cues.every((cue) => cue.endMs <= 20_000 || cue.startMs >= 23_000));
  /// 空台词的段不出字幕；多出来的 chunk 并进最后一个窗
  assert.deepEqual(buildWindowedCues(["", "只有第二段。"], windows.slice(0, 2)).map((cue) => cue.startMs), [5_000]);
  const extra = buildWindowedCues(["一。", "二。", "三。", "四。"], windows.slice(0, 3));
  assert.equal(extra.filter((cue) => cue.startMs >= 23_000).map((cue) => cue.text).join(""), "三。四。");
  assert.throws(() => buildWindowedCues(["x"], [{ startMs: 5, endMs: 5 }]));
});

test("splitScriptByDurations + captionWindowsFromSegments：按段时长加权切台词；窗口按累计偏移、只给 AI 段、裁到字幕窗口", () => {
  const segments = [
    { durationSec: 5, captioned: true },
    { durationSec: 3, captioned: false },
    { durationSec: 15, captioned: true },
    { durationSec: 2.5, captioned: false },
  ];
  assert.deepEqual(captionWindowsFromSegments(segments), [
    { startMs: 0, endMs: 5_000 },
    { startMs: 8_000, endMs: 23_000 },
  ]);
  assert.deepEqual(captionWindowsFromSegments(segments, 20_000), [
    { startMs: 0, endMs: 5_000 },
    { startMs: 8_000, endMs: 20_000 },
  ]);
  assert.deepEqual(captionWindowsFromSegments(segments, 7_000), [{ startMs: 0, endMs: 5_000 }]);
  assert.deepEqual(captionWindowsFromSegments([]), []);

  const script = Array.from({ length: 20 }, (_, i) => ["一拧即开", "随时补水", "轻巧便携", "单手开盖"][i % 4]).join("，") + "。";
  const windowSeconds = captionWindowsFromSegments(segments).map((window) => (window.endMs - window.startMs) / 1_000);
  const chunks = splitScriptByDurations(script, windowSeconds);
  assert.equal(chunks.length, 2);
  assert.equal(chunks.join(""), script);
  const ratio = Array.from(chunks[1]).length / Array.from(chunks[0]).length;
  assert.ok(ratio >= 2.5 && ratio <= 3.5, `ratio ${ratio}`);
  assert.deepEqual(splitScriptByDurations("", [0.001]), [""]);
  assert.deepEqual(splitScriptByDurations("x", []), []);
});
