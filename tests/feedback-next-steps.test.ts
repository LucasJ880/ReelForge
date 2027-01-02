import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { feedbackNextSteps } from "../src/lib/library/feedback-next-steps";
import { detectHookAngle, HOOK_ANGLES, stripHookAngle } from "../src/lib/create/hook-angles";
import { LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { withOldOpeningSentence } from "./helpers/old-opening-sentence";

/**
 * 2026-11-10：不满意之后原来只有一句固定的话，让商家自己在页面上找「重做这一段」。
 * 现在按原因把人指到能解决它的动作上，先便宜的后贵的；这条成片做不了的动作不出现。
 */
const ALL = { restitch: true, redo_segment: true, make_another: true };

test("按原因给下一步：字幕 → 只重新合成；商品 / 动作 → 重做一段；没按描述拍 → 再做一条", () => {
  assert.deepEqual(feedbackNextSteps(["voice_caption"], ALL), ["restitch"]);
  assert.deepEqual(feedbackNextSteps(["product_mismatch"], ALL), ["redo_segment", "make_another"]);
  assert.deepEqual(feedbackNextSteps(["unnatural_motion"], ALL), ["redo_segment", "make_another"]);
  assert.deepEqual(feedbackNextSteps(["off_brief"], ALL), ["make_another"]);
  assert.deepEqual(feedbackNextSteps(["other"], ALL), ["make_another"]);
  assert.deepEqual(feedbackNextSteps([], ALL), []);
});

test("多个原因合并去重，顺序固定为便宜的在前，不跟点选先后变", () => {
  assert.deepEqual(feedbackNextSteps(["off_brief", "voice_caption", "product_mismatch"], ALL), ["restitch", "redo_segment", "make_another"]);
  assert.deepEqual(feedbackNextSteps(["product_mismatch", "unnatural_motion"], ALL), ["redo_segment", "make_another"]);
});

test("这条成片做不了的动作不出现（批量条目不能再做一条、不能重拼的不指过去）", () => {
  assert.deepEqual(feedbackNextSteps(["voice_caption"], { ...ALL, restitch: false }), []);
  assert.deepEqual(feedbackNextSteps(["product_mismatch"], { ...ALL, redo_segment: false }), ["make_another"]);
  assert.deepEqual(feedbackNextSteps(["product_mismatch"], { restitch: true, redo_segment: false, make_another: false }), []);
});

test("详情页把下一步接到页内真实的位置；评价面板只在记下不满意后显示", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 2027-01-02：三条路各是折着的一栏（FilmFold），下一步指到那一栏，点了它自己展开
  assert.match(page, /nextTargets=\{\{ restitch: canChange \? "#change" : null, redo_segment: canRedo \? "#again" : null, make_another: canMakeAnother \? "#another" : null \}\}/);
  for (const id of ["change", "again", "another"]) assert.match(page, new RegExp(`<FilmFold id="${id}"`));
  const fold = readFileSync("src/components/library/film-fold.tsx", "utf8");
  assert.match(fold, /if \(window\.location\.hash !== `#\$\{id\}` \|\| !fold\.current\) return;\s*fold\.current\.open = true;/);
  assert.match(fold, /window\.addEventListener\("hashchange", reveal\)/);
  const panel = readFileSync("src/components/library/video-feedback-panel.tsx", "utf8");
  assert.match(panel, /nextTargets && saved\?\.rating === "down" && !downDirty/);
  assert.match(panel, /data-testid="feedback-next-steps"/);
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).library.feedback;
    assert.ok(copy.nextTitle.length > 0);
    assert.deepEqual(Object.keys(copy.nextSteps).sort(), ["make_another", "redo_segment", "restitch"]);
  }
  /// 只重新合成是不扣额度的：按钮上写明，商家才敢点
  const free = { "en-US": /free/, "fr-CA": /gratuit/, "zh-CN": /不算条数/ };
  for (const locale of LOCALES) assert.match(getPlatformCopy(locale).library.feedback.nextSteps.restitch, free[locale]);
});

test("换个开头再做一条：详情页四个入口带着 hook 回创作页，创作页把带回的描述换上这个开头", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 2027-01-02：四颗按钮并成「再做一条」里的一个下拉，和语言一起选；地址怎么拼见 create-other-language.test.ts
  assert.match(page, /<MakeAnotherForm videoId=\{item\.id\}/);
  const form = readFileSync("src/components/library/make-another-form.tsx", "utf8");
  assert.match(form, /\{HOOK_ANGLES\.map\(\(angle\) => \(\s*<option key=\{angle\.id\} value=\{angle\.id\}>\{angle\[locale\]\.label\}<\/option>/);
  assert.match(form, /makeAnotherHref\(videoId, \{ language: nextLanguage, hook: hook \|\| null, go: videosLeft \}\)/);
  const create = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  /// 2027-01-01：开头不再塞进描述里，单独放进「换个开头」那一格交给写手；旧描述末尾带着的那句认出来挪过去，商家只看到自己的话
  assert.match(
    create,
    /openingAngle: \(retryPrefill && HOOK_ANGLE_IDS\.find\(\(id\) => id === hook\)\) \|\| detectHookAngle\(described\),/,
    "只和 retry 一起生效；认不出的 hook 当作没带",
  );
  assert.match(create, /prompt: resume \? "" : stripHookAngle\(described\),/, "点名接着做某一份脚本时，描述跟着那份脚本来");
  for (const angle of HOOK_ANGLES) {
    const described = withOldOpeningSentence("这只保温杯通勤用。", angle.id, "zh");
    assert.equal(detectHookAngle(described), angle.id);
    assert.equal(stripHookAngle(described), "这只保温杯通勤用。");
  }
});
