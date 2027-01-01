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
import { count, openingFrame, renderStoryboardPanel } from "./helpers/create-page";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const STUDIO = read("src/components/video-generation/streamlined-video-studio.tsx");
const between = (from: string, to: string) => STUDIO.slice(STUDIO.indexOf(from), STUDIO.indexOf(to));
const DISCARD = between("async function discardRound()", "/** 先放着这一轮");
const SET_ASIDE = between("function setRoundAside(", "/** 接着做那一轮");

/**
 * 2026-07-29：供应商（Shuyu）视频线路故障时，单条创作页只能反复重试 ——
 * `markStoryboardRunDismissed` 早就写好却没有任何调用点，用户被永久钉在失败的那一轮。
 * 任何任务都必须有「取消这一轮」的出口。
 *
 * 2027-01-01：原来同一件事有三枚按钮（失败提示条上的「取消这一轮」、面板上的「取消这一轮」和「修改创作方向」），
 * 现在合成面板里的一枚「放弃这份脚本」，不管哪种状态都在，按下先问一句。
 */
test("单条创作页提供取消这一轮的出口：还在画、没画成、可以挑了、已经确认，每种状态都有", () => {
  // 2026-10-25（round 1025 · A2 3.2）：取消先走服务端真取消，再清本地，所以是 async。
  assert.ok(DISCARD.startsWith("async function discardRound()"));
  for (const [status, frame] of [
    ["GENERATING", { status: "PROCESSING", imageUrl: null }],
    ["FAILED", { status: "FAILED", imageUrl: null, canRegenerate: false }],
    ["AWAITING_APPROVAL", {}],
    ["APPROVED", {}],
  ] as const) {
    const panel = renderStoryboardPanel({ status, openingCandidates: 1, frames: [openingFrame(frame)] });
    assert.equal(count(panel, 'data-testid="discard-round"'), 1, status);
  }
  /// 面板那枚和「重画不了，重新写一份」的大按钮，走的是同一个确认框
  assert.match(STUDIO, /onDiscard=\{\(\) => setDiscard\("asking"\)\}/);
  assert.match(STUDIO, /case "restart":\s+return setDiscard\("asking"\);/);
  assert.equal(count(STUDIO, "onConfirm={() => void discardRound()}"), 1);
});

test("取消这一轮会清掉幂等键，避免下一轮回放失败的旧提交", () => {
  const forget = between("function forgetRound(runId: string) {", "function dismissOffer()");
  assert.match(forget, /markStoryboardRunDismissed\(deviceStorage\(\), runId\)/);
  assert.match(forget, /keepAttempt\(SCRIPT_ATTEMPT, null\)/);
  assert.match(forget, /keepAttempt\(FILM_ATTEMPT, null\)/);
  assert.match(DISCARD, /forgetRound\(run\.id\)/, "discardRound 必须复用 forgetRound 的清理");
});

test("取消后保留素材与创作描述（只清这一轮的运行态）", () => {
  assert.doesNotMatch(DISCARD, /form\./, "表单一个字都不碰");
  assert.match(DISCARD, /round\.clear\(\)/);
  const round = read("src/components/video-generation/use-storyboard-round.ts");
  const clear = round.slice(round.indexOf("function clear()"), round.indexOf("/** 换上服务端给的最新样子"));
  for (const gone of ["setRun(null)", "setPickedOrdinal(null)", "setLineEdit(null)"]) assert.ok(clear.includes(gone), gone);
});

/// 2027-01-01：同时准备两件商品的人，以前只有「放弃」一条路。先放着不等于放弃：那一轮不取消、留在成品库里等他回来
test("「先做另一条」：那一轮不取消，表单清空从头填；再回来接着做之后，照常自动带回", () => {
  for (const locale of LOCALES) {
    assert.equal(count(renderStoryboardPanel({}, { locale }), 'data-testid="set-round-aside"'), 1, locale);
  }
  assert.match(SET_ASIDE, /forgetRound\(runId\);\s+round\.clear\(\);\s+form\.startOver\(\);/);
  assert.doesNotMatch(SET_ASIDE, /cancelRound|discardRound/);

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
  assert.match(between("function resumeRound(", "function startOver()"), /unmarkStoryboardRunDismissed\(deviceStorage\(\), found\.id\)/);
});
