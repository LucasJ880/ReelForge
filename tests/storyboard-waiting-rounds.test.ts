import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import {
  findResumableStoryboardRunForUser,
  findStoryboardRunToResume,
  listPendingStoryboardsForUser,
} from "../src/lib/video-generation/storyboard-service";
import { approvedStoryboard } from "./helpers/film-dispatch";

/**
 * 没走完的故事板留多久、怎么找回来（2026-12-31）：以前过 24 小时就再也找不到，同时有几轮时只认得最近的一轮。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** 按条件真的筛一遍（只认这条查询用到的几种写法，别的直接报错）。 */
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === null || typeof condition !== "object") return (row[key] ?? null) === condition;
    if ("in" in condition) return condition.in.includes(row[key]);
    if ("gte" in condition) return row[key] >= condition.gte;
    if ("path" in condition) return condition.path.reduce((node: Row, step: string) => node?.[step], row[key]) === condition.equals;
    throw new Error(`unsupported condition on ${key}`);
  });
}

function round(id: string, status: string, ageMs: number, overrides: Row = {}): Row {
  const url = `https://blob.example/${id}.png`;
  return {
    id, userId: "owner-1", status, purpose: "single-video-storyboard", approvalPolicy: "MANUAL", durationSec: 15, aspectRatio: "9:16",
    sourcePrompt: `Product ${id}`, inputImageUrls: [`https://blob.example/${id}.jpg`], inputAssetIds: ["asset-1"], personAssetIds: [],
    approvedAt: null, errorCode: null, errorMessage: null, dispatchReservationKey: null, videoBriefId: null, videoJobId: null,
    planningDegradations: [], visualReference: { kind: "director_script", version: 1, openingCandidates: 2, styleTemplateId: "tpl_texture_closeup" },
    updatedAt: new Date(Date.now() - ageMs),
    frames: [
      { id: `${id}-0`, ordinal: 0, attempt: 1, isCurrent: true, status: "SUCCEEDED", submissionState: "ACCEPTED", externalTaskId: "t", outputUrl: url, outputAsset: { id: `${id}-a`, url } },
      { id: `${id}-1`, ordinal: 1, attempt: 1, isCurrent: true, status: "FAILED", submissionState: "REJECTED", externalTaskId: null, outputUrl: null, outputAsset: null },
    ],
    ...overrides,
  };
}

function library(t: TestContext, rows: Row[]) {
  const found = (where: Row) => rows.filter((row) => matches(row, where)).sort((left, right) => right.updatedAt - left.updatedAt);
  const model = db.storyboardRun as unknown as Row;
  const assets = db.mediaAsset as unknown as Row;
  const originals = { findMany: model.findMany, findFirst: model.findFirst, updateMany: model.updateMany, assets: assets.findMany };
  model.findMany = async ({ where, take }: Row) => found(where).slice(0, take);
  model.findFirst = async ({ where }: Row) => found(where)[0] ?? null;
  model.updateMany = async () => ({ count: 1 });
  assets.findMany = async () => [{ id: "asset-1", url: "https://blob.example/p.jpg", mimeType: "image/jpeg", width: 1080, height: 1440 }];
  t.after(() => {
    Object.assign(model, { findMany: originals.findMany, findFirst: originals.findFirst, updateMany: originals.updateMany });
    assets.findMany = originals.assets;
  });
}

test("没拍的一轮留 14 天，画面没画成的也一样（脚本还在，重画就能接着做）；取消的、交去出片的不再提", async (t) => {
  library(t, [
    round("today", "AWAITING_APPROVAL", HOUR),
    round("two-days", "APPROVED", 2 * DAY, { visualReference: { ...approvedStoryboard().visualReference, spokenLanguage: "fr-CA" }, durationSec: 30 }),
    round("thirteen-days", "GENERATING", 13 * DAY),
    round("fifteen-days", "AWAITING_APPROVAL", 15 * DAY),
    round("failed-yesterday", "FAILED", 25 * HOUR),
    round("failed-long-ago", "FAILED", 15 * DAY),
    round("cancelled", "CANCELLED", HOUR),
    round("filming", "APPROVED", HOUR, { videoBriefId: "brief-1" }),
    round("batch", "AWAITING_APPROVAL", HOUR, { videoJobId: "job-1" }),
    round("old-kind", "AWAITING_APPROVAL", HOUR, { visualReference: { photoCount: 2 } }),
    round("not-mine", "AWAITING_APPROVAL", HOUR, { userId: "owner-2" }),
  ]);
  const waiting = await listPendingStoryboardsForUser("owner-1");
  assert.deepEqual(waiting.map((item) => item.id), ["today", "failed-yesterday", "two-days", "thirteen-days"]);
  /// 说哪种语言、多少秒：成品库那一行写着，也按它筛
  assert.deepEqual(waiting.map((item) => [item.language, item.durationSec]), [[null, 15], [null, 15], ["fr-CA", 30], [null, 15]]);
  const { updatedAt, ...first } = waiting[0]!;
  assert.ok(updatedAt instanceof Date);
  assert.deepEqual(first, {
    id: "today", status: "AWAITING_APPROVAL", prompt: "Product today", photoUrl: "https://blob.example/today.jpg", readyFrames: 1, totalFrames: 2,
    language: null, durationSec: 15,
  });
  assert.deepEqual((await listPendingStoryboardsForUser("owner-1", 2)).length, 2);
  assert.deepEqual(await listPendingStoryboardsForUser("nobody"), []);
});

test("接着做：不点名就是最近的一轮，点名的是哪一轮就回哪一轮；别人的、已经交去出片的拿不到", async (t) => {
  library(t, [
    round("mug", "AWAITING_APPROVAL", HOUR),
    round("blanket", "AWAITING_APPROVAL", 3 * DAY),
    round("filming", "APPROVED", HOUR, { videoBriefId: "brief-1" }),
    round("not-mine", "AWAITING_APPROVAL", HOUR, { userId: "owner-2" }),
  ]);
  assert.equal((await findResumableStoryboardRunForUser("owner-1"))?.run.id, "mug");
  const blanket = await findStoryboardRunToResume("owner-1", "blanket");
  assert.equal(blanket?.run.id, "blanket");
  assert.deepEqual(
    { ...blanket?.context, sourceAssets: blanket?.context.sourceAssets.map((asset) => asset.id) },
    { prompt: "Product blanket", durationSec: 15, aspectRatio: "9:16", sourceAssets: ["asset-1"], personAssets: [], styleTemplateId: "tpl_texture_closeup", spokenLanguage: null },
  );
  for (const id of ["filming", "not-mine", "missing"]) assert.equal(await findStoryboardRunToResume("owner-1", id), null, id);
});
