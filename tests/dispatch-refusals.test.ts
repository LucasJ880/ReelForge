import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { executeVideoDispatch } from "../src/lib/services/video-dispatch-runner";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import type { Row } from "./helpers/film-db";
import { installDispatch, OWNER } from "./helpers/film-dispatch";

/**
 * 提交出片时明确说「不行」的两种情形：都在登记、扣额度和交给供应商之前回答，并且说得出是哪里不行。
 * 真的派发核心，供应商和数据库是替身，零计费。
 */

async function press(t: TestContext, change: (request: Row) => Row) {
  const film = installDispatch(t);
  const request = buildMachineDispatchRequest({
    prompt: "A speckled clay mug", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["asset-1"], styleTemplateId: null,
  });
  const response = await executeVideoDispatch({
    actor: OWNER,
    idempotencyKeyHeader: "press-refused-1",
    body: { request: change(request as Row), storyboardRunId: "storyboard-1" },
  });
  return { film, status: response.status, body: (await response.json()) as Row };
}

function nothingStarted(film: ReturnType<typeof installDispatch>) {
  assert.equal(film.store.videoDispatchRequest.length, 0, "没有登记");
  assert.equal(film.store.usageLog.length, 0, "没有扣额度");
  assert.equal(film.submits.length, 0, "没有交给供应商");
}

test("片尾落款写得不对：答复说出是哪一格、为什么，不是笼统的一句", async (t) => {
  const tooLong = await press(t, (request) => ({ ...request, signoff: { enabled: true, brandName: "Maple & Moss", cta: "x".repeat(60) } }));
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.code, "VALIDATION_FAILED");
  assert.equal(tooLong.body.field, "signoff_cta");
  assert.equal(tooLong.body.problem, "cta_too_long");
  assert.equal(tooLong.body.error, "片尾落款的行动指引太长，请改短一些。", "说得出是哪一行、怎么改，不是规则里的半句话");
  nothingStarted(tooLong.film);
});

test("片尾落款开着却没有品牌名、或者品牌名太长：指到品牌名那一格", async (t) => {
  const missing = await press(t, (request) => ({ ...request, signoff: { enabled: true, brandName: "  " } }));
  assert.deepEqual([missing.body.field, missing.body.problem, missing.body.error], ["signoff_brand", "brand_missing", "开启片尾落款要填品牌名。"]);
  const long = await press(t, (request) => ({ ...request, signoff: { enabled: true, brandName: "枫".repeat(30) } }));
  assert.deepEqual([long.body.field, long.body.problem, long.body.error], ["signoff_brand", "brand_too_long", "片尾落款的品牌名太长，请改短一些。"]);
});

test("别的地方不对时不怪到落款头上", async (t) => {
  const refused = await press(t, (request) => ({ ...request, rawPrompt: "", signoff: { enabled: true, brandName: "Maple & Moss" } }));
  assert.equal(refused.body.code, "VALIDATION_FAILED");
  assert.equal("field" in refused.body, false);
  assert.equal("problem" in refused.body, false);
});

test("30 秒的片带着一段放不进去的上传片段：明确拒绝，不悄悄丢掉", async (t) => {
  const refused = await press(t, (request) => ({
    ...request,
    selectedDuration: 30,
    attachments: [...request.attachments, { ...request.attachments[0], assetId: "clip-1", inferredRole: "ad_clip", userAssignedRole: null, fileName: "shop.mp4" }],
  }));
  assert.equal(refused.status, 422);
  assert.equal(refused.body.code, "VALIDATION_FAILED");
  assert.match(refused.body.error, /片段/u);
  nothingStarted(refused.film);
});
