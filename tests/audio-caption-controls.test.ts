import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CAPTION_STYLE_OPTIONS,
  captionStyleSelectValue,
} from "../src/components/video-generation/audio-caption-controls";
import { BGM_ATTRIBUTIONS } from "../src/lib/video-generation/bgm-attribution";

const source = readFileSync(
  "src/components/video-generation/audio-caption-controls.tsx",
  "utf8",
);
/// 2027-01-01：创作页拆开了——这组设置摆在「更多设置」里，请求体在 creation-request.ts 里拼（值由 creation-request.test.ts 守）
const studio = [
  "src/components/video-generation/streamlined-video-studio.tsx",
  "src/components/video-generation/more-options.tsx",
  "src/lib/create/creation-request.ts",
].map((file) => readFileSync(file, "utf8")).join("\n");

test("声音设置只剩一个可不填的输入框：台词由 AI 导演写，商家想自己定就写在这里", () => {
  assert.match(source, /data-testid="director-script-input"/);
  assert.match(source, /<textarea/);
  assert.match(source, /你自己的口播稿（可不填）/);
  /// 老线路的「原生口播」开关、声音风格、按模板 / AI 起口播稿、曲库都不在了
  assert.doesNotMatch(source, /VOICE_OPTIONS|<BgmPicker|generateVoiceoverScript|onRegenerate|RefreshCw|voiceoverToggleLocked/);
  assert.doesNotMatch(studio, /\/api\/video-generation\/voiceover-draft|generateVoiceoverScript|autoVoiceoverScript|PlanPreviewCard|\/api\/video-generation\/plan/);
  assert.match(studio, /<AudioCaptionControls/);
  assert.match(studio, /audio:\s*\{\s*voiceover:/);
  assert.match(studio, /captions:/);
  /// 没写自己的稿子就不带「开着口播」：服务端按镜头脚本定口播与字幕
  assert.match(studio, /enabled: script\.length > 0,/);
});

test("BGM disclosure includes license attribution", () => {
  /// 1025 A6 7.6：署名行改由 bgm-attribution 单一来源提供（交付面复用同一行），
  /// 选了曲目就在选曲处给出要贴进帖子文案的完整署名。
  /// 2026-11-17：创作页不再摆曲库（配乐随片子出）；曲库只在成品详情「只重新合成」里给以前没有原生配乐的片用
  assert.match(source, /<details/);
  const restitch = readFileSync("src/components/library/restitch-form.tsx", "utf8");
  assert.match(restitch, /<BgmPicker/);
  assert.match(restitch, /data-testid="restitch-native-music"/);
  const catalog = readFileSync("src/lib/video-generation/bgm-catalog.ts", "utf8");
  assert.match(catalog, /Kevin MacLeod/);
  assert.match(catalog, /Wholesome/);
  const attribution = BGM_ATTRIBUTIONS.wholesome ?? "";
  assert.match(attribution, /Wholesome/);
  assert.match(attribution, /Kevin MacLeod/);
  assert.match(attribution, /CC BY 4\.0/);
});

test("字幕样式只列两档：没有逐词时间戳，旧值 karaoke / word_by_word 折叠到「醒目描边」", () => {
  assert.deepEqual(
    CAPTION_STYLE_OPTIONS.map((option) => option.value),
    ["word_by_word", "plain"],
  );
  assert.equal(captionStyleSelectValue("word_by_word"), "word_by_word");
  assert.equal(captionStyleSelectValue("karaoke"), "word_by_word");
  assert.equal(captionStyleSelectValue("plain"), "plain");
  // 法语通读后「逐词」写 Mot par mot：Mot à mot 是「一字不差」的意思
  assert.ok(
    CAPTION_STYLE_OPTIONS.every((option) => !/逐词强调|跟读高亮|Word by word|Mot par mot|Karaok[eé]/i.test(Object.values(option.name).join(" "))),
    "不许诺逐词高亮",
  );
  assert.match(source, /value=\{captionStyleSelectValue\(value\.captionStyle\)\}/);
  assert.match(source, /CAPTION_STYLE_OPTIONS\.map/);
});

/// 2027-01-01：台词语言现在是商家在主卡上选的一项（没选过就按描述猜，一直亮着），不再等写了口播稿才去认语言
test("P04-B：口播 / 字幕语言跟着选定的台词语言，不拿界面 locale 代替", () => {
  const request = readFileSync("src/lib/create/creation-request.ts", "utf8");
  assert.doesNotMatch(request, /locale/i, "拼请求的地方根本看不到界面语言");
  const form = readFileSync("src/components/video-generation/use-create-form.ts", "utf8");
  assert.match(form, /spokenLanguage: options\.spokenLanguage \?\? lastLanguage \?\? guessSpokenLanguage\(prompt, locale\),/);
  /// 脚本写好之后以脚本为准：片子里念的是哪种，字幕就是哪种
  assert.match(studio, /spokenLanguage: run\?\.director\?\.spokenLanguage \?\? form\.spokenLanguage,/);
});

