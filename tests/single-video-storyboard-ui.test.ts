import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { redrawFrame } from "../src/lib/create/round-request";
import { STORYBOARD_FRAME_DIRECTION_MAX } from "../src/lib/video-generation/storyboard-frame-inputs";
import { count, openingFrame, renderStoryboardPanel } from "./helpers/create-page";

/// 2027-01-01 创作页拆开了：面板只画画面和脚本，和服务端的往来在 round-request.ts，走到哪一步由大按钮决定。
/// 断言跟着搬到各自的文件；能看渲染结果的就看渲染结果
const STUDIO = "src/components/video-generation/streamlined-video-studio.tsx";
const STORYBOARD = "src/components/video-generation/storyboard-workflow-panel.tsx";
const REQUESTS = "src/lib/create/round-request.ts";

test("single video creation exposes the full Aivora workflow and four-frame approval gate", async () => {
  const [studio, panel, requests, rail, page] = await Promise.all([
    readFile(STUDIO, "utf8"),
    readFile(STORYBOARD, "utf8"),
    readFile(REQUESTS, "utf8"),
    readFile("src/components/video-generation/round-overview.tsx", "utf8"),
    readFile("src/app/(platform)/app/create/page.tsx", "utf8"),
  ]);

  assert.match(rail, /data-testid="creation-workflow-rail"/);
  assert.match(studio, /<WorkflowRail \{\.\.\.railStage\(run, busy\)\}/);
  assert.match(requests, /const STORYBOARDS_URL = "\/api\/video-generation\/storyboards";/);
  /// 先确认（已经确认过的不重复），确认成了才提交，提交带的就是这一轮的编号
  assert.match(studio, /if \(current\.status !== "APPROVED"\) \{\s+current = await approveRound<StoryboardRunView>\(current\.id, frameId\);/);
  assert.match(studio, /if \(await submitFilm\(current\.id\)\) return;/);
  assert.match(studio, /JSON\.stringify\(\{ request: filmRequest\([\s\S]*?\), storyboardRunId \}\)/);
  assert.match(requests, /`\$\{roundUrl\(runId\)\}\/approve`/);
  const html = renderStoryboardPanel({ director: null, openingCandidates: undefined, frames: [openingFrame()] });
  assert.match(html, /data-testid="storyboard-frame-grid"/);
  assert.match(html, /grid-cols-2/);
  assert.match(html, /object-contain/);
  // 模型名可以写（2026-11-17 用户定），供应商名和「合作方」不写；「故事板」是内部叫法，客户看到的是脚本和开场画面
  assert.doesNotMatch(panel, /Shuyu|合作方/);
  assert.match(html, /确认脚本和画面/);
  /// 2026-11-17：客户的「线路」卡收掉了（只有一条线路，供应商名和模型清单不给客户看）
  assert.doesNotMatch(studio, /CustomerRoutePicker/);

  /// 线路只有一条（2026-11-17 直连线路删除）：创作页没有线路选择器，也就没有这两个开关
  assert.doesNotMatch(page, /canSelectVideoRoute|showInternalVideoRoutes/);
  assert.doesNotMatch(studio, /VideoRouteSelector|canSelectVideoRoute/);
});

test("the studio survives refresh: resumes the active storyboard and replays idempotency keys", async () => {
  const studio = await readFile(STUDIO, "utf8");

  // Mount-time resume of the durable server-side run（怎么问、问不到怎么办见 create-round-recovery.test.ts）.
  const opening = studio.slice(studio.indexOf("const onFormOpened = useEffectEvent("), studio.indexOf("const usage ="));
  assert.match(opening, /if \(!opened\) return;[\s\S]*lookBack<ResumableRound>\(onFormOpened\(opened\), controller\.signal\)/);
  assert.doesNotMatch(opening, /requestFilm|requestRound|submitFilm|writeScript|makeFilm/, "打开页面只看，不替商家提交");
  // 商家已经动手填了别的，就不拿旧的一轮盖掉
  assert.match(studio, /formTouched: form\.touched \|\| !form\.empty/);
  // Refresh + resubmit must replay the same idempotency key, never double-bill.
  assert.match(studio, /"aivora\.storyboard-attempt\.v1"/);
  assert.match(studio, /"aivora\.dispatch-attempt\.v1"/);
  for (const attempt of ["SCRIPT_ATTEMPT", "FILM_ATTEMPT"]) {
    assert.ok(studio.includes(`attemptFor(loadStoredAttempt(deviceStorage(), attemptKey(${attempt})), body)`), attempt);
  }
  // 回来没找到那份脚本时键也留着：再点一次还是同一次提交，其实写成了的就拿回那一份
  const waiting = studio.slice(studio.indexOf("async function awaitScript("), studio.indexOf("function cancelWriting()"));
  assert.match(waiting, /if \(written\) \{\s+keepAttempt\(SCRIPT_ATTEMPT, null\);/);
  assert.equal(waiting.split("keepAttempt(SCRIPT_ATTEMPT, null)").length - 1, 2, "另一处是服务端明确说没写成");
  // Deliberately exiting a storyboard must not resurrect it on the next visit.
  assert.match(studio, /markStoryboardRunDismissed/);
  // A frame with an unresolved billing acknowledgement stays locked in the UI.
  const failed = (canRegenerate: boolean) => renderStoryboardPanel({
    status: "FAILED", canApprove: false, openingCandidates: 1, frames: [openingFrame({ status: "FAILED", imageUrl: null, canRegenerate })],
  });
  assert.equal(count(failed(false), 'id="create-redraw-'), 0);
  assert.equal(count(failed(true), 'id="create-redraw-'), 1);
});

test("P05-A：重做这一帧带 body——可选补充要求（≤1000 字）与参考图（≤5 张，只给产品图）", async () => {
  const [studio, panel] = await Promise.all([
    readFile(STUDIO, "utf8"),
    readFile(STORYBOARD, "utf8"),
  ]);
  const sent: Array<[string, unknown]> = [];
  await redrawFrame("run 1", "frame/2", { promptOverride: "再近一点", sourceAssetIds: ["asset-1"] }, {
    fetch: (async (url: string, init?: RequestInit) => {
      sent.push([url, JSON.parse(init?.body as string)]);
      return Response.json({ ok: true, run: { frames: [] } });
    }) as unknown as typeof fetch,
    sleep: async () => undefined,
    now: () => 0,
    online: async () => undefined,
  });
  assert.deepEqual(sent, [[
    "/api/video-generation/storyboards/run%201/frames/frame%2F2/regenerate",
    { promptOverride: "再近一点", sourceAssetIds: ["asset-1"] },
  ]]);
  assert.match(studio, /referenceOptions=\{content\.photos\.map\(\(photo\) => \(\{ assetId: photo\.assetId \?\? photo\.id/);
  assert.equal(STORYBOARD_FRAME_DIRECTION_MAX, 1000);
  assert.match(panel, /maxLength=\{STORYBOARD_FRAME_DIRECTION_MAX\}/);
  assert.match(panel, /STORYBOARD_FRAME_SOURCE_ASSETS_MAX/);
  assert.match(panel, /aria-pressed=\{pressed\}/);
  assert.match(panel, /重做前补充要求/);
  // 共享上限来自纯数据模块，'use client' 面板不引服务端 service
  assert.doesNotMatch(panel, /storyboard-service/);
});

test("creation uploads skip AI classification while retaining server-side security upload", async () => {
  const [photos, uploadAssets, uploadRoute] = await Promise.all([
    readFile("src/components/video-generation/use-product-photos.ts", "utf8"),
    readFile("src/components/personal/upload-assets.ts", "utf8"),
    readFile("src/app/api/upload/blob/route.ts", "utf8"),
  ]);

  assert.match(photos, /skipAiClassification: true/);
  assert.match(uploadAssets, /skipAiClassification/);
  assert.match(uploadAssets, /if \(!opts\?\.skipAiClassification\)/);
  assert.match(uploadRoute, /validateFileMagicBytes/);
  assert.match(uploadRoute, /MAX_UPLOAD_BYTES/);
  assert.match(uploadRoute, /SUPPORTED_UPLOAD_TYPES/);
});
