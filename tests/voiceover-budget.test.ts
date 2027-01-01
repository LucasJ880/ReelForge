import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AudioCaptionControls } from "../src/components/video-generation/audio-caption-controls";
import { MoreOptions } from "../src/components/video-generation/more-options";
import { LOCALES, type Locale } from "../src/i18n/config";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { spokenUnitLimit, type SpokenLanguage } from "../src/lib/video-generation/spoken-language";
import { renderApp } from "./helpers/create-page";

/**
 * 2026-11-10：口播稿下面原来只显示「34 / 2000」。2000 是接口上限，15 秒的片写 200 字照样能提交，
 * 成片里说不完才发现。这里守住「按时长提示说不说得完」，并且全站只有一把尺。
 * 2026-12-31：只分中英文的旧尺 voiceover-budget 已删，数目与快慢都从 spoken-language 取（见 spoken-language.test）。
 */

const WORDS = [["zh-CN", "字"], ["en-CA", "word "], ["fr-CA", "mot "]] as const satisfies readonly (readonly [SpokenLanguage, string])[];

/** 创作页口播稿下面那一行（渲染出来的样子）；没写稿子就没有这一行。 */
function lengthHint(script: string, spokenLanguage: SpokenLanguage, durationSec: 15 | 30 = 15, locale: Locale = "zh-CN") {
  const html = renderToStaticMarkup(
    React.createElement(AudioCaptionControls, {
      value: { ...DEFAULT_CREATE_OPTIONS, voiceoverScript: script, durationSec },
      spokenLanguage,
      locale,
      onChange: () => undefined,
    }),
  );
  const [, fit, text] = /data-testid="voiceover-length-hint" data-fit="(\w+)"[^>]*>([^<]+)</.exec(html) ?? [];
  return fit ? { fit, text } : null;
}

test("三档判断：从容 / 偏快 / 说不完；按台词的语言数，不看界面语言", () => {
  const fits = (language: SpokenLanguage, unit: string, counts: number[]) =>
    counts.map((count) => lengthHint(unit.repeat(count), language)?.fit);
  assert.deepEqual(fits("zh-CN", "字", [34, 60, 90]), ["ok", "tight", "too_long"]);
  assert.deepEqual(fits("en-CA", "word ", [30, 42, 50]), ["ok", "tight", "too_long"]);
  assert.deepEqual(fits("fr-CA", "mot ", [30, 40, 50]), ["ok", "tight", "too_long"]);
  /// 同一份 90 字的稿，换成 30 秒的片就从容了
  assert.equal(lengthHint("字".repeat(90), "zh-CN", 30)?.fit, "ok");
  assert.equal(lengthHint("  ", "zh-CN"), null);
});

test("提示文字：说清多少字、多长的片；说不完就给出删到多少，删到那个数就说得完", () => {
  for (const locale of LOCALES) {
    for (const [language, unit] of WORDS) {
      const limit = spokenUnitLimit(language, 15);
      const over = lengthHint(unit.repeat(limit * 2), language, 15, locale);
      assert.match(over?.text ?? "", new RegExp(`^${limit * 2}\\b.*\\b15\\b.*\\b${limit}\\b`, "u"), `${locale} ${language}`);
      for (const [count, durationSec] of [[limit, 15], [limit, 30]] as const) {
        const hint = lengthHint(unit.repeat(count), language, durationSec, locale);
        assert.notEqual(hint?.fit, "too_long", `${locale} ${language}`);
        assert.match(hint?.text ?? "", new RegExp(`^${count}\\b.*\\b${durationSec}\\b`, "u"), `${locale} ${language}`);
        /// 没填上的占位、接口上限都不给商家看
        assert.doesNotMatch(`${hint?.text}${over?.text}`, /[{}]|2000/);
      }
    }
  }
});

test("全站一把尺：口播稿下面的提示从 spoken-language 取数，不再给商家看接口上限", () => {
  const controls = readFileSync("src/components/video-generation/audio-caption-controls.tsx", "utf8");
  assert.doesNotMatch(controls, /durationSec \* 4|durationSec \* 2\.2/);
  assert.doesNotMatch(controls, /\{value\.voiceoverScript\.length\} \/ 2000/, "不再给商家看接口上限");
  assert.match(controls, /data-testid="voiceover-length-hint"/);
  assert.match(controls, /from "@\/lib\/video-generation\/spoken-language"/);
  /// 纯函数模块：客户端组件直接引用，不能带任何依赖
  assert.doesNotMatch(readFileSync("src/lib/video-generation/spoken-language.ts", "utf8"), /^import /mu);
});

/// 2027-01-01：创作页拆开了，「更多设置」是 more-options.tsx。直接看渲染出来的：脚本写好之后还摆着哪些、点不点得动
test("故事板出来之后：不改画面的设置照样能改，改了不丢故事板", () => {
  const settings = (over: { scriptWritten: boolean; disabled?: boolean }) =>
    renderApp("zh-CN", React.createElement(MoreOptions, {
      options: { ...DEFAULT_CREATE_OPTIONS, signoffEnabled: true, signoffBrand: "Norda" },
      spokenLanguage: "zh-CN",
      locale: "zh-CN",
      disabled: false,
      logoUrl: "https://blob.example/logo.png",
      brandNameMissing: false,
      prompt: "婴儿纱布口水巾，三条一包。",
      onPromptChange: () => undefined,
      onChange: () => undefined,
      ...over,
    }));
  const before = settings({ scriptWritten: false });
  const after = settings({ scriptWritten: true });
  /// 字幕、右上角 Logo、AI 标注、片尾落款（连同它的品牌名、行动指引、Logo）一直能改
  for (const kept of ["把字幕烧进成片", "streamlined-corner-logo", "ai-label", "streamlined-signoff", "create-signoff-brand", "create-signoff-cta", "streamlined-signoff-logo"]) {
    assert.ok(before.includes(kept) && after.includes(kept), kept);
  }
  assert.doesNotMatch(after, /disabled=""/, "一样都没锁");
  assert.match(settings({ scriptWritten: true, disabled: true }), /disabled=""/);
  /// 改画面的那几项已经写进脚本了：不摆一排点不动的，直接收起来。自己写的口播稿也一样，改台词在脚本里改
  for (const gone of ["streamlined-generation-mode", "hook-angles", "商品尺寸", "director-script-input"]) {
    assert.ok(before.includes(gone), gone);
    assert.ok(!after.includes(gone), gone);
  }

  const studio = readFileSync("src/components/video-generation/streamlined-video-studio.tsx", "utf8");
  /// 只在提交途中锁
  assert.match(studio, /const locked = busy === "storyboard" \|\| busy === "dispatch";/);
  assert.match(studio, /<MoreOptions[\s\S]*?disabled=\{locked\}[\s\S]*?onChange=\{form\.choose\}\s+scriptWritten=\{run !== null\}/);
  /// 改这些设置只动表单，碰不到故事板那一轮
  const form = readFileSync("src/components/video-generation/use-create-form.ts", "utf8");
  assert.doesNotMatch(form, /storyboard|useStoryboardRound|setRun/i);
  assert.match(studio, /data-testid="finishing-editable-hint"/);
});
