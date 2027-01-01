import assert from "node:assert/strict";
import test from "node:test";
import { DIRECTOR_STYLES } from "../src/lib/video-generation/director-line-policy";
import {
  buildVideoPrompt,
  directorSpokenLines,
  lintDirectorJob,
  mentionsPerson,
  parseDirectorJob,
  spokenLineSeconds,
  DIRECTOR_VIDEO_PROMPT_MAX,
  type DirectorJob,
} from "../src/lib/video-generation/director-plan";
import { DIRECTOR_STYLE_BRIEFS } from "../src/lib/video-generation/director-style-briefs";
import type { SpokenLanguage } from "../src/lib/video-generation/spoken-language";

/**
 * 台词用哪种语言念、念不念得完（2026-12-31）。出片提示词里以前没有一句话交代口播怎么念：语言全靠写手记得写进 voice，
 * 画面里的人有时会自己张嘴对口型。现在由代码统一加一句。
 */

const shot = (fromSec: number, toSec: number, sound = "Quiet room tone.", patch: Record<string, unknown> = {}) => ({
  fromSec,
  toSec,
  action: "Two hands set the mug down on the counter.",
  framing: "Close shot.",
  camera: "Static.",
  sound,
  ...patch,
});

/** 一条 15 秒、三个镜头的片；`lines` 依次放进三个镜头的声音里。 */
function job(lines: Array<string | null>, patch: { spokenLanguage?: SpokenLanguage; video?: Record<string, unknown>; framePrompt?: string } = {}): DirectorJob {
  const sound = (index: number) => (lines[index] ? `A soft clink; the voice says ${lines[index]}` : "A soft clink.");
  const [first, second, last] = [shot(0, 5, sound(0), { space: "A pale oak counter.", light: "Soft window light from the left." }), shot(5, 10, sound(1)), shot(10, 15, sound(2))];
  return parseDirectorJob({
    id: "mug-01",
    title: "Mug",
    genre: "lifestyle",
    productType: "printed-hard",
    aspectRatio: "9:16",
    durationSec: 15,
    ...(patch.spokenLanguage ? { spokenLanguage: patch.spokenLanguage } : {}),
    references: [{ id: "front", source: "https://blob.example/mug.jpg", role: "the mug: shape, glaze and printed mark; ignore the background" }],
    frames: [{ id: "opening", prompt: patch.framePrompt ?? "A glazed stoneware mug stands on a pale oak counter beside a folded linen towel, soft window light from the left.", references: ["front"] }],
    video: {
      openingFrame: "opening",
      references: ["front"],
      logline: "A stoneware mug is filled, held and set down in a quiet kitchen.",
      look: "Handheld phone-style home film, soft daylight.",
      openingState: "The empty mug stands on the counter beside a folded linen towel.",
      voice: "a warm adult female voice, close to the microphone, unhurried",
      shots: [first, second, last],
      endState: "The mug rests on the counter as in image 1.",
      ...patch.video,
    },
  });
}

const VOICE_OVER = /Off-screen voice-over in ([^,]+), ([^:]+): the quoted lines word for word; nobody in the picture speaks or mouths them/u;

test("英语、法语的片都交代怎么念：哪种语言、哪里的口音、照原话念、画面里的人不开口；没台词就一句不提", () => {
  const spoken: Array<[SpokenLanguage | undefined, string, string, string]> = [
    ["en-CA", '"Warm hands, slow morning."', "Canadian English", "a natural Canadian accent"],
    ["fr-CA", '"Un café, pis on respire."', "Québec French", "a natural Québec accent, not a France one"],
    /// 没记语言的旧脚本：按台词的字认
    [undefined, '"Les matins sont plus doux avec elle."', "Québec French", "a natural Québec accent, not a France one"],
    /// 记下来的语言说了算，不再看字：一句很短的英文台词看不出来
    ["fr-CA", '"Hygge."', "Québec French", "a natural Québec accent, not a France one"],
  ];
  for (const [spokenLanguage, line, name, accent] of spoken) {
    const prompt = buildVideoPrompt(job([line, null, null], { spokenLanguage }));
    const [, saidName, saidAccent] = VOICE_OVER.exec(prompt) ?? [];
    assert.deepEqual([saidName, saidAccent], [name, accent], `${spokenLanguage} ${line}`);
    assert.ok(prompt.includes(line));
  }
  /// 普通话的片沿用甲方认可的那一份提示词（逐字比对在 director-plan.test.ts）
  for (const spokenLanguage of ["zh-CN", undefined] as const) {
    assert.doesNotMatch(buildVideoPrompt(job(['"慢慢喝一口。"', null, null], { spokenLanguage })), /voice-over/u);
  }
  const silent = buildVideoPrompt(job([null, null, null], { spokenLanguage: "fr-CA" }));
  assert.doesNotMatch(silent, /voice-over|Québec|mouths/u, "没台词还提口播，反而会招来一句");
});

test("提示词太长：只有超过上限时才去掉首态那一段；镜头、台词、交代口播的那句都留着", () => {
  const fits = buildVideoPrompt(job(['"Warm hands."', null, null]));
  assert.match(fits, /OPENING STATE: /u);

  const filler = (length: number) => `${"slow steam drifts over the rim and ".repeat(20)}`.slice(0, length).trim().padEnd(length, "x");
  const long = job(['"Warm hands."', null, null], {
    video: {
      openingState: filler(500),
      endState: filler(380),
      shots: [
        shot(0, 3, 'A clink; the voice says "Warm hands."', { space: filler(300), light: filler(300), action: filler(310), framing: filler(310) }),
        shot(3, 9, "A soft clink.", { space: filler(300), light: filler(300), action: filler(310), framing: filler(310) }),
        shot(9, 15, "A soft clink.", { space: filler(300), light: filler(300), action: filler(310) }),
      ],
    },
  });
  const trimmed = buildVideoPrompt(long);
  assert.ok(trimmed.length <= DIRECTOR_VIDEO_PROMPT_MAX && trimmed.length + 500 > DIRECTOR_VIDEO_PROMPT_MAX, `${trimmed.length}`);
  assert.doesNotMatch(trimmed, /OPENING STATE/u);
  assert.match(trimmed, VOICE_OVER);
  assert.match(trimmed, /Shot 1 [\s\S]*Shot 2 [\s\S]*Shot 3 [\s\S]*END STATE: /u);
  assert.deepEqual(lintDirectorJob(long).errors, [], "去掉之后放得下，就不算错");
});

test("能说话的时间：切镜后要等一下；只有全片最后一句要给片尾留半秒", () => {
  const plan = job(['"Warm hands."', null, '"Hold it close." "Then pour."'], { spokenLanguage: "en-CA" });
  const [first, held, pour] = directorSpokenLines(plan);
  assert.equal(spokenLineSeconds(plan, first!), 4.75);
  /// 最后一镜里的两句按长短分 5 秒（3 个词、2 个词）：前一句后面还有人在说，不用留
  assert.equal(spokenLineSeconds(plan, held!), 2.75);
  assert.equal(spokenLineSeconds(plan, pour!), 1.25);
  assert.equal(spokenLineSeconds(plan, { fromSec: 14.9, toSec: 15 }), 0, "不会变成负数");
});

test("念不念得完按那种语言算：词数不多、但全是长词的英文法文也认得出来；普通的话不误伤", () => {
  const warning = (language: SpokenLanguage, line: string, seconds: number) =>
    lintDirectorJob(
      job([null, null, null], { spokenLanguage: language, video: { shots: [shot(0, seconds, `A clink; the voice says "${line}"`, { space: "A pale oak counter.", light: "Soft window light." }), shot(seconds, 15)] } }),
    ).warnings.find((text) => /念不完/u.test(text)) ?? null;
  assert.equal(warning("en-CA", "Fill it at six. Still hot at noon.", 3), null);
  assert.equal(warning("fr-CA", "Une gorgée, pis la journée commence.", 3), null);
  /// 6 个词，按词数 3 秒说得完；18 个以上的音节说不完
  assert.match(warning("en-CA", "Extraordinarily versatile refrigeratable thermoinsulated kitchenware accessory.", 3) ?? "", /6 个词、约 \d+ 个音节/u);
  assert.match(warning("fr-CA", "Température parfaitement conservée, particulièrement impressionnante, indéniablement.", 3) ?? "", /个音节/u);
  assert.match(warning("en-CA", "Fill it at six in the morning and it is still hot at noon when you finally sit down.", 3) ?? "", /个词/u);
});

test("短短几个字也是一项：\"Done.\" \"Macro.\" 不因为字少退回整份稿子；空的照旧不收", () => {
  const withShot = (patch: Record<string, unknown>) => job([null, null, null], { video: { shots: [shot(0, 5, "Hush.", { space: "A pale oak counter.", light: "Soft window light.", framing: "Macro.", camera: "Pan.", ...patch }), shot(5, 15)] } });
  assert.doesNotThrow(() => withShot({}));
  for (const item of ["framing", "camera", "sound"]) assert.throws(() => withShot({ [item]: " " }), item);
  assert.throws(() => withShot({ action: "Pour." }), /action/u, "画面里发生什么还是要写清楚");
});

test("误报：宝宝蓝、防儿童开启的瓶盖、朝向镜头的罐子都不算有人、有正脸；真有人时照样提醒", () => {
  for (const text of ["a baby blue glaze", "baby-pink lid", "a child-resistant cap", "baby spinach on a board", "a chef's knife", "man-made slate"]) assert.equal(mentionsPerson(text), false, text);
  for (const text of ["a baby in a blue bib", "the child twists the cap", "a man made of snow smiles beside a woman", "the chef lifts a knife"]) assert.equal(mentionsPerson(text), true, text);

  const face = (framePrompt: string) => lintDirectorJob(job([null, null, null], { framePrompt })).warnings.some((text) => /清晰正脸/u.test(text));
  assert.equal(face("A squat glass jar faces the camera on a pale oak counter, its lid resting beside it, soft window light from the left."), false);
  assert.equal(face("A woman beside a pale oak counter faces the camera with the jar in both hands, soft window light from the left."), true);
  assert.equal(face("Close on a smiling face above a glass jar on a pale oak counter, soft window light from the left side."), true);
});

test("口播是品牌自己在说话：改了名的两种风格 id 不变；哪种风格都不许冒充买家、测评，也不拿身体做前后对比", () => {
  const byId = new Map(DIRECTOR_STYLES.map((style) => [style.id, style]));
  assert.deepEqual([byId.get("tpl_ugc_review")?.zh, byId.get("tpl_ugc_review")?.en], ["细看一遍", "Closer look"]);
  assert.deepEqual([byId.get("tpl_proof_demo")?.zh, byId.get("tpl_proof_demo")?.en], ["功能演示", "Feature demo"]);
  for (const style of DIRECTOR_STYLES) {
    /// 给商家看的名字和说明：不承诺「真实测评」「实测」
    assert.doesNotMatch(`${style.zh} ${style.hintZh}`, /测评|实测|评测|买家秀|亲测/u, style.id);
    assert.doesNotMatch(`${style.en} ${style.hintEn}`, /\b(?:reviews?|tested|testimonials?|proof|proven|honest)\b/iu, style.id);
  }
  assert.match(DIRECTOR_STYLE_BRIEFS.tpl_ugc_review!, /never a customer or a reviewer: no purchase story, rating, score or verdict/u);
  assert.match(DIRECTOR_STYLE_BRIEFS.tpl_proof_demo!, /never call it a test, never give a score or a measurement/u);
  assert.match(DIRECTOR_STYLE_BRIEFS.tpl_unboxing_pov!, /never claiming to have bought it/u);
  assert.match(DIRECTOR_STYLE_BRIEFS.tpl_pain_solution!, /For health, beauty or weight products never compare a body, skin or face before and after/u);
});
