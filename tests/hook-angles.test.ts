import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MoreOptions } from "@/components/video-generation/more-options";
import { DEFAULT_CREATE_OPTIONS } from "@/lib/create/create-draft";
import { storyboardRequestBody } from "@/lib/create/creation-request";
import { HOOK_ANGLES, detectHookAngle, stripHookAngle } from "@/lib/create/hook-angles";
import { LOCALES } from "@/i18n/config";
import { withOldOpeningSentence } from "./helpers/old-opening-sentence";

/**
 * 换个开头（2026-11-10）：以前在商家描述末尾补一句「开头怎么拍」，现在单独一项交给写手。
 * 守住：旧描述里的那一句认得出、去得掉，商家自己写的一个字不动。
 */
const STORY = "橄榄色蜡帆布卷口背包，黑色卡扣、皮质包边。拍一个人在山路上停下来，从包里拿出外套穿上。";

test("以前补在描述末尾的那一句：四种开头、中英两种都认得出，去掉之后就是商家自己写的", () => {
  for (const angle of HOOK_ANGLES) {
    for (const language of ["zh", "en"] as const) {
      const old = withOldOpeningSentence(STORY, angle.id, language);
      assert.equal(detectHookAngle(old), angle.id);
      assert.equal(stripHookAngle(old), STORY);
    }
  }
  assert.equal(detectHookAngle(STORY), null);
});

test("商家自己写的内容一个字不动（包括中间的换行）", () => {
  const story = "第一段：商品是什么。\n\n第二段：想怎么拍。";
  const withAngle = withOldOpeningSentence(story, "contrast", "zh");
  assert.ok(withAngle.startsWith(story));
  assert.equal(stripHookAngle(withAngle), story);
});

/// 2026-12-31 改了：以前创作页把那一句补进描述里，写手常常没当回事；现在单独一栏交给写手，描述一个字不动
test("创作页：选的开场单独交给 AI 导演，描述一个字不动；没选就不带；脚本写好之后不再出现", () => {
  const body = (openingAngle: "detail" | null) =>
    storyboardRequestBody({ prompt: STORY, photos: [], options: { ...DEFAULT_CREATE_OPTIONS, openingAngle }, spokenLanguage: "zh-CN" }, null);
  assert.equal(body("detail").openingAngle, "detail");
  assert.equal(body("detail").prompt, STORY);
  assert.equal("openingAngle" in body(null), false);

  const settings = (scriptWritten: boolean) =>
    renderToStaticMarkup(
      React.createElement(MoreOptions, {
        options: DEFAULT_CREATE_OPTIONS,
        spokenLanguage: "zh-CN",
        locale: "zh-CN",
        disabled: false,
        logoUrl: null,
        brandNameMissing: false,
        onChange: () => {},
        scriptWritten,
        prompt: STORY,
        onPromptChange: () => {},
      }),
    );
  assert.match(settings(false), /data-testid="hook-angles"/);
  assert.doesNotMatch(settings(true), /data-testid="hook-angles"/);
});

test("压测脚本出的片带「开头钩子（痛点开场）：」引子：也认得出、去掉时不留半截；引子后面跟着商家自己的字就不动", () => {
  const soak = `${STORY}\n开头钩子（痛点开场）：${HOOK_ANGLES[0]["zh-CN"].direction}`;
  assert.equal(detectHookAngle(soak), "pain");
  assert.equal(stripHookAngle(soak), STORY);
  const own = `${STORY}\n开头钩子（我自己想的）：先拍下雨。`;
  assert.equal(stripHookAngle(own), own);
});

test("四种开头每种界面语言都有名字和一句说明，同一种语言里名字不重复", () => {
  for (const locale of LOCALES) {
    for (const angle of HOOK_ANGLES) assert.match(angle[locale].direction, /[.。]$/u, `${locale} ${angle.id}`);
    assert.equal(new Set(HOOK_ANGLES.map((angle) => angle[locale].label)).size, HOOK_ANGLES.length, locale);
  }
});
