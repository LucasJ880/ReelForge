import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { FinalVideoStatus, VideoBriefStatus, VideoJobStatus } from "@prisma/client";
import {
  SEGMENT_TYPICAL_MIN_DEFAULT,
  batchRunningProgress,
  deriveBusinessStatus,
  estimateIntraProgress,
  runningElapsedMinutes,
} from "@/lib/video-generation/business-status";
import { nextReadyAnnouncement } from "@/lib/exchange/ready-announcement";
import { renderCreatePage } from "./helpers/create-page";

/**
 * 等待体验（2026-11-10）：出片中位约 10 分钟、十条里一条要四十多分钟。这一组守住：
 * 进度不到点僵住、等待页说得出「已等多久 / 一般多久」、合成阶段与列表会自己更新、
 * 成片做好会提示、提交故事板那一分钟也能取消。
 */
const MIN = 60_000;

test("段内估算：起点 0、随时间一直在走、永远到不了封顶", () => {
  assert.equal(estimateIntraProgress(0), 0);
  const marks = [1, 3, 6, 10, 15, 20, 30, 45, 90].map((minutes) => estimateIntraProgress(minutes * MIN));
  for (let index = 1; index < marks.length; index += 1) {
    assert.ok(marks[index] > marks[index - 1], `第 ${index} 个刻度必须比前一个高`);
  }
  assert.ok(marks.at(-1)! < 0.95, "封顶值留给真实完成信号");
  /// 中位时长（10 分钟）走到约六成：不会一上来就冲到头，也不会过了中位还在两三成
  const atTypical = estimateIntraProgress(SEGMENT_TYPICAL_MIN_DEFAULT * MIN);
  assert.ok(atTypical > 0.55 && atTypical < 0.65, `中位时长应在六成左右，实际 ${atTypical}`);
});

test("单段视频：过了 6 分钟进度还在动（之前线性估算到 6 分钟就停在 77%）", () => {
  const running = {
    briefStatus: VideoBriefStatus.RENDERING,
    finalVideoStatus: FinalVideoStatus.PENDING,
    jobStatuses: [VideoJobStatus.RUNNING],
    segmentsSucceeded: 0,
    segmentsTotal: 1,
    runningProviderProgress: null,
  };
  const at = (minutes: number) => deriveBusinessStatus({ ...running, runningElapsedMs: minutes * MIN }).progressHint;
  assert.ok(at(12) > at(6));
  assert.ok(at(25) > at(12));
  assert.ok(at(45) > at(25));
  assert.ok(at(120) < 0.8, "估算永远低于段完成值");
});

test("已等待分钟数：从 0 起、向下取整；没在飞是 null", () => {
  assert.equal(runningElapsedMinutes(null), null);
  assert.equal(runningElapsedMinutes(undefined), null);
  assert.equal(runningElapsedMinutes(0), 0);
  assert.equal(runningElapsedMinutes(59_000), 0);
  assert.equal(runningElapsedMinutes(7 * MIN + 30_000), 7);
});

test("批量条目：合作方报了进度用真实值，没报按等待时长估算，不再恒 0%", () => {
  const now = new Date("2026-11-10T03:00:00Z");
  assert.equal(batchRunningProgress(42.4, new Date("2026-11-10T02:00:00Z"), now), 42);
  assert.equal(batchRunningProgress(null, null, now), 0);
  const justSubmitted = batchRunningProgress(null, now, now);
  assert.equal(justSubmitted, 20);
  const tenMinutes = batchRunningProgress(0, new Date(now.getTime() - 10 * MIN), now);
  const fortyMinutes = batchRunningProgress(null, new Date(now.getTime() - 40 * MIN), now);
  assert.ok(tenMinutes > 50 && tenMinutes < 60, `10 分钟应在五成多，实际 ${tenMinutes}`);
  assert.ok(fortyMinutes > tenMinutes && fortyMinutes < 80);
});

test("成片做好的提示：只提示比上次见到的新的；正看着这条的详情页就不弹", () => {
  const seen = "2026-11-10T02:00:00.000Z";
  assert.equal(nextReadyAnnouncement(null, seen, "/app/create"), null);
  assert.equal(nextReadyAnnouncement(undefined, seen, "/app/create"), null);
  const old = { id: "order-1", title: "旧的一条", at: "2026-11-10T01:59:00.000Z" };
  assert.equal(nextReadyAnnouncement(old, seen, "/app/create"), null);
  assert.equal(nextReadyAnnouncement({ ...old, at: seen }, seen, "/app/create"), null, "同一时刻不重弹");
  const fresh = {
    id: "order-2",
    title: "橄榄色蜡帆布卷口背包，黑色卡扣、皮质包边。拍一个人在山路上停下来，把卷口打开。",
    at: "2026-11-10T02:10:00.000Z",
  };
  const announcement = nextReadyAnnouncement(fresh, seen, "/app/create");
  assert.ok(announcement);
  assert.equal(announcement.href, "/app/library/order-2");
  assert.equal(announcement.at, fresh.at);
  assert.equal(announcement.silent, false);
  assert.ok(Array.from(announcement.title).length <= 19, "提示里的标题要短");
  assert.equal(nextReadyAnnouncement(fresh, seen, "/app/library/order-2")?.silent, true);
});

test("等待页与列表：合成阶段也自动刷新，列表有在途条目时自己更新", async () => {
  /// 2026-12-31：等待这一块搬进 film-waiting.tsx，排队、生成、合成三个阶段都用它（画出来的样子见 film-page-states.test.ts）
  const detail = await readFile("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(detail, /item\.status === "planning" \|\| item\.status === "generating" \|\| item\.status === "assembling" \? item\.status : null/);
  assert.match(detail, /\) : waiting \? \(\s*<FilmWaiting/);
  /// 2027-01-02：跟上变化的是页面上的 PageFollower（在做、在换字幕、在重拍都守着；别的标签页里的变化靠壳层的脉搏）
  assert.match(detail, /<PageFollower watching=\{making !== null \|\| item\.restitchInFlight \|\| item\.redoInFlight\}/);
  const waiting = await readFile("src/components/library/film-waiting.tsx", "utf8");
  assert.match(waiting, /copy\.waitingAssembling : copy\.waitingGenerating/);
  assert.match(waiting, /data-testid="library-waiting-elapsed"/);
  const list = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  /// 2026-12-31：没开拍的脚本全摆出来了（library-unfinished-rounds.test.ts），哪一份在画都要自己更新
  assert.match(list, /const inFlight = making\.length > 0 \|\| waiting\.some\(\(script\) => script\.status === "GENERATING"\);/);
  assert.match(list, /<PageFollower watching=\{inFlight\} intervalMs=\{20_000\}/);
});

test("壳层：脉搏带回最近做好的成片，有视频在途时标签页在后台也继续读", async () => {
  const readings = await readFile("src/lib/services/exchange-readings.ts", "utf8");
  assert.match(readings, /loadLatestReady\(userId, now\)/);
  assert.match(readings, /finalVideo: \{ status: "READY", ffmpegError: null, finishedAt: \{ gte:/);
  const hook = await readFile("src/components/exchange/use-pulse.ts", "utf8");
  assert.match(hook, /document\.visibilityState !== "visible" && now > watchUntil\.current\) return;/);
  assert.match(hook, /if \(next\.generating > 0 \|\| next\.queued > 0\) watchUntil\.current = Date\.now\(\) \+ BACKGROUND_WATCH_GRACE_MS;/);
  const shell = await readFile("src/components/platform/platform-shell.tsx", "utf8");
  assert.match(shell, /useReadyAnnouncement\(\{ pulse, pathname, copy: copy\.readyAnnouncement/);
});

/// 2027-01-01：写脚本那一到三分钟里点「取消」，表单当场放开（原来要等提交返回才放开）；它后来写出来了，照样去服务端停掉
test("提交故事板那一分钟也能取消：表单当场放开，提交一返回就让服务端真取消", async () => {
  const bar = await readFile("src/components/video-generation/write-bar.tsx", "utf8");
  assert.match(bar, /if \(state\.kind === "writing"\) return <WritingRow state=\{state\} locale=\{locale\} onCancel=\{onCancel\} \/>;/);
  assert.match(bar.slice(bar.indexOf("function WritingRow(")), /data-testid="cancel-writing"/);
  const writing = await readFile("src/components/video-generation/use-script-writing.ts", "utf8");
  const cancel = writing.slice(writing.indexOf("    cancel() {"));
  assert.match(cancel, /if \(wait\.current\) wait\.current\.cancelled = true;/);
  assert.match(cancel, /setWriting\(null\);/);
  /// 当场就告诉服务端（拿那把提交键），马上关掉页面也算取消；键要先读出来再清
  const order = ["loadStoredAttempt(", "cancelSubmission(attempt.key)", "keep(null)"].map((part) => cancel.indexOf(part));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), cancel);
  assert.match(
    writing,
    /if \(mine\.cancelled\) \{\s+if \(written\) \{\s+markStoryboardRunDismissed\(deviceStorage\(\), written\.id\);\s+await cancelRound\(written\.id\);\s+\}\s+return;/,
  );
  /// 断线之后取消的：不再提交第二次（create-round-recovery.test.ts 用真的调用守着）
  assert.match(writing, /cancelled: \(\) => mine\.cancelled,/);
});

/// 2027-01-02：欢迎弹窗和表单下面的五步提示都不在了：标题下面那三步从第一次打开就在，谁来都一样
test("没有会自己弹出来的新手弹窗，也没有要人关掉的提示条：三步一直在标题下面", async () => {
  for (const finished of [false, true]) {
    const page = renderCreatePage("zh-CN", finished ? { waitingScripts: [{ id: "r", title: "x" }] } : {});
    assert.match(page, /data-testid="create-steps"/);
    assert.doesNotMatch(page, /role="dialog"|first-use-guide/);
  }
  const page = await readFile("src/app/(platform)/app/create/page.tsx", "utf8");
  assert.doesNotMatch(page, /guide\b|forceOnboarding|returningUser/);
});

test("开场画面：写明一般多久，排队的不说「正在画」", async () => {
  const frames = await readFile("src/components/video-generation/opening-frames.tsx", "utf8");
  assert.match(frames, /两张正在画，一般一两分钟。/);
  assert.match(frames, /frame\?\.status === "QUEUED" && !regenerating/);
  assert.match(frames, /排队中，马上开始/);
});

test("出图比平时慢：按等得最久的那一帧算分钟，四分钟起如实提示；等待时间由服务端算，不看客户端的钟", async () => {
  const { slowestPendingFrameMinutes, FRAMES_SLOW_AFTER_SEC } = await import("../src/components/video-generation/round-view");
  const frame = (status: string, waitedSec: number | null | undefined) => ({
    id: status, ordinal: 0, attempt: 1, prompt: "", status, imageUrl: null, errorCode: null, errorMessage: null, waitedSec,
  });
  assert.equal(FRAMES_SLOW_AFTER_SEC, 240);
  assert.equal(slowestPendingFrameMinutes([frame("PROCESSING", 18 * 60 + 20)]), 18);
  assert.equal(slowestPendingFrameMinutes([frame("PROCESSING", 30), frame("QUEUED", 5 * 60)]), 5);
  assert.equal(slowestPendingFrameMinutes([frame("SUCCEEDED", null), frame("FAILED", null)]), null);
  assert.equal(slowestPendingFrameMinutes([frame("PROCESSING", undefined)]), null, "旧响应没带等待时间：不提示，不瞎猜");
  const panel = await readFile("src/components/video-generation/opening-frames.tsx", "utf8");
  assert.match(panel, /data-testid="frames-slow"/);
  assert.match(panel, /这次比平时慢，已经等了 \{n\} 分钟。/);
  assert.doesNotMatch(panel, /Date\.now\(\)|setInterval/, "画面这一块不拿客户端的钟算等待时间");
  const service = await readFile("src/lib/video-generation/storyboard-service.ts", "utf8");
  assert.match(service, /waitedSec: frameWaitedSec\(frame, viewedAt\),/);
  assert.match(service, /const since = frame\.submittedAt \?\? frame\.createdAt;/);
});
