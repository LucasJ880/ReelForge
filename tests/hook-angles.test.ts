import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MoreOptions } from "@/components/video-generation/more-options";
import { DEFAULT_CREATE_OPTIONS } from "@/lib/create/create-draft";
import { storyboardRequestBody } from "@/lib/create/creation-request";
import { HOOK_ANGLES, applyHookAngle, detectHookAngle, stripHookAngle } from "@/lib/create/hook-angles";
import { LOCALES } from "@/i18n/config";

/**
 * 换个开头（2026-11-10）：在商家描述末尾补一句「开头怎么拍」。守住：只动自己加的那一句、
 * 换角度不叠加、再点一次能还原、真机验证过的两句与压测用的一字不差。
 */
const STORY = "橄榄色蜡帆布卷口背包，黑色卡扣、皮质包边。拍一个人在山路上停下来，从包里拿出外套穿上。";

test("加一个开头方向：补在描述最后、另起一行；能认出来", () => {
  const next = applyHookAngle(STORY, "pain", "zh");
  assert.equal(next, `${STORY}\n${HOOK_ANGLES[0]["zh-CN"].direction}`);
  assert.equal(detectHookAngle(next), "pain");
  assert.equal(detectHookAngle(STORY), null);
});

test("换角度不叠加：先去掉原来的再加新的；再点一次（null）还原成商家自己写的", () => {
  const pain = applyHookAngle(STORY, "pain", "zh");
  const result = applyHookAngle(pain, "result", "zh");
  assert.equal(detectHookAngle(result), "result");
  assert.ok(!result.includes(HOOK_ANGLES[0]["zh-CN"].direction));
  assert.equal(applyHookAngle(result, null, "zh"), STORY);
  assert.equal(stripHookAngle(result), STORY);
  /// 中文界面加的，切到英文界面再换也能去干净
  const english = applyHookAngle(pain, "detail", "en");
  assert.equal(english, `${STORY}\n${HOOK_ANGLES[2]["en-US"].direction}`);
});

test("描述为空不加；加了会超过字数上限就原样返回", () => {
  assert.equal(applyHookAngle("", "pain", "zh"), "");
  assert.equal(applyHookAngle("   ", "result", "zh"), "");
  const long = "字".repeat(3990);
  assert.equal(applyHookAngle(long, "pain", "zh"), long);
});

test("商家自己写的内容一个字不动（包括中间的换行）", () => {
  const story = "第一段：商品是什么。\n\n第二段：想怎么拍。";
  const withAngle = applyHookAngle(story, "contrast", "zh");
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
  assert.equal(applyHookAngle(soak, "result", "zh"), `${STORY}\n${HOOK_ANGLES[1]["zh-CN"].direction}`);
  const own = `${STORY}\n开头钩子（我自己想的）：先拍下雨。`;
  assert.equal(stripHookAngle(own), own);
});

test("四种开头每种界面语言都有名字和一句说明，同一种语言里名字不重复", () => {
  for (const locale of LOCALES) {
    for (const angle of HOOK_ANGLES) assert.match(angle[locale].direction, /[.。]$/u, `${locale} ${angle.id}`);
    assert.equal(new Set(HOOK_ANGLES.map((angle) => angle[locale].label)).size, HOOK_ANGLES.length, locale);
  }
});
