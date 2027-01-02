import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LOCALES } from "../src/i18n/config";
import {
  loadDismissedStoryboardRunIds,
  markStoryboardRunDismissed,
  unmarkStoryboardRunDismissed,
} from "../src/lib/create/dismissed-rounds";
import { count, openingFrame, renderScriptStep } from "./helpers/create-page";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const STUDIO = read("src/components/video-generation/create-studio.tsx");
const between = (from: string, to: string) => STUDIO.slice(STUDIO.indexOf(from), STUDIO.indexOf(to));
const DISCARD = between("async function discardRound()", "/** 表单回到空白");
const LEAVE = between("function leaveRound(", "/** 接着做一份脚本");

/**
 * 2026-07-29：供应商（Shuyu）视频线路故障时，单条创作页只能反复重试 ——
 * `markStoryboardRunDismissed` 早就写好却没有任何调用点，用户被永久钉在失败的那一轮。
 * 任何任务都必须有「取消这一轮」的出口。
 *
 * 2027-01-02：这个出口现在叫它真做的事，「改描述，重写脚本」，在脚本上面那一行，不管哪种状态都在，按下先问一句；
 * 旁边是「先放着，做另一条」。
 */
test("脚本打开时总有退路：还在画、没画成、可以挑了、已经确认，每种状态都有「改描述，重写脚本」", () => {
  // 2026-10-25（round 1025 · A2 3.2）：取消先走服务端真取消，再清本地，所以是 async。
  assert.ok(DISCARD.startsWith("async function discardRound()"));
  for (const [status, frame] of [
    ["GENERATING", { status: "PROCESSING", imageUrl: null }],
    ["FAILED", { status: "FAILED", imageUrl: null, canRegenerate: false }],
    ["AWAITING_APPROVAL", {}],
    ["APPROVED", {}],
  ] as const) {
    const panel = renderScriptStep({ status, openingCandidates: 1, frames: [openingFrame(frame)] });
    assert.equal(count(panel, 'data-testid="change-description"'), 1, status);
  }
  /// 那一行上的和「重画不了」时最底下那颗，走的是同一个确认框
  assert.match(STUDIO, /onChangeDescription=\{\(\) => setDiscard\("asking"\)\}/);
  assert.match(STUDIO, /case "restart":\s+return setDiscard\("asking"\);/);
  assert.equal(count(STUDIO, "onConfirm={() => void discardRound()}"), 1);
});

test("丢掉这份脚本会清掉幂等键，避免下一份回放失败的旧提交", () => {
  const close = between("function closeRound(runId: string) {", "/** 按钮：永远做下一步");
  assert.match(close, /markStoryboardRunDismissed\(deviceStorage\(\), runId\)/);
  assert.match(close, /saveScriptChoices\(deviceStorage\(\), userId, runId, null\)/);
  assert.match(close, /forgetFilmOrder\(userId, runId\)/);
  assert.match(close, /script\.forget\(\)/);
  assert.match(DISCARD, /closeRound\(run\.id\)/, "discardRound 必须复用 closeRound 的清理");
});

test("丢掉脚本后照片和描述都留着，成了空白页的草稿（只清这一份脚本的运行态）", () => {
  assert.deepEqual(DISCARD.match(/form\.\w+\(/g), ["form.continueAsBlank("], "表单里的字和照片一样都不碰");
  assert.match(DISCARD, /round\.clear\(\)/);
  const round = read("src/components/video-generation/use-storyboard-round.ts");
  const clear = round.slice(round.indexOf("function clear()"), round.indexOf("/** 换上服务端给的最新样子"));
  for (const gone of ["setRun(null)", "setPickedOrdinal(null)", "setDrafts({})"]) assert.ok(clear.includes(gone), gone);
});

/// 2027-01-01：同时准备两件商品的人，以前只有「放弃」一条路。先放着不等于放弃：那份脚本不取消、留在成品库里等他回来
test("「先放着，做另一条」：那份脚本不取消，挑的画面和设置也留着；表单回到空白，说一句它在哪、怎么回去", () => {
  for (const locale of LOCALES) {
    assert.equal(count(renderScriptStep({}, { locale }), 'data-testid="keep-for-later"'), 1, locale);
  }
  assert.match(LEAVE, /round\.clear\(\);\s+form\.clear\(\);/);
  assert.match(LEAVE, /setAside\(runId \? \{ kept: runId \} : null\);/);
  assert.doesNotMatch(LEAVE, /cancelRound|discardRound|closeRound|saveScriptChoices/);
  assert.match(STUDIO, /interpolate\(copy\.kept, \{ days: UNFINISHED_KEPT_DAYS \}\)\} <NoteLink href=\{`\/app\/create\?resume=\$\{encodeURIComponent\(aside\.kept\)\}`\}>/);

  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  markStoryboardRunDismissed(storage, "run-1");
  markStoryboardRunDismissed(storage, "run-2");
  assert.deepEqual(loadDismissedStoryboardRunIds(storage), ["run-2", "run-1"]);
  unmarkStoryboardRunDismissed(storage, "run-1");
  assert.deepEqual(loadDismissedStoryboardRunIds(storage), ["run-2"]);
  assert.match(between("function openRound(", "/** 「帮我写"), /unmarkStoryboardRunDismissed\(deviceStorage\(\), found\.id\)/);
});
