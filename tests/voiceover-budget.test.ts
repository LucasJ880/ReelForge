import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DescriptionField } from "../src/components/video-generation/description-field";
import { LOCALES, type Locale } from "../src/i18n/config";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { spokenUnitLimit, type SpokenLanguage } from "../src/lib/video-generation/spoken-language";

/**
 * 2026-11-10：口播稿下面原来只显示「34 / 2000」。2000 是接口上限，15 秒的片写 200 字照样能提交，
 * 成片里说不完才发现。这里守住「按时长提示说不说得完」，并且全站只有一把尺。
 * 2026-12-31：只分中英文的旧尺 voiceover-budget 已删，数目与快慢都从 spoken-language 取（见 spoken-language.test）。
 */

const WORDS = [["zh-CN", "字"], ["en-CA", "word "], ["fr-CA", "mot "]] as const satisfies readonly (readonly [SpokenLanguage, string])[];

/** 创作页口播稿下面那一行（渲染出来的样子）；没写稿子就没有这一行。 */
function lengthHint(script: string, spokenLanguage: SpokenLanguage, durationSec: 15 | 30 = 15, locale: Locale = "zh-CN") {
  const html = renderToStaticMarkup(
    React.createElement(DescriptionField, {
      value: "软软的盖毯，一条 199 元。",
      options: { ...DEFAULT_CREATE_OPTIONS, voiceoverScript: script, durationSec },
      spokenLanguage,
      locale,
      locked: false,
      drafting: false,
      rewritten: false,
      missing: false,
      onChange: () => undefined,
      onChoose: () => undefined,
      onDraft: () => undefined,
      onSubmit: () => undefined,
      onPutBack: () => undefined,
    }),
  );
  const [, fit, text] = /data-fit="(\w+)" data-testid="own-lines-fit"[^>]*>([^<]+)</.exec(html) ?? [];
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
  assert.equal(lengthHint("", "zh-CN"), null);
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
  const field = readFileSync("src/components/video-generation/description-field.tsx", "utf8");
  assert.doesNotMatch(field, /durationSec \* 4|durationSec \* 2\.2/);
  assert.match(field, /data-testid="own-lines-fit"/);
  assert.match(field, /from "@\/lib\/video-generation\/spoken-language"/);
  /// 纯函数模块：客户端组件直接引用，不能带任何依赖
  assert.doesNotMatch(readFileSync("src/lib/video-generation/spoken-language.ts", "utf8"), /^import /mu);
});

test("口播稿写得比接口收得下的还长：一个字不截，说多了多少，也不交出去", () => {
  const html = renderToStaticMarkup(
    React.createElement(DescriptionField, {
      value: "软软的盖毯，一条 199 元。",
      options: { ...DEFAULT_CREATE_OPTIONS, voiceoverScript: "字".repeat(2010) },
      spokenLanguage: "zh-CN",
      locale: "zh-CN",
      locked: false,
      drafting: false,
      rewritten: false,
      missing: false,
      onChange: () => undefined,
      onChoose: () => undefined,
      onDraft: () => undefined,
      onSubmit: () => undefined,
      onPutBack: () => undefined,
    }),
  );
  assert.equal(html.split("字".repeat(2010)).length - 1, 1, "打的字都还在框里");
  assert.doesNotMatch(html, /maxlength="2000"/i);
  assert.match(html, /role="alert"[^>]*>多了 10 个字：最多 2,000 个字。一个字都没删。/);
});

/// 2027-01-02：口播稿比片长说得完的多，只是提醒（AI 导演会缩短，写好之后每句都能改），照样交得出去；真不收的只有超过字符上限
test("口播稿太长是提醒不是报错：提醒色、不标成填错，写明会被缩短；超过字符上限才是错", () => {
  const field = (script: string) => renderToStaticMarkup(
    React.createElement(DescriptionField, {
      value: "软软的盖毯，一条 199 元。", options: { ...DEFAULT_CREATE_OPTIONS, voiceoverScript: script }, spokenLanguage: "en-CA", locale: "en-US",
      locked: false, drafting: false, rewritten: false, missing: false,
      onChange: () => undefined, onChoose: () => undefined, onDraft: () => undefined, onSubmit: () => undefined, onPutBack: () => undefined,
    }),
  );
  const long = field("word ".repeat(80));
  const hint = long.match(/<p[^>]*data-testid="own-lines-fit"[^>]*>[^<]*/u)?.[0] ?? "";
  assert.match(hint, /text-gold/);
  assert.doesNotMatch(hint, /text-danger/);
  assert.match(hint, /the AI director will shorten it to about \d+ words\. You can change every line afterwards\./);
  assert.match(long.match(/<textarea[^>]*id="create-own-lines"[^>]*>/u)?.[0] ?? "", /aria-invalid="false"/);
  assert.match(field("x".repeat(2010)).match(/<textarea[^>]*id="create-own-lines"[^>]*>/u)?.[0] ?? "", /aria-invalid="true"/);
});
