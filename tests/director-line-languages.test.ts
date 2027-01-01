process.env.LLM_FORCE_MOCK = "true";

import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { HOOK_ANGLES } from "../src/lib/create/hook-angles";
import { openai } from "../src/lib/providers/openai";
import { planCaptionCues } from "../src/lib/video-generation/audio-post-production";
import { directorCaptionScript, directorScriptSpeechWords, writeDirectorScriptForStoryboard, type DirectorLineWriteInput } from "../src/lib/video-generation/director-line";
import { directorJobSchema, type DirectorJob } from "../src/lib/video-generation/director-plan";
import { DIRECTOR_OPENING_BRIEFS } from "../src/lib/video-generation/director-style-briefs";
import { createOpenAiDirectorCompleter } from "../src/lib/video-generation/director-writer-openai";
import type { DirectorWriterCompleter } from "../src/lib/video-generation/director-writer";
import { buildPlan } from "../src/lib/video-generation/generation-supervisor";
import { WRAPS_EN_INPUT, WRAPS_FR_INPUT, wrapsEnglishDraft, wrapsFrenchDraft } from "./fixtures/director-drafts-canada";
import { withOldOpeningSentence } from "./helpers/old-opening-sentence";

/**
 * 线上写一份脚本（2026-12-31）：商家选的语言、开场、品牌名一路交到写手手上，写不动时怎么收场，
 * 以及法语片的字幕时间。模型全是假的，不触网。
 */

const INPUT: DirectorLineWriteInput = {
  description: WRAPS_EN_INPUT.description,
  photos: WRAPS_EN_INPUT.photos,
  durationSec: 15,
  aspectRatio: "9:16",
  jobId: "sb-language",
};

function recorder(draft: unknown): { complete: DirectorWriterCompleter; users: string[] } {
  const users: string[] = [];
  return {
    users,
    complete: async ({ user }) => {
      users.push(user);
      return structuredClone(draft);
    },
  };
}

async function messageFor(input: Partial<DirectorLineWriteInput>, draft: unknown = wrapsEnglishDraft()): Promise<string> {
  const { complete, users } = recorder(draft);
  await writeDirectorScriptForStoryboard({ ...INPUT, ...input }, { complete });
  return users[0]!;
}

test("选的语言说了算；没选就看要念的那份稿子，没有稿子看描述——描述里有一个汉字不再把整条片变成普通话", async () => {
  assert.match(await messageFor({ spokenLanguage: "zh-CN" }), /Spoken lines: Mandarin Chinese \(zh-CN\)/u);
  assert.match(await messageFor({}), /Spoken lines: Canadian English \(en-CA\)/u);
  assert.match(await messageFor({ description: WRAPS_FR_INPUT.description }), /Spoken lines: Québec French \(fr-CA\)/u);
  assert.match(await messageFor({ description: `${INPUT.description} By 蜂巢 Hive Home.` }), /Spoken lines: Canadian English \(en-CA\)/u);
  /// 英文描述、贴了一份法语稿：念的是法语
  const pasted = await messageFor({ voiceoverScript: "Encore du plastique? On le réchauffe des mains, et ça scelle." });
  assert.match(pasted, /Spoken lines: Québec French \(fr-CA\)/u);
  assert.match(pasted, /The merchant wrote the script .*\n<<<\nEncore du plastique\?/u);
  assert.doesNotMatch(pasted, /商家已经写好的口播稿/u);
});

test("场景卡和镜头说明跟界面语言走，和台词语言分开", async () => {
  const message = await messageFor({ spokenLanguage: "en-CA", interfaceLocale: "zh-CN" });
  assert.match(message, /Spoken lines: Canadian English/u);
  assert.match(message, /Merchant's language \(scenario card and notes\): Simplified Chinese/u);
});

test("开场是单独一栏：新请求直接给；描述末尾带着「换个开头」那一句的旧请求也认得出，并从描述里拿掉", async () => {
  const chosen = await messageFor({ openingAngle: "detail" });
  assert.ok(chosen.includes(DIRECTOR_OPENING_BRIEFS.detail));
  const old = await messageFor({ description: withOldOpeningSentence(INPUT.description, "pain", "zh") });
  assert.ok(old.includes(DIRECTOR_OPENING_BRIEFS.pain));
  assert.ok(!old.includes(HOOK_ANGLES[0]["zh-CN"].direction));
  assert.match(old, /Spoken lines: Canadian English \(en-CA\)/u, "中文界面加的那一句不算商家的话");
  /// 两边都有：听单独那一栏的
  const both = await messageFor({ openingAngle: "result", description: withOldOpeningSentence(INPUT.description, "pain", "en") });
  assert.ok(both.includes(DIRECTOR_OPENING_BRIEFS.result) && !both.includes(DIRECTOR_OPENING_BRIEFS.pain));
});

test("品牌名和行动指引交给写手：画面里写了品牌名会被送回去改", async () => {
  const branded = wrapsEnglishDraft();
  branded.openingFrame = `${branded.openingFrame} A small wooden sign reading Hive Home stands behind the bowl.`;
  const { complete, users } = recorder(branded);
  await writeDirectorScriptForStoryboard({ ...INPUT, brandName: "Hive Home", callToAction: "Order yours today" }, { complete });
  assert.match(users[0]!, /Brand name: Hive Home\. Never in any visual field/u);
  assert.match(users[0]!, /Call to action: Order yours today/u);
  assert.match(users[1]!, /openingFrame 里出现了品牌名「Hive Home」/u);
});

test("写成的脚本带着语言存下来；字幕和口播的语言取它，不取界面语言", async () => {
  const written = await writeDirectorScriptForStoryboard({ ...INPUT, description: WRAPS_FR_INPUT.description, interfaceLocale: "en-US" }, { complete: recorder(wrapsFrenchDraft()).complete });
  assert.ok(written.ok);
  if (!written.ok) return;
  assert.equal(written.stored.spokenLanguage, "fr-CA");
  assert.equal(written.script.spokenLanguage, "fr-CA");
  const plan = await buildPlan(
    {
      userType: "platform",
      rawPrompt: WRAPS_FR_INPUT.description,
      attachments: [],
      selectedDuration: 15,
      selectedAspectRatio: "9:16",
      selectedBrandEndingMode: "none",
      cta: null,
      platform: null,
      brandKit: null,
      language: "en-US",
      captions: { enabled: true, style: "plain", language: "en-US", position: "bottom", exportSrt: false },
    },
    { director: { job: written.script.job } },
  );
  assert.equal(plan.postProduction?.captions.language, "fr-CA");
  assert.equal(plan.postProduction?.audio.voiceover.language, "fr-CA");
  const prompt = plan.segments.find((segment) => segment.type === "ai_generated_clip")?.prompt ?? "";
  assert.match(prompt, /Off-screen voice-over in Québec French/u);
});

// ---------------------------------------------------------------------------
// 时间用完怎么办
// ---------------------------------------------------------------------------

test("第一稿等超时：请求真的停掉，剩下的时间够就再试一次；第二次写成了照常交付", async () => {
  let clock = 0;
  const signals: AbortSignal[] = [];
  const result = await writeDirectorScriptForStoryboard(INPUT, {
    now: () => clock,
    callTimeoutMs: 20,
    complete: async ({ signal }) => {
      signals.push(signal!);
      if (signals.length > 1) return wrapsEnglishDraft();
      clock += 120_000;
      return new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new Error("aborted"))));
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(signals.map((signal) => signal.aborted), [true, false]);
});

test("第一稿等超时、剩下的时间不够再写一稿：直接收场；抛别的错也不重来（那是模型那边的事）", async () => {
  let clock = 0;
  let calls = 0;
  const late = await writeDirectorScriptForStoryboard(INPUT, {
    now: () => clock,
    callTimeoutMs: 20,
    complete: () => {
      calls += 1;
      clock += 140_000;
      return new Promise(() => undefined);
    },
  });
  assert.equal(late.ok, false);
  assert.ok(!late.ok && /model_unavailable.*timed out/u.test(late.cause));
  assert.equal(calls, 1);

  calls = 0;
  const broken = await writeDirectorScriptForStoryboard(INPUT, {
    complete: async () => {
      calls += 1;
      throw new Error("socket hang up");
    },
  });
  assert.equal(broken.ok, false);
  assert.equal(calls, 1);
});

test("第一稿能用、送回去润色那次没等到：交第一稿，不再多试", async () => {
  const slowHook = wrapsEnglishDraft();
  slowHook.shots[0]!.toSec = 3;
  slowHook.shots[1]!.fromSec = 3;
  let calls = 0;
  const result = await writeDirectorScriptForStoryboard(INPUT, {
    callTimeoutMs: 20,
    complete: () => {
      calls += 1;
      return calls === 1 ? Promise.resolve(slowHook) : new Promise(() => undefined);
    },
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
});

test("停掉信号一路传到 OpenAI 的请求上；停掉之后不换下一个模型再问", async () => {
  const saved = { key: process.env.OPENAI_API_KEY, mock: process.env.LLM_FORCE_MOCK };
  process.env.OPENAI_API_KEY = "sk-test-director-writer";
  delete process.env.LLM_FORCE_MOCK;
  const controller = new AbortController();
  const received: Array<AbortSignal | undefined> = [];
  mock.method(openai.chat.completions, "create", (async (_body: unknown, options?: { signal?: AbortSignal }) => {
    received.push(options?.signal);
    controller.abort();
    throw new Error("Request was aborted.");
  }) as never);
  try {
    await assert.rejects(
      () => createOpenAiDirectorCompleter()({ system: "s", user: "u", images: ["https://blob.example/a.jpg"], schemaName: "draft", signal: controller.signal }),
      /aborted/u,
    );
    assert.deepEqual(received, [controller.signal]);
  } finally {
    mock.restoreAll();
    if (saved.key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = saved.key;
    if (saved.mock !== undefined) process.env.LLM_FORCE_MOCK = saved.mock;
  }
});

// ---------------------------------------------------------------------------
// 法语字幕的时间
// ---------------------------------------------------------------------------

test("带重音的法语字幕落在自己那一镜里：以前「Déjà gelé」被拆成 D / j / gel，整片字幕改成平均摊，早出来约两秒", async () => {
  const written = await writeDirectorScriptForStoryboard({ ...INPUT, description: WRAPS_FR_INPUT.description }, { complete: recorder(wrapsFrenchDraft()).complete });
  assert.ok(written.ok);
  if (!written.ok) return;
  const lines = ["Déjà gelé?", "Réchauffée à la main, scellée.", "Étanche même penchée.", "Lavée, séchée, réutilisée.", "Goûtée, rangée, protégée.", "Découvrez-les dès l’été."];
  const job: DirectorJob = directorJobSchema.parse({
    ...written.script.job,
    video: { ...written.script.job.video, shots: written.script.job.video.shots.map((shot, index) => ({ ...shot, sound: `A tap; the voice says "${lines[index]}"` })) },
  });
  const { cues, source } = planCaptionCues({
    script: directorCaptionScript(job),
    segments: [{ durationSec: 15, plannedDurationSec: 15, captioned: true }],
    captionSpanSec: 15,
    speechWords: directorScriptSpeechWords(job),
  });
  assert.notEqual(source, "windowed", source);
  const startOf = (text: string) => cues.find((cue) => cue.text.startsWith(text))?.startMs ?? -1;
  for (const [index, word] of ["Déjà", "Réchauffée", "Étanche", "Lavée", "Goûtée", "Découvrez"].entries()) {
    const shot = job.video.shots[index]!;
    const at = startOf(word);
    assert.ok(at >= shot.fromSec * 1_000 && at < shot.toSec * 1_000, `「${word}」在 ${at} ms，应落在 ${shot.fromSec}–${shot.toSec} 秒`);
  }
});
