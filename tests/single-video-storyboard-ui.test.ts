import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { redrawFrame } from "../src/lib/create/round-request";
import { STORYBOARD_FRAME_DIRECTION_MAX } from "../src/lib/video-generation/storyboard-frame-inputs";
import { count, openingFrame, renderScriptStep } from "./helpers/create-page";

/// 创作页：脚本那一步只画脚本和开场画面，和服务端的往来在 round-request.ts，走到哪一步由按钮决定（next-step.ts）。
/// 断言跟着各自的文件；能看渲染结果的就看渲染结果
const STUDIO = "src/components/video-generation/create-studio.tsx";
const FRAMES = "src/components/video-generation/opening-frames.tsx";
const REQUESTS = "src/lib/create/round-request.ts";

test("single video creation exposes the three steps and the approval gate before a video is spent", async () => {
  const [studio, frames, requests, order, page] = await Promise.all([
    readFile(STUDIO, "utf8"),
    readFile(FRAMES, "utf8"),
    readFile(REQUESTS, "utf8"),
    readFile("src/components/video-generation/use-film-order.ts", "utf8"),
    readFile("src/app/(platform)/app/create/page.tsx", "utf8"),
  ]);

  assert.match(studio, /<StepsLine current=\{run === null \? 1 : /);
  assert.match(requests, /const STORYBOARDS_URL = "\/api\/video-generation\/storyboards";/);
  /// 先把没存的台词存上，再确认（已经确认过的不重复），确认成了才提交，提交带的就是这一份脚本的编号
  assert.match(studio, /let current = await round\.settleLines\(\);\s+if \(current\) \{\s+if \(current\.status !== "APPROVED"\) \{\s+current = await approveRound<StoryboardRunView>\(current\.id, frameId\);/);
  assert.match(studio, /await order\.submit\(current\.id, filmRequest\(content, /);
  assert.match(order, /JSON\.stringify\(\{ request, storyboardRunId: runId \}\)/);
  assert.match(requests, /`\$\{roundUrl\(runId\)\}\/approve`/);
  const html = renderScriptStep({});
  assert.match(html, /data-testid="frame-grid"/);
  assert.match(html, /grid-cols-2/);
  assert.match(html, /object-contain/);
  // 模型名可以写（2026-11-17 用户定），供应商名和「合作方」不写；「故事板」是内部叫法，客户看到的是脚本和开场画面
  assert.doesNotMatch(frames, /Shuyu|合作方|故事板/);
  /// 2026-11-17：客户的「线路」卡收掉了（只有一条线路，供应商名和模型清单不给客户看）
  assert.doesNotMatch(studio, /CustomerRoutePicker/);
  assert.doesNotMatch(page, /canSelectVideoRoute|showInternalVideoRoutes/);
  assert.doesNotMatch(studio, /VideoRouteSelector|canSelectVideoRoute/);
});

test("the studio survives refresh: the open script stays in the address and idempotency keys are replayed", async () => {
  const [studio, writing, order] = await Promise.all([
    readFile(STUDIO, "utf8"),
    readFile("src/components/video-generation/use-script-writing.ts", "utf8"),
    readFile("src/components/video-generation/use-film-order.ts", "utf8"),
  ]);

  // 打开页面只看，不替商家提交（怎么问、问不到怎么办见 create-round-recovery.test.ts）
  const opening = studio.slice(studio.indexOf("const onFormOpened = useEffectEvent("), studio.indexOf("/// 挑了哪张、画面上加什么"));
  assert.match(opening, /if \(!form\.opened\) return;[\s\S]*lookBack<ResumableRound>\(onFormOpened\(\), controller\.signal\)/);
  assert.doesNotMatch(opening, /requestFilm|requestRound|order\.submit|makeFilm/, "打开页面只看，不替商家提交");
  // 脚本一写好，地址里就带着它：刷新回来的还是这一份；没点名的不接，商家填的东西不会被旧的一份盖掉
  assert.match(studio, /round\.take\(written\);\s+showInAddress\(written\.id\);/);
  assert.match(studio, /case "round":[\s\S]*?if \(!resumeRunId \|\| run !== null\) return;/);
  // Refresh + resubmit must replay the same idempotency key, never double-bill.
  assert.match(writing, /attemptFor\(loadStoredAttempt\(deviceStorage\(\), storageKey\), body\)/);
  assert.match(order, /attemptFor\(loadStoredAttempt\(deviceStorage\(\), key\), body\)/);
  // 回来没找到那份脚本时键也留着：再点一次还是同一次提交，其实写成了的就拿回那一份
  const waiting = writing.slice(writing.indexOf("async function await_("), writing.indexOf("  return {"));
  assert.match(waiting, /if \(written\) \{\s+keep\(null\);/);
  assert.equal(waiting.split("keep(null)").length - 1, 2, "另一处是服务端明确说没写成");
  // Deliberately exiting a script must not resurrect it on the next visit.
  assert.match(studio, /markStoryboardRunDismissed/);
  // A frame with an unresolved billing acknowledgement stays locked in the UI.
  const failed = (canRegenerate: boolean) => renderScriptStep({
    status: "FAILED", canApprove: false, openingCandidates: 1, frames: [openingFrame({ status: "FAILED", imageUrl: null, canRegenerate })],
  });
  assert.equal(count(failed(false), 'id="create-redraw-'), 0);
  assert.equal(count(failed(true), 'id="create-redraw-'), 1);
});

test("重画一张开场画面：可以带一句想怎么改（≤1000 字）；脚本是照着这几张商品照片写的，不能单独换图", async () => {
  const [round, frames] = await Promise.all([
    readFile("src/components/video-generation/use-storyboard-round.ts", "utf8"),
    readFile(FRAMES, "utf8"),
  ]);
  const sent: Array<[string, unknown]> = [];
  await redrawFrame("run 1", "frame/2", { promptOverride: "再近一点" }, {
    fetch: (async (url: string, init?: RequestInit) => {
      sent.push([url, JSON.parse(init?.body as string)]);
      return Response.json({ ok: true, run: { frames: [] } });
    }) as unknown as typeof fetch,
    sleep: async () => undefined,
    now: () => 0,
    online: async () => undefined,
  });
  assert.deepEqual(sent, [["/api/video-generation/storyboards/run%201/frames/frame%2F2/regenerate", { promptOverride: "再近一点" }]]);
  assert.match(round, /redrawFrame<StoryboardRunView>\(run\.id, frameId, wish \? \{ promptOverride: wish \} : \{\}\)/);
  assert.equal(STORYBOARD_FRAME_DIRECTION_MAX, 1000);
  assert.match(frames, /maxLength=\{STORYBOARD_FRAME_DIRECTION_MAX\}/);
  assert.match(frames, /想怎么改（选填）/);
  // 共享上限来自纯数据模块，'use client' 组件不引服务端 service
  assert.doesNotMatch(frames, /storyboard-service/);
});

test("creation uploads skip AI classification while retaining server-side security upload", async () => {
  const [uploadAssets, uploadRoute] = await Promise.all([
    readFile("src/components/personal/upload-assets.ts", "utf8"),
    readFile("src/app/api/upload/blob/route.ts", "utf8"),
  ]);

  assert.doesNotMatch(uploadAssets, /classify-asset/);
  assert.match(uploadRoute, /validateFileMagicBytes/);
  assert.match(uploadRoute, /MAX_UPLOAD_BYTES/);
  assert.match(uploadRoute, /SUPPORTED_UPLOAD_TYPES/);
});
