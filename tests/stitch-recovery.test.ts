/**
 * 画面都拍好了、只差合成：一时没成自动再来；最后真没成，额度退回恰好一次；写到一半断了的收尾每分钟补齐。
 *
 * 2027-01 之前：合成时断一秒线，整条片就判失败，额度不退，商家不点重试就没有下文。
 * 库是内存实现（条件真的执行），额度从扣费流水与用量表里数；合成器用替身，最后一条真跑 ffmpeg。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { setDownloadRetryDelaysForTests } from "../src/lib/media/clip-download";
import { createMediaBudget, StitchCompositionError } from "../src/lib/media/stitch-pipeline";
import { db } from "../src/lib/db";
import { archiveSourceClip, needsArchive } from "../src/lib/services/clip-archive-service";
import { refundFailedBrief, rechargeRefundedBriefForSession } from "../src/lib/services/quota-refund-service";
import { setRetryWriteDelaysForTests } from "../src/lib/services/retry-write";
import { runStitchDispatchTick } from "../src/lib/services/stitch-dispatch-service";
import {
  __test__ as stitchTest,
  claimNextReadyFinalVideo,
  retryStitch,
  runClaimedStitchAttempt,
  settleUnfinishedStitches,
} from "../src/lib/services/stitch-service";
import { cancelUnifiedOrderForUser } from "../src/lib/services/single-video-cancel-service";
import { syncBriefStatus } from "../src/lib/services/video-service";
import { getStorageProvider } from "../src/lib/storage";
import { RestitchRejectedError } from "../src/lib/video-generation/restitch-patch";
import { chargedAmount, filmInProgress, installFilmDb, type FilmDb, type Row } from "./helpers/film-db";
import { ffmpegUsable, installMemoryStorage, makeClip } from "./helpers/synthetic-media";

const FILM_URL = "https://blob.example.test/final-videos/final-1/1/clay-mug-15s.mp4";
const CLIP_URL = "https://supplier.example.test/clip.mp4";
const minute = 60_000;

function setEnv(t: TestContext, name: string, value: string) {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

function scratchDir(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), "stitch-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 一条画面已经拍好、等着合成的片；扣过 1 条 + 1 段。 */
function footageDone(t: TestContext, finalVideo: Row = {}): FilmDb & { film: () => Row; brief: () => Row } {
  const finishedAt = new Date(Date.now() - minute);
  const handle = installFilmDb(
    t,
    filmInProgress({
      order: { title: "Kate’s maple candles, poured by hand. A 40-hour burn." },
      job: { status: "SUCCEEDED", outputVideoUrl: CLIP_URL, finishedAt },
      finalVideo: {
        segmentCount: 1, stitchAttempts: 0, stitchAttemptToken: null, startedAt: null,
        stitchedVideoUrl: null, thumbnailUrl: null, previousPostProduction: null, ...finalVideo,
      },
    }),
  );
  const film = () => handle.store.finalVideo[0];
  const brief = () => handle.store.videoBrief[0];
  /// 内存库没有「成片 → brief」这条反向关联，合成的收尾要用它；认领时分段带在 segments 里
  const table = db.finalVideo as unknown as { findUnique: (args: Row) => Promise<Row | null> };
  const findUnique = table.findUnique;
  table.findUnique = async (args) => {
    const row = await findUnique(args);
    return row && { ...row, brief: { ...brief() } };
  };
  setEnv(t, "STITCH_RUNTIME", "inprocess");
  t.after(setRetryWriteDelaysForTests([]));
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  return Object.assign(handle, { film, brief });
}

/** 认领并合成一次；compose 抛什么，这一次就怎么没成。返回 null = 现在没有可认领的。 */
async function attempt(compose: () => Promise<{ stitchedVideoUrl: string; thumbnailUrl: null; subtitleFileUrl: null }>) {
  const claimed = await claimNextReadyFinalVideo({ prepare: () => null });
  return claimed && runClaimedStitchAttempt({ ...claimed, checkpoint: async () => {}, compose });
}
const dropped = async () => {
  throw new TypeError("fetch failed");
};
const composed = async () => ({ stitchedVideoUrl: FILM_URL, thumbnailUrl: null, subtitleFileUrl: null });
/** 让排队时刻往前挪，等于时间过去了这么久。 */
const wait = (film: Row, ms: number) => {
  film.startedAt = new Date(film.startedAt.getTime() - ms);
};

test("断一次线再好了：商家什么都不用做，片子照常做好，额度不动", async (t) => {
  const { store, film, brief } = footageDone(t);

  assert.equal((await attempt(dropped))?.kind, "requeued");
  assert.equal(film().status, "PENDING");
  assert.equal(brief().status, "RENDERING", "这时候还在做，不能显示没做成");
  assert.equal(await attempt(composed), null, "刚断过线，先等一会儿");

  wait(film(), minute);
  assert.equal((await attempt(composed))?.kind, "succeeded");
  assert.equal(film().status, "READY");
  assert.equal(brief().finalVideoUrl, FILM_URL);
  assert.equal(chargedAmount(store), 2, "照常收一条的钱");
});

test("三次都没成：判失败，额度退回恰好一次", async (t) => {
  const { store, film, brief } = footageDone(t);
  for (const waited of [0, minute, 5 * minute]) {
    if (waited) wait(film(), waited);
    assert.equal(chargedAmount(store), 2, "还在自动再来，先不退");
    await attempt(dropped);
  }
  assert.equal(film().status, "FAILED");
  assert.match(film().ffmpegError, /fetch failed; gave up after 3 attempts/);
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(store), 0);

  await settleUnfinishedStitches();
  await refundFailedBrief("brief-1");
  assert.equal(chargedAmount(store), 0, "再怎么补收尾也不会多退");
  assert.equal(store.usageLog.filter((row) => row.amount < 0).length, 2, "1 条 + 1 段各退一笔");
});

test("合成到一半函数没了：过了一个函数的寿命就放回队列，不等 30 分钟清扫；第三次收尾、退额度", async (t) => {
  const { store, film, brief } = footageDone(t);
  const everyMinute = () =>
    runStitchDispatchTick({ env: { STITCH_RUNTIME: "inprocess" }, inprocess: { findPendingCount: async () => 0 } });
  for (const waited of [0, minute, 5 * minute]) {
    if (waited) wait(film(), waited);
    assert.equal(film().status, "PENDING");
    assert.ok(await claimNextReadyFinalVideo({ prepare: () => null }), "认领之后什么都没写回来");
    wait(film(), 5 * minute);
    await everyMinute();
    assert.equal(film().status, "STITCHING", "还可能在合成，不碰");
    assert.equal(chargedAmount(store), 2);
    wait(film(), 2 * minute);
    await everyMinute();
  }
  assert.equal(film().status, "FAILED");
  assert.match(film().ffmpegError, /died halfway .*gave up after 3 attempts/);
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(store), 0);
});

test("外部 runner 合成得久：没有函数寿命可言，由清扫按它自己的时限收回，这里不碰", async (t) => {
  const { film } = footageDone(t, {
    status: "STITCHING", stitchAttemptToken: "runner-1", startedAt: new Date(Date.now() - 20 * minute),
  });
  await runStitchDispatchTick({
    env: { STITCH_RUNTIME: "external" },
    external: { withLock: async () => ({ acquired: false }) },
  });
  assert.equal(film().status, "STITCHING");
});

test("片段没有声音这类：一次就判失败、退额度，再点重试会被拒绝并说清楚", async (t) => {
  const { store, film } = footageDone(t);
  const outcome = await attempt(async () => {
    throw new StitchCompositionError("VOICEOVER_TRACK_MISSING", "clip #0 has no audio track");
  });
  assert.equal(outcome?.kind, "failed");
  assert.equal(film().status, "FAILED");
  assert.equal(chargedAmount(store), 0);
  await assert.rejects(retryStitch("final-1"), (error: RestitchRejectedError) => {
    assert.ok(error instanceof RestitchRejectedError);
    assert.equal(error.code, "INVALID_STATE");
    assert.match(error.message, /再做一条/);
    return true;
  });
  assert.equal(film().status, "FAILED", "没有放回去白跑一趟");
});

test("失败写进去了、退额度那一步数据库断了：下一分钟补上", async (t) => {
  const handle = footageDone(t, { stitchAttempts: 2, startedAt: new Date(Date.now() - 10 * minute) });
  handle.before = ({ table, method }) => {
    if (table === "videoBrief" && method === "updateMany") throw new Error("connection reset");
  };
  await attempt(dropped);
  assert.equal(handle.film().status, "FAILED");
  assert.equal(chargedAmount(handle.store), 2);

  handle.before = () => {};
  /// 走定时任务的总入口：这一步以前能从那里删掉而没有测试发现
  await runStitchDispatchTick({ env: { STITCH_RUNTIME: "local" } });
  assert.equal(handle.brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(handle.store), 0);
});

test("商家点了重试又没成：补扣的那一份也退回来；刚补扣过要等几分钟，由每分钟的收尾补", async (t) => {
  const { store, film, brief } = footageDone(t, { stitchAttempts: 2, startedAt: new Date(Date.now() - 10 * minute) });
  await attempt(dropped);
  assert.equal(chargedAmount(store), 0);

  await retryStitch("final-1", { charge: chargeAgain(t) });
  assert.equal(chargedAmount(store), 2, "重试要重新占用额度");
  brief().status = "RENDERING";

  for (const waited of [0, minute, 5 * minute]) {
    if (waited) wait(film(), waited);
    await attempt(dropped);
  }
  assert.equal(film().status, "FAILED");
  assert.equal(chargedAmount(store), 2, "刚补扣过，等几分钟再退");

  for (const row of store.usageLog) row.createdAt = new Date(row.createdAt.getTime() - 10 * minute);
  await settleUnfinishedStitches();
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(store), 0);
});

/** 路由交给重试的那个「补扣」：退回过才扣，没退过不扣。 */
function chargeAgain(t: TestContext) {
  setEnv(t, "QUOTA_ENFORCE", "true");
  const session = { user: { id: "owner-1", email: "owner@example.test", role: "OPERATOR", userType: "PERSONAL" } };
  return () => rechargeRefundedBriefForSession(session as never, "brief-1");
}

/** 合成失败了，额度还没来得及退（写到一半断了，等下一分钟补）。 */
const failedNotRefunded = { status: "FAILED", ffmpegError: "fetch failed", finishedAt: new Date() };

test("连点两下重试：只重新合成一次，第二下得到「刷新看进度」，不是出错", async (t) => {
  const { store, film } = footageDone(t, failedNotRefunded);
  const charge = chargeAgain(t);
  const [first, second] = await Promise.allSettled([retryStitch("final-1", { charge }), retryStitch("final-1", { charge })]);
  assert.deepEqual([first.status, second.status].sort(), ["fulfilled", "rejected"]);
  const refusal = [first, second].find((press): press is PromiseRejectedResult => press.status === "rejected")!.reason;
  assert.ok(refusal instanceof RestitchRejectedError, String(refusal));
  assert.equal(refusal.code, "INVALID_STATE");
  assert.equal(film().status, "PENDING");
  await assert.rejects(retryStitch("final-1", { charge }), { code: "INVALID_STATE" });
  assert.equal(chargedAmount(store), 2);
});

test("额度已经退回、这个月又用完了：重试不开始，成片还停在没做成，一条也没扣", async (t) => {
  const { store, film } = footageDone(t, { stitchAttempts: 2, startedAt: new Date(Date.now() - 10 * minute) });
  await attempt(dropped);
  assert.equal(chargedAmount(store), 0);

  const usedUp = new Error("no videos left this month");
  await assert.rejects(retryStitch("final-1", { charge: async () => { throw usedUp; } }), usedUp);
  assert.equal(film().status, "FAILED", "没扣成就不能排进去白做一条");
  assert.equal(chargedAmount(store), 0);
});

test("按下重试的那一刻额度正好退回：照样只算一条；在合成的时候不再退", async (t) => {
  const handle = footageDone(t, failedNotRefunded);
  handle.before = async ({ table, method, args }) => {
    if (table !== "finalVideo" || method !== "updateMany" || args.data.status !== "PENDING") return;
    handle.before = () => {};
    await settleUnfinishedStitches();
    assert.equal(chargedAmount(handle.store), 0, "清扫抢先了一步");
  };
  await retryStitch("final-1", { charge: chargeAgain(t) });
  assert.equal(handle.brief().status, "RENDERING");
  assert.equal(chargedAmount(handle.store), 2);

  for (const row of handle.store.usageLog) row.createdAt = new Date(row.createdAt.getTime() - 10 * minute);
  assert.equal(await refundFailedBrief("brief-1"), "skipped");
  assert.equal(chargedAmount(handle.store), 2);
});

/// 退额度的事务还没提交时，补扣看不见它；片子先写回「在做」，它撞上这次改动就会重来一遍、不退了。
/// 内存库是一笔一笔做的，演不出那一瞬间，这里守住先后；真库上的两边同时做见提交说明
test("重试认领之后先把片子写回「在做」，再补扣", async (t) => {
  const handle = footageDone(t, failedNotRefunded);
  handle.brief().status = "RENDER_FAILED";
  const charge = chargeAgain(t);
  const seen: string[] = [];
  await retryStitch("final-1", {
    charge: async () => {
      seen.push(`${handle.film().status}/${handle.brief().status}`);
      await charge();
    },
  });
  assert.deepEqual(seen, ["FAILED/RENDER_FAILED", "PENDING/RENDERING"]);
});

test("上线之前就没合成好、额度一直没退的老片：补退一次，再早的不碰", async (t) => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * minute);
  const { store, film, brief } = footageDone(t, { ...failedNotRefunded, finishedAt: daysAgo(40) });
  await settleUnfinishedStitches();
  assert.equal(chargedAmount(store), 2);

  film().finishedAt = daysAgo(12);
  await settleUnfinishedStitches();
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(store), 0);
});

test("成片写好了、这一单却没拿到地址：补上，不退额度", async (t) => {
  const handle = footageDone(t, { status: "READY", stitchedVideoUrl: FILM_URL, finishedAt: new Date() });
  await settleUnfinishedStitches();
  assert.equal(handle.brief().finalVideoUrl, FILM_URL);
  assert.equal(handle.brief().status, "QA_PENDING");
  assert.equal(chargedAmount(handle.store), 2);
});

test("收尾不碰别的：换字幕没成的、取消的都不动", async (t) => {
  const handle = footageDone(t, { status: "FAILED", finishedAt: new Date() });
  const untouched = async (reason: string) => {
    await settleUnfinishedStitches();
    assert.equal(handle.brief().status, "RENDERING", reason);
    assert.equal(chargedAmount(handle.store), 2, reason);
  };
  handle.film().previousStitchedVideoUrl = FILM_URL;
  await untouched("旧片还在");
  handle.film().previousStitchedVideoUrl = null;
  handle.store.videoJob[0].status = "CANCELLED";
  await untouched("取消走它自己的退款");
});

test("收尾的同一刻商家点了重试：又在合成了，不能记成失败、把额度退掉", async (t) => {
  const handle = footageDone(t, { status: "FAILED", finishedAt: new Date() });
  handle.before = ({ table, method }) => {
    if (table === "videoBrief" && method === "updateMany") handle.film().status = "PENDING";
  };
  await settleUnfinishedStitches();
  assert.equal(handle.brief().status, "RENDERING");
  assert.equal(chargedAmount(handle.store), 2);
});

const cancel = () => cancelUnifiedOrderForUser("owner-1", "order-1");

test("排队等合成时取消：停下来、额度退回一次、不再有人去合成它", async (t) => {
  const { store, film, brief } = footageDone(t);
  assert.deepEqual(await cancel(), { ok: true, cancelledJobs: 1, refundedBriefs: 1 });
  assert.equal(film().status, "FAILED");
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(store.deliveryOrder[0].status, "CANCELLED");
  assert.equal(store.videoJob[0].status, "CANCELLED", "成品库写「已取消」，不叫他重试");
  assert.equal(store.videoJob[0].outputVideoUrl, CLIP_URL, "拍好的画面留着");
  assert.equal(chargedAmount(store), 0);

  assert.equal(await attempt(composed), null);
  await settleUnfinishedStitches();
  await syncBriefStatus("brief-1");
  assert.deepEqual(await cancel(), { ok: false, reason: "already_finished" });
  assert.equal(brief().status, "RENDER_FAILED");
  assert.equal(chargedAmount(store), 0, "只退一次");
});

test("正在合成时取消：合成好了也不交付；反过来刚好先合成好了，就照常交付、不退额度", async (t) => {
  const { store, film, brief } = footageDone(t);
  const late = await attempt(async () => {
    assert.equal(film().status, "STITCHING");
    assert.equal((await cancel()).ok, true);
    return composed();
  });
  assert.notEqual(late?.kind, "succeeded");
  assert.equal(film().status, "FAILED");
  assert.equal(film().stitchedVideoUrl, null);
  assert.equal(brief().finalVideoUrl, null);
  assert.equal(chargedAmount(store), 0);

  const done = footageDone(t);
  assert.equal((await attempt(composed))?.kind, "succeeded");
  assert.deepEqual(await cancel(), { ok: false, reason: "already_finished" });
  assert.equal(done.film().status, "READY");
  assert.equal(done.brief().finalVideoUrl, FILM_URL);
  assert.equal(chargedAmount(done.store), 2);
});

test("取消和合成完成撞在同一刻：先写进去的算，不会既交付又退额度", async (t) => {
  const handle = footageDone(t, { status: "STITCHING", stitchAttemptToken: "run-1", startedAt: new Date() });
  handle.before = ({ table, method }) => {
    /// 取消读完状态之后、动手之前，合成那边先写完了
    if (table === "finalVideo" && method === "updateMany") handle.film().status = "READY";
  };
  assert.deepEqual(await cancel(), { ok: false, reason: "already_finished" });
  assert.equal(handle.film().status, "READY");
  assert.equal(handle.store.videoJob[0].status, "SUCCEEDED");
  assert.equal(handle.store.deliveryOrder[0].status, "RENDERING");
  assert.equal(chargedAmount(handle.store), 2);
});

test("换字幕时原片已经拿不到：不等第二次，马上换回旧片，不动额度", async (t) => {
  const OLD_FILM = "https://blob.example.test/final-videos/final-1/0/old.mp4";
  const { store, film, brief } = footageDone(t, { previousStitchedVideoUrl: OLD_FILM });
  const outcome = await attempt(async () => {
    throw new Error("CLIP_SOURCE_GONE: clip #0 is no longer available at its source (403)");
  });
  assert.equal(outcome?.kind, "failed");
  assert.equal(film().status, "READY");
  assert.equal(film().stitchedVideoUrl, OLD_FILM);
  assert.equal(brief().status, "RENDERING", "brief 不动");
  assert.equal(chargedAmount(store), 2);
});

test("原片存到自己的存储：只存别人那边的；存不成、或这一段刚被换掉，都不碰记录", async (t) => {
  assert.equal(needsArchive(CLIP_URL, "ours.public.blob.vercel-storage.com"), true);
  assert.equal(needsArchive("https://ours.public.blob.vercel-storage.com/a.mp4", "ours.public.blob.vercel-storage.com"), false);
  assert.equal(needsArchive("file:///tmp/a.mp4", null), false);

  const { store } = footageDone(t);
  const dir = scratchDir(t);
  const uploads = installMemoryStorage(t, dir);
  const filePath = path.join(dir, "in.mp4");
  writeFileSync(filePath, "clip");
  const clip = { finalVideoId: "final-1", url: CLIP_URL, filePath };

  store.videoJob[0].outputVideoUrl = "https://supplier.example.test/redone.mp4";
  await archiveSourceClip(clip);
  assert.equal(store.videoJob[0].outputVideoUrl, "https://supplier.example.test/redone.mp4");

  store.videoJob[0].outputVideoUrl = CLIP_URL;
  const storage = getStorageProvider() as unknown as Row;
  const upload = storage.uploadBuffer;
  storage.uploadBuffer = async () => {
    throw new Error("storage is down");
  };
  await archiveSourceClip(clip);
  assert.equal(store.videoJob[0].outputVideoUrl, CLIP_URL, "存不成就留着原地址");

  storage.uploadBuffer = upload;
  await archiveSourceClip(clip);
  assert.equal(store.videoJob[0].outputVideoUrl, `file://${uploads.at(-1)?.file}`);
  assert.equal(uploads[0].key, uploads[1].key, "同一个原片重复存是同一个文件");
});

test("存储一直不回音：到点就算没成，不陪它等到函数被杀", async (t) => {
  const dir = scratchDir(t);
  installMemoryStorage(t, dir);
  const filePath = path.join(dir, "film.mp4");
  writeFileSync(filePath, "film");
  let uploads = 0;
  (getStorageProvider() as unknown as Row).uploadBuffer = () => {
    uploads += 1;
    return new Promise(() => {});
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const now = Date.now();
  const saving = stitchTest.persistStitchedFile(
    filePath,
    "final-videos/final-1/film.mp4",
    createMediaBudget({ deadlineAt: now + 30_000, now: () => now }),
  );
  while (uploads === 0) await new Promise(setImmediate);
  t.mock.timers.tick(30_000);
  await assert.rejects(saving, /upload timed out after 30s/);
});

test("integration：取原片断一次，真合成出来；文件名认得出是哪条片，原片也存了一份自己的", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = scratchDir(t);
  const original = readFileSync(await makeClip(path.join(dir, "clip.mp4"), { durationSec: 2, audio: { kind: "none" } }));
  let requests = 0;
  const server = createServer((req, res) => {
    requests += 1;
    if (requests === 1) return void req.socket.destroy();
    res.writeHead(200, { "content-length": original.length });
    res.end(original);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => void server.close());
  t.after(setDownloadRetryDelaysForTests([0]));

  const { store, film } = footageDone(t);
  store.videoJob[0].outputVideoUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/clip.mp4`;
  const uploads = installMemoryStorage(t, dir);

  const claimed = await claimNextReadyFinalVideo({ prepare: () => null });
  assert.ok(claimed);
  const outcome = await runClaimedStitchAttempt(claimed);
  assert.equal(outcome.kind, "succeeded");
  assert.equal(requests, 2, "断了就地再取，没有重新排队");
  assert.equal(film().status, "READY");

  const keys = uploads.map((upload) => upload.key.replace(/\/\d{13}\//, "/<time>/"));
  /// 名字后面带着哪天做的（商家那边的日子）：隔天重做的不重名
  assert.ok(keys.some((key) => /^final-videos\/final-1\/<time>\/kates-maple-candles-poured-by-hand-2s-\d{4}-\d{2}-\d{2}\.mp4$/.test(key)), keys.join("\n"));
  const copy = store.videoJob[0].outputVideoUrl;
  assert.match(copy, /^file:/, "这一段从此用自己那一份");
  assert.ok(uploads.some((upload) => upload.key.startsWith("source-clips/final-1/") && copy.endsWith(path.basename(upload.file))));
  assert.deepEqual(readFileSync(fileURLToPath(copy)), original);
});

test("integration：片段打不开就不存，下次还从供应商那里取；怪不到片段的失败，原片照样先存下来", async (t) => {
  if (!(await ffmpegUsable())) return t.skip("ffmpeg not installed");
  const dir = scratchDir(t);
  const whole = readFileSync(await makeClip(path.join(dir, "clip.mp4"), { durationSec: 1, audio: { kind: "none" } }));
  let served = Buffer.from("still being written");
  const server = createServer((_req, res) => void res.end(served));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => void server.close());

  const { store, film } = footageDone(t);
  const supplierUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/clip.mp4`;
  store.videoJob[0].outputVideoUrl = supplierUrl;
  installMemoryStorage(t, dir);
  const storage = getStorageProvider() as unknown as Row;
  const upload = storage.uploadBuffer;
  storage.uploadBuffer = (bucket: string, body: Buffer, options: { key: string }) => {
    if (options.key.startsWith("final-videos/")) throw new Error("storage is down");
    return upload.call(storage, bucket, body, options);
  };
  const composeAgain = async () => {
    film().startedAt = new Date(Date.now() - 10 * minute);
    const claimed = await claimNextReadyFinalVideo({ prepare: () => null });
    assert.ok(claimed);
    return (await runClaimedStitchAttempt(claimed)).kind;
  };

  assert.equal(await composeAgain(), "requeued");
  assert.equal(store.videoJob[0].outputVideoUrl, supplierUrl);
  served = whole;
  assert.equal(await composeAgain(), "requeued");
  assert.match(store.videoJob[0].outputVideoUrl, /^file:/);
});
