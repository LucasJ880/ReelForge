import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { type TestContext } from "node:test";

import { db } from "../src/lib/db";
import { loadCreateRetryPrefill } from "../src/lib/services/create-retry-prefill-service";
import { writeDirectorScriptForStoryboard } from "../src/lib/video-generation/director-line";
import { WRAPS_FR_INPUT, wrapsFrenchDraft } from "./fixtures/director-drafts-canada";
import { approvedStoryboard, openingFrame } from "./helpers/film-dispatch";
import {
  dispatchVideoForBrief,
  pollRunningJobs,
  pollRunningJobsOrderBy,
  pollRunningJobsWhere,
} from "../src/lib/services/video-service";

/**
 * 单条创作路径（round 1025 · A2 3.2 / 3.4 / 3.5 / 3.6）。全部 monkey-patch Prisma，零计费。
 */

function patch(
  t: TestContext,
  model: Record<string, unknown>,
  patches: Record<string, unknown>,
) {
  const originals: Record<string, unknown> = {};
  for (const key of Object.keys(patches)) {
    originals[key] = model[key];
    model[key] = patches[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) model[key] = originals[key];
  });
}

test("pollRunningJobs 只轮询单条任务，按最久没查过（从未查过的最先）排序", async (t) => {
  const where = pollRunningJobsWhere();
  assert.equal(where.batchJobId, null, "batch jobs are driven by the batch tick, not this poller");
  assert.deepEqual(where.status, { in: ["QUEUED", "RUNNING"] });
  assert.deepEqual(where.externalJobId, { not: null });
  const orderBy = pollRunningJobsOrderBy();
  assert.deepEqual(orderBy[0], { lastCheckedAt: { sort: "asc", nulls: "first" } });

  const calls: Array<Record<string, unknown>> = [];
  patch(t, db.videoJob as unknown as Record<string, unknown>, {
    findMany: async (args: Record<string, unknown>) => {
      calls.push(args);
      return [];
    },
  });
  assert.deepEqual(await pollRunningJobs(30), { polled: 0, updated: 0 });
  assert.deepEqual(calls[0].where, where);
  assert.deepEqual(calls[0].orderBy, orderBy);
  assert.equal(calls[0].take, 30);
});

test("单条派发：brief 参考图 = 商家实拍在前 + 已确认故事板帧在后", async (t) => {
  let briefReads = 0;
  const briefUpdates: Array<Record<string, unknown>> = [];
  const storyboard = approvedStoryboard();
  patch(t, db.videoBrief as unknown as Record<string, unknown>, {
    findUnique: async () => {
      briefReads += 1;
      // 第一次：dispatchVideoForBrief 读镜头脚本；第二次：分段派发——在这里截断，不碰供应商。
      return briefReads === 1
        ? { id: "brief-1", directorPlan: { segmentPlan: [], directorLine: storyboard.visualReference } }
        : null;
    },
    update: async (args: { data: Record<string, unknown> }) => {
      briefUpdates.push(args.data);
      return {};
    },
  });
  patch(t, db.storyboardRun as unknown as Record<string, unknown>, {
    findUnique: async () => ({ ...storyboard, frames: [openingFrame(storyboard)] }),
  });

  await assert.rejects(dispatchVideoForBrief("brief-1"), /Brief 不存在/);
  assert.equal(briefUpdates.length, 1);
  assert.deepEqual(briefUpdates[0].referenceImageUrls, [
    "https://blob.example.test/owner-1/mug.jpg",
    "https://blob.example.test/owner-1/opening.png",
  ]);
  assert.deepEqual(
    (briefUpdates[0].directorPlan as { referenceLayout?: unknown }).referenceLayout,
    { productPhotoCount: 1, anchorCount: 0, personCount: 0, frameCount: 1, limit: 2 },
    "重试读同一份张数",
  );
});

function retryOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    productInput: { source: "unified_input", rawPrompt: "  Show the blackout shade at golden hour  " },
    rounds: [
      {
        angles: [
          {
            videoBrief: {
              durationSec: 30,
              targetDurationSec: 30,
              aspectRatio: "16:9",
              storyboardRun: {
                userId: "owner-1",
                sourcePrompt: "storyboard prompt",
                durationSec: 30,
                aspectRatio: "16:9",
                inputAssetIds: ["asset-b", "asset-a", "asset-video", "asset-gone"],
              },
            },
          },
        ],
      },
    ],
    ...overrides,
  };
}

test("?retry= 预填只按属主读原订单：产品照片（按原顺序、仅图片、仍归本人）+ 方向", async (t) => {
  const orderWhere: Array<Record<string, unknown>> = [];
  const assetWhere: Array<Record<string, unknown>> = [];
  let order: Record<string, unknown> | null = retryOrder();
  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, {
    findFirst: async (args: { where: Record<string, unknown> }) => {
      orderWhere.push(args.where);
      return order;
    },
  });
  patch(t, db.mediaAsset as unknown as Record<string, unknown>, {
    findMany: async (args: { where: Record<string, unknown> }) => {
      assetWhere.push(args.where);
      return [
        { id: "asset-a", url: "https://a.test/a.jpg", mimeType: "image/jpeg", width: 10, height: 10 },
        { id: "asset-b", url: "https://a.test/b.png", mimeType: "image/png", width: 20, height: 20 },
        { id: "asset-video", url: "https://a.test/v.mp4", mimeType: "video/mp4", width: null, height: null },
      ];
    },
  });

  const prefill = await loadCreateRetryPrefill("order-1", "owner-1");
  assert.equal(orderWhere[0].id, "order-1");
  assert.equal(orderWhere[0].createdById, "owner-1", "someone else's order is never readable");
  assert.equal(orderWhere[0].productCategory, "unified_input");
  assert.equal(assetWhere[0].userId, "owner-1");
  assert.ok(prefill);
  assert.equal(prefill.orderId, "order-1");
  assert.equal(prefill.prompt, "Show the blackout shade at golden hour");
  assert.equal(prefill.durationSec, 30);
  assert.equal(prefill.aspectRatio, "16:9");
  assert.equal(prefill.spokenLanguage, null, "没存过脚本的旧片：语言由创作页去猜");
  assert.deepEqual(prefill.productAssets.map((asset) => asset.id), ["asset-b", "asset-a"]);

  const written = await writeDirectorScriptForStoryboard(
    { ...WRAPS_FR_INPUT, durationSec: 15, spokenLanguage: "fr-CA", jobId: "retry-language" },
    { complete: async () => wrapsFrenchDraft() },
  );
  assert.ok(written.ok);
  const french = retryOrder();
  Object.assign(french.rounds[0]!.angles[0]!.videoBrief.storyboardRun, { visualReference: written.stored });
  order = french;
  assert.equal((await loadCreateRetryPrefill("order-1", "owner-1"))?.spokenLanguage, "fr-CA", "法语片再做一条，还是法语");

  order = null;
  assert.equal(await loadCreateRetryPrefill("order-1", "intruder"), null);
  assert.equal(await loadCreateRetryPrefill("   ", "owner-1"), null);
});

test("?retry= 预填：故事板不属于本人时不带素材；历史订单只带方向", async (t) => {
  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, {
    findFirst: async () =>
      retryOrder({
        rounds: [
          {
            angles: [
              {
                videoBrief: {
                  durationSec: 20,
                  targetDurationSec: 20,
                  aspectRatio: "4:5",
                  storyboardRun: {
                    userId: "someone-else",
                    sourcePrompt: "x",
                    durationSec: 20,
                    aspectRatio: "4:5",
                    inputAssetIds: ["asset-a"],
                  },
                },
              },
            ],
          },
        ],
      }),
  });
  let assetQueries = 0;
  patch(t, db.mediaAsset as unknown as Record<string, unknown>, {
    findMany: async () => {
      assetQueries += 1;
      return [];
    },
  });
  const prefill = await loadCreateRetryPrefill("order-1", "owner-1");
  assert.ok(prefill);
  assert.deepEqual(prefill.productAssets, []);
  assert.equal(assetQueries, 0);
  assert.equal(prefill.durationSec, null, "unsupported durations are not forced into the form");
  assert.equal(prefill.aspectRatio, null);
});

/// 这个出口现在叫「改描述，重写脚本」，先问一句；请求本身在 round-request.ts，用真的调用来守
test("创作台丢掉一份脚本走服务端真取消，再清浏览器里的幂等键", async () => {
  const studio = await readFile("src/components/video-generation/create-studio.tsx", "utf8");
  const discard = studio.slice(studio.indexOf("async function discardRound()"), studio.indexOf("/** 表单回到空白"));
  /// 顺序：服务端停成了 → 清键 → 才退回表单；停不成就停在原地说明原因，不假装取消了
  const order = ["await cancelRound(run.id);", "closeRound(run.id);", "round.clear();", "} catch (error) {"].map((step) => discard.indexOf(step));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), discard);
  assert.match(discard.slice(order[3]), /setNotice\(noticeFromError\(error, locale, copy\.discardFailed\)\);/);
  assert.match(
    studio,
    /function closeRound\(runId: string\) \{\s+markStoryboardRunDismissed\(deviceStorage\(\), runId\);\s+saveScriptChoices\(deviceStorage\(\), userId, runId, null\);\s+forgetFilmOrder\(userId, runId\);\s+script\.forget\(\);/,
    "写脚本和出片两把键都清",
  );
  const { cancelRound } = await import("../src/lib/create/round-request");
  const calls: string[] = [];
  const answer = (status: number, body: unknown) => ({
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      return Response.json(body, { status });
    }) as unknown as typeof fetch,
    sleep: async () => undefined,
    now: () => 0,
    online: async () => undefined,
  });
  await cancelRound("run/1", answer(200, { ok: true, run: { id: "run/1", status: "CANCELLED" } }));
  assert.deepEqual(calls, ["POST /api/video-generation/storyboards/run%2F1/cancel"]);
  await assert.rejects(cancelRound("run-1", answer(409, { ok: false, code: "STORYBOARD_IN_DISPATCH" })), "停不成要抛出来");
  // 别处取消的 run 不再出现在面板里，也不会被静默恢复。
  const round = await readFile("src/components/video-generation/use-storyboard-round.ts", "utf8");
  assert.match(round, /if \(next\.status === "CANCELLED"\) \{\s+clear\(\);\s+onGone\(next\.id\);\s+return;/);
  /// 点名接着做的那一份也走同一个口子（round.take）：已取消的不会留在页面上
  assert.match(studio.slice(studio.indexOf("function openRound("), studio.indexOf("/** 「帮我写")), /round\.take\(found\);/);
});

test("故事板路由：取消入口 auth → 认 id → service；创建与重做计入用户限流", async () => {
  const [cancelRoute, createRoute, regenerateRoute] = await Promise.all([
    readFile("src/app/api/video-generation/storyboards/[id]/cancel/route.ts", "utf8"),
    readFile("src/app/api/video-generation/storyboards/route.ts", "utf8"),
    readFile("src/app/api/video-generation/storyboards/[id]/frames/[frameId]/regenerate/route.ts", "utf8"),
  ]);
  assert.match(cancelRoute, /export async function POST/);
  assert.match(cancelRoute, /requireAuth\(\)/);
  /// 不像 id 的直接答「没有这条」（path-id-routes.test.ts），不进查询
  assert.match(cancelRoute, /cancelStoryboardRun\(storyboardPathId\(id\), guard\.session\.user\.id\)/);
  assert.match(createRoute, /userInitiated: true/);
  assert.match(regenerateRoute, /userInitiated: true/);
});

test("/app/create 读 ?retry= 并按属主预填；有预填时不做故事板静默恢复", async () => {
  const [page, studio] = await Promise.all([
    readFile("src/app/(platform)/app/create/page.tsx", "utf8"),
    readFile("src/components/video-generation/create-studio.tsx", "utf8"),
  ]);
  assert.match(page, /retry\?: string/);
  assert.match(page, /const userId = session\.user\.id;/);
  assert.match(page, /loadCreateRetryPrefill\(retry, userId\)/);
  /// 2027-01-01：成品页「同一条片换种语言」带来的 lang 排在最前；只和 retry 一起生效
  assert.match(page, /const newLanguage = retryPrefill \? knownSpokenLanguage\(lang\) : null;/);
  assert.match(page, /spokenLanguage: newLanguage \?\? retryPrefill\?\.spokenLanguage \?\? machinePrefill\?\.spokenLanguage \?\? null,/);
  /// 从哪个入口来的写进 origin（草稿按它分开放）。没点名的旧脚本一概不带回来，带着素材进来的更不会被它盖掉
  assert.match(page, /: retryPrefill\s+\? `retry:\$\{retryPrefill\.orderId\}/);
  assert.match(studio, /if \(!resumeRunId \|\| run !== null\) return;/);
  /// 2027-01-02：那条片的风格和画面上加的那几样也带来（以前换成法语再做一条，风格回到自动、Logo 和落款都没了）
  assert.match(page, /styleTemplateId: directorStyle\(styleTemplate\)\?\.id \?\? retryPrefill\?\.styleTemplateId \?\? null,/);
  assert.match(page, /\.\.\.retryPrefill\?\.finishing,\s+\};/);
  /// 带着 go=1 过来（成片页「换一种语言 / 换个开头」）：到了自己开始写，只一次，开始时把它从地址里拿掉
  assert.match(page, /autoStart=\{retryPrefill !== null && go === "1"\}/);
  assert.match(studio, /if \(autoStart && !autoStarted\.current && step\.kind === "write"\) \{\s+autoStarted\.current = true;\s+showInAddress\(null\);\s+void writeScript\(true\);/);
});
