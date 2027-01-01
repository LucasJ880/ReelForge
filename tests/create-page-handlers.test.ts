import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { POST as approve } from "../src/app/api/video-generation/storyboards/[id]/approve/route";
import { POST as dispatch } from "../src/app/api/video-generation/dispatch/route";
import { LOCALE_COOKIE } from "../src/i18n/config";
import { __test__ as authTest } from "../src/lib/auth";
import { db } from "../src/lib/db";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import { __test__ as videoTest } from "../src/lib/services/video-service";
import { chargedAmount, type Row } from "./helpers/film-db";
import { approvedStoryboard, installDispatch, openingFrame, OWNER } from "./helpers/film-dispatch";

/**
 * 创作页最后两步走的那两个接口，从请求收到到答复（2027-01-01 复核）：业务那层早有测试，
 * 中间这一层——选的是哪一张、提交标识取哪个请求头、记下哪种界面语言——以前改错了也没有测试会红。零计费。
 */

const require = createRequire(import.meta.url);
const nextAuthRuntime = require("next-auth/next") as Row;
const nextHeaders = require("next/headers") as Row;

function patch(t: TestContext, target: object, next: Row): void {
  const object = target as Row;
  for (const [key, value] of Object.entries(next)) {
    const original = object[key];
    object[key] = value;
    t.after(() => { object[key] = original; });
  }
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://aivora.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("选第二张开场画面再开拍：出片用的就是这一张，同一个提交标识再来一次只做一条，邮件语言记成页面上这一种", async (t) => {
  const round = approvedStoryboard({ status: "AWAITING_APPROVAL", approvedAt: null });
  round.visualReference = { ...round.visualReference, openingCandidates: 2 };
  const second = { url: "https://blob.example.test/owner-1/opening-2.png" };
  const film = installDispatch(t, [round], {
    storyboardFrame: [
      openingFrame(round),
      openingFrame(round, { id: "frame-2", ordinal: 1, externalTaskId: "image-task-2", outputUrl: second.url, outputAsset: { id: "asset-3", userId: "owner-1", ...second } }),
    ],
    workspace: [{ id: "workspace-1", ownerId: "owner-1" }],
  });
  const sent: Row[] = [];
  videoTest.__setSubmitterForTests(async (order) => {
    sent.push(order as Row);
    return { jobId: "task-1" };
  });
  const savedLocales: Row[] = [];
  authTest.resetAccountStatusCache();
  t.after(() => authTest.resetAccountStatusCache());
  patch(t, nextAuthRuntime, { getServerSession: async () => structuredClone(OWNER) });
  patch(t, db.adminUser, { findUnique: async () => ({ ...OWNER.user, disabledAt: null }) });
  patch(t, db.accountSetting, { upsert: async (args: Row) => savedLocales.push(args.update) });
  patch(t, nextHeaders, {
    cookies: async () => ({ get: (name: string) => (name === LOCALE_COOKIE ? { value: "fr-CA" } : undefined) }),
    headers: async () => new Headers(),
  });

  const chosen = await approve(post("/api/video-generation/storyboards/storyboard-1/approve", { frameId: "frame-2" }), {
    params: Promise.resolve({ id: "storyboard-1" }),
  });
  assert.equal(chosen.status, 200);
  assert.deepEqual(((await chosen.json()) as Row).run.frames.map((frame: Row) => frame.id), ["frame-2"]);

  const body = {
    request: buildMachineDispatchRequest({ prompt: "A speckled clay mug", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["asset-1"], styleTemplateId: null }),
    storyboardRunId: "storyboard-1",
  };
  const press = async () => {
    const answer = await dispatch(post("/api/video-generation/dispatch", body, { "Idempotency-Key": "press-1" }));
    return { status: answer.status, body: (await answer.json()) as Row };
  };
  const first = await press();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(await press(), first);
  assert.equal(film.store.videoDispatchRequest[0].idempotencyKey, "press-1");
  assert.equal(chargedAmount(film.store), 2);
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0]), /opening-2\.png/u);
  assert.doesNotMatch(JSON.stringify(sent[0]), /opening\.png/u, "没选的那张不能出现在片子里");
  assert.deepEqual(savedLocales, [{ locale: "fr-CA" }, { locale: "fr-CA" }]);
});
