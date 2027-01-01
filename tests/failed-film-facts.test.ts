import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../src/lib/db";
import { loadNeedsAttention } from "../src/lib/services/exchange-readings";
import { getUnifiedLibraryItem } from "../src/lib/services/unified-library-service";
import { filmInProgress, installFilmDb, type FilmStore, type Row } from "./helpers/film-db";

/**
 * 没做成的片：额度退没退、能不能照原样再试、什么时候没成（2027-01-01 复核）。
 * 页面拿到这几个字段之后怎么说话早有测试，字段本身从库里读出来对不对以前没有：算反了也全绿。
 * 成片页和「需要处理」读的是同一条片，说的必须一样。库是内存的，零计费。
 */

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const failedAt = minutesAgo(90);
/// 提交那一刻之后订单就不再更新；不能拿它当「没成的时间」
const submittedAt = minutesAgo(120);

const FILMS: Array<{ name: string; job?: Row; brief?: Row; finalVideo?: Row; facts: { cause: string; retryBlocked: string | null; creditReturned: boolean } }> = [
  {
    name: "视频模型没做成，额度已经退了",
    brief: { quotaRefundedAt: minutesAgo(88) },
    facts: { cause: "video_model", retryBlocked: null, creditReturned: true },
  },
  {
    name: "刚没成，额度还没退：不能说成已经退了",
    facts: { cause: "video_model", retryBlocked: null, creditReturned: false },
  },
  {
    name: "供应商收没收下还不知道：不摆「再试一次」，免得同一条片付两次",
    job: { submissionState: "ACK_UNKNOWN", externalJobId: null },
    brief: { quotaRefundedAt: minutesAgo(88) },
    facts: { cause: "unconfirmed", retryBlocked: "unconfirmed", creditReturned: true },
  },
  {
    name: "画面都拍好了，只差最后合成",
    job: { status: "SUCCEEDED", outputVideoUrl: "https://assets.example.test/clip.mp4", finishedAt: minutesAgo(100) },
    finalVideo: { status: "FAILED", ffmpegError: "fetch failed; gave up after 3 attempts", finishedAt: failedAt },
    facts: { cause: "finishing", retryBlocked: null, creditReturned: false },
  },
];

test("没做成的片：成片页和「需要处理」说的一样，而且是真的", async (t) => {
  const store: Partial<FilmStore> = {};
  FILMS.forEach((film, index) => {
    const rows = filmInProgress({
      order: { title: film.name, targetPlatform: null, productInput: null, createdAt: submittedAt, updatedAt: submittedAt },
      brief: { status: "RENDER_FAILED", durationSec: 15, updatedAt: new Date(), ...film.brief },
      finalVideo: { segmentCount: 1, postProduction: null, ...film.finalVideo },
      job: { status: "FAILED", errorMessage: "[provider:failed] upstream error", finishedAt: failedAt, ...film.job },
    }, index + 1);
    for (const [table, added] of Object.entries(rows) as Array<[keyof FilmStore, Row[]]>) store[table] = [...(store[table] ?? []), ...added];
  });
  installFilmDb(t, store);
  const products = db.productProfile as unknown as Row;
  const { findMany } = products;
  products.findMany = async () => [];
  t.after(() => { products.findMany = findMany; });

  for (const [index, film] of FILMS.entries()) {
    const owner = `owner-${index + 1}`;
    const [listed, page] = [await loadNeedsAttention(owner), await getUnifiedLibraryItem(owner, `order-${index + 1}`)];
    assert.equal(listed.items.length, 1, film.name);
    const [{ cause, retryBlocked, creditReturned, at }] = listed.items;
    assert.deepEqual({ cause, retryBlocked, creditReturned, at }, { ...film.facts, at: failedAt }, `「需要处理」：${film.name}`);
    assert.deepEqual(
      { cause: page?.failureCause, retryBlocked: page?.retryBlocked, creditReturned: page?.creditReturned, at: page?.endedAt },
      { ...film.facts, at: failedAt },
      `成片页：${film.name}`,
    );
    assert.equal(page?.canRetry, film.facts.retryBlocked === null, film.name);
  }
});
