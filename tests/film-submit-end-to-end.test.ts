import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import { settleLostDispatchRequests } from "../src/lib/services/dispatch-request-sweep";
import { rechargeRefundedBriefForSession, reconcileUndeliveredQuotaRefunds } from "../src/lib/services/quota-refund-service";
import { currentUsagePeriodKey } from "../src/lib/services/quota-service";
import { cancelUnifiedOrderForUser } from "../src/lib/services/single-video-cancel-service";
import { sweepStuckTasks } from "../src/lib/services/sweep-service";
import { executeVideoDispatch } from "../src/lib/services/video-dispatch-runner";
import { pollRunningJobs, retryFailedVideoJob, __test__ as videoTest } from "../src/lib/services/video-service";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import { ProviderSubmissionError } from "../src/lib/video-generation/providers/submission-error";
import { chargedAmount, type FilmDb, type Row } from "./helpers/film-db";
import { approvedStoryboard, installDispatch, OWNER, type DispatchHarness } from "./helpers/film-dispatch";

/**
 * 从按下「开始生成」到拿到答复，每一处断开会怎样（2026-12-31，审计 reliability-ops 3、9、10、13，creation-ux 19）。
 * 一条 15 秒片扣 1 条 + 1 段 = 2。供应商和数据库都是替身，零计费。
 */

const ONE_FILM = 2;
const MIN = 60_000;
const later = (minutes: number) => new Date(Date.now() + minutes * MIN);

const request = (film: FilmDb): Row => film.store.videoDispatchRequest[0];
const films = (film: FilmDb) => film.store.videoBrief.length;

/** 让请求停在几分钟之前：当成过了这么久。 */
function age(film: FilmDb, minutes: number): void {
  for (const row of film.store.videoDispatchRequest) row.createdAt = new Date(row.createdAt.getTime() - minutes * MIN);
}

/** 扣费那一笔写进去了，回音没等到。 */
function loseChargeAnswer(film: DispatchHarness): void {
  const client = db as unknown as Row;
  const transaction = client.$transaction;
  let lost = false;
  client.$transaction = async (operation: unknown) => {
    const logs = film.store.usageLog.length;
    const value = await transaction(operation);
    if (!lost && film.store.usageLog.length > logs) {
      lost = true;
      throw new Error("connection terminated unexpectedly");
    }
    return value;
  };
}

const rejectedByProvider = () => {
  throw new ProviderSubmissionError("no capacity", { providerId: "shuyu", stage: "provider_response", providerConfirmedNoJob: true });
};

test("one press: one film, one charge, and the answer opens that film's own page", async (t) => {
  const film = installDispatch(t);
  const first = await film.press("press-1");

  assert.equal(first.status, 200);
  assert.equal(first.body.nextUrl, `/app/library/${film.store.deliveryOrder[0].id}`);
  assert.equal(film.store.deliveryOrder[0].createdById, "owner-1");
  assert.equal(film.store.deliveryOrder[0].productCategory, "unified_input", "片子的页面只认这一类单");
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
  assert.equal(film.store.contentAngle[0].localeNotes.dispatchRequestId, request(film).id, "这条片是哪次提交扣的额度，记在片子上");

  const again = await film.press("press-1");
  assert.deepEqual(again, first, "同一个提交标识再来一次，答复一字不差");
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
});

/// 2027-01-01：以前有品牌就叫「品牌 · 15s ad」，中文描述套一张窗帘行业的关键词表；存进库的名字只能是商家自己的话
test("the film is filed under the first line the merchant wrote, in the merchant's words, for a Canadian shop", async (t) => {
  const french = "Bougie à la lavande coulée à la main à Sherbrooke";
  const titles: Array<[description: string, language: string, title: string]> = [
    [`\n  ${french}  \nDimensions réelles du produit\u00a0: 8 cm de haut`, "fr-CA", french],
    ["Blackout curtains for a bedroom, made to measure", "en-CA", "Blackout curtains for a bedroom, made to measure"],
    ["遮光窗帘，按尺寸定做\n商品实际大小：宽 1.4 米", "zh-CN", "遮光窗帘，按尺寸定做"],
    [`${"a".repeat(199)}🧁🧁`, "en-CA", `${"a".repeat(199)}🧁`],
    ["   ", "en-CA", "Clay mug"],
  ];
  const runs = titles.map((_, index) => approvedStoryboard({ id: `storyboard-${index + 1}`, idempotencyKey: `round-${index + 1}` }));
  const film = installDispatch(t, runs);
  for (const [index, [description, language]] of titles.entries()) {
    film.forgetSupplier();
    const made = await executeVideoDispatch({
      actor: OWNER,
      idempotencyKeyHeader: `press-${index + 1}`,
      body: {
        request: {
          ...buildMachineDispatchRequest({ prompt: "x", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["asset-1"], styleTemplateId: null }),
          rawPrompt: description,
          language,
          brandKit: { brandName: "Aux Petits Pots" },
        },
        storyboardRunId: `storyboard-${index + 1}`,
      },
    });
    assert.equal(made.status, 200, JSON.stringify(await made.json()));
  }
  assert.deepEqual(film.store.deliveryOrder.map((order) => order.title), titles.map(([, , title]) => title));
  assert.deepEqual([...new Set(film.store.deliveryOrder.map((order) => order.targetCountry))], ["CA"]);
});

test("a round made before scripts existed: nothing is started or charged, and the merchant is told to write the script again", async (t) => {
  const film = installDispatch(t, [approvedStoryboard({ visualReference: null })]);
  const answer = await film.press("press-1");

  assert.equal(answer.status, 422);
  assert.equal(answer.body.reason, "SCRIPT_RESTART_NEEDED", "只说「填得不对」，商家不知道该重写脚本");
  assert.equal(films(film), 0);
  assert.equal(chargedAmount(film.store), 0);
});

test("the supplier is down for a moment: the same press goes through once it is back, and is charged once", async (t) => {
  const film = installDispatch(t);
  film.supplierUp = false;
  const down = await film.press("press-1");
  assert.equal(down.status, 503);
  assert.equal(down.body.retryable, true);
  assert.equal(chargedAmount(film.store), 0);
  assert.equal(film.store.storyboardRun[0].dispatchReservationKey, null, "没做成就不占着脚本");

  film.supplierUp = true;
  const [one, two] = await Promise.all([film.press("press-1"), film.press("press-1")]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409], "两次点击撞在一起，只有一次接得走");
  assert.equal(film.submits.length, 1);
  assert.equal(films(film), 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
  assert.equal(film.store.videoDispatchRequest.length, 1);

  assert.equal((await film.press("press-1")).status, 200);
  assert.equal(film.submits.length, 1, "做成之后再来，只重放答复");
});

/// 2027-01-01 复核：以前「额度用完了」被当成这次提交的最终答复，加了额度也一直重放，同一份脚本一整天交不上
test("no videos left: nothing is kept, and the same press goes through once there is room again", async (t) => {
  const film = installDispatch(t);
  film.store.userUsagePeriod.push({ id: "month-1", userId: "owner-1", periodKey: currentUsagePeriodKey(), resource: "VIDEO_DISPATCH", amount: 30 });
  const month = () => film.store.userUsagePeriod.find((row) => row.id === "month-1")!;
  const refused = await film.press("press-1");
  assert.deepEqual([refused.status, refused.body.code, refused.body.action], [429, "QUOTA_EXCEEDED", "view_usage"]);
  assert.equal(film.store.storyboardRun[0].dispatchReservationKey, null, "没做成就不占着脚本");
  assert.equal((await film.press("press-1")).body.code, "QUOTA_EXCEEDED", "还没有额度时照样说没有");
  assert.deepEqual([films(film), film.store.usageLog.length], [0, 0]);

  month().amount = 29;
  assert.equal((await film.press("press-1")).status, 200);
  assert.deepEqual([film.submits.length, films(film), month().amount], [1, 1, 30]);
});

test("videos left, but re-shoots used up what can be filmed this month: the answer says that, not \"no videos left\"", async (t) => {
  const film = installDispatch(t);
  film.store.userUsagePeriod.push(
    { id: "month-1", userId: "owner-1", periodKey: currentUsagePeriodKey(), resource: "VIDEO_DISPATCH", amount: 2 },
    { id: "month-2", userId: "owner-1", periodKey: currentUsagePeriodKey(), resource: "SEEDANCE_SEGMENT", amount: 60 },
  );
  const refused = await film.press("press-1");
  assert.deepEqual([refused.status, refused.body.code, refused.body.reason], [429, "QUOTA_EXCEEDED", "FILMING_LIMIT_REACHED"]);
  assert.equal(film.store.userUsagePeriod[0].amount, 2, "条数没有被扣掉");
  assert.equal(films(film), 0);
});

test("the same script sent from two tabs at once: one film, one charge", async (t) => {
  const film = installDispatch(t);
  const answers = await Promise.all([film.press("tab-1"), film.press("tab-2")]);
  const lost = answers.find((answer) => answer.status !== 200)!;
  assert.equal(answers.filter((answer) => answer.status === 200).length, 1);
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
  assert.ok(["REQUEST_IN_PROGRESS", "STORYBOARD_ALREADY_USED"].includes(lost.body.reason), JSON.stringify(lost.body));

  const afterwards = await film.press("tab-3");
  assert.equal(afterwards.status, 409);
  assert.equal(afterwards.body.reason, "STORYBOARD_ALREADY_USED");
  assert.equal(films(film), 1);
});

test("the charge went through but its answer was lost: the film is made and paid for once", async (t) => {
  const film = installDispatch(t);
  loseChargeAnswer(film);
  const answer = await film.press("press-1");
  assert.equal(answer.status, 200);
  assert.equal(chargedAmount(film.store), ONE_FILM);
  assert.ok(request(film).quotaConsumedAt, "扣过费记在请求行上，没成才退得回来");
});

test("the charge was refused by the database before anything was written: pressing again charges once", async (t) => {
  const film = installDispatch(t);
  let drops = 1;
  film.before = ({ table, method }) => {
    if (table === "userUsagePeriod" && method === "upsert" && drops-- > 0) throw new Error("connection reset");
  };
  const first = await film.press("press-1");
  assert.equal(first.body.code, "QUOTA_CHECK_UNAVAILABLE");
  assert.equal(chargedAmount(film.store), 0);
  assert.equal((await film.press("press-1")).status, 200);
  assert.equal(chargedAmount(film.store), ONE_FILM);
});

for (const [name, breakIt] of [
  [
    "nobody can tell whether the charge went through",
    (film: DispatchHarness) => {
      loseChargeAnswer(film);
      film.before = ({ table, method }) => {
        if (table === "usageLog" && method === "findMany") throw new Error("connection reset");
      };
    },
  ],
  [
    "the mark that says the credit was taken cannot be written",
    (film: DispatchHarness) => {
      film.before = ({ table, method, args }) => {
        if (table === "videoDispatchRequest" && method === "updateMany" && args.data.quotaConsumedAt) throw new Error("connection reset");
      };
    },
  ],
] as const) {
  test(`${name}: nothing is sent, the credit comes back once, and the same press works afterwards`, async (t) => {
    const film = installDispatch(t);
    breakIt(film);
    const broken = await film.press("press-1");
    assert.equal(broken.status, 503);
    assert.equal(broken.body.reason, "DISPATCH_INTERRUPTED");
    assert.equal(film.submits.length, 0);
    assert.equal(request(film).state, "PROCESSING", "说不准的事不写成最终答复");

    film.before = () => {};
    assert.deepEqual((await film.press("press-1")).body.reason, undefined, "刚断开时只说正在处理");
    assert.equal((await film.press("tab-2")).body.reason, "REQUEST_IN_PROGRESS", "换个标签页也不会再扣一次");
    assert.deepEqual(await settleLostDispatchRequests(later(14)), [], "一刻钟之内当它还在跑");
    assert.equal(chargedAmount(film.store), ONE_FILM);

    age(film, 6);
    assert.equal((await film.press("press-1")).body.reason, "DISPATCH_INTERRUPTED", "超过接口能跑的时长就明说中途断了");

    age(film, 10);
    const runs = await Promise.all([settleLostDispatchRequests(), settleLostDispatchRequests()]);
    assert.deepEqual(runs.flat(), [request(film).id], "两台机器同时清扫，只有一台收口");
    assert.equal(chargedAmount(film.store), 0);
    assert.equal(film.store.storyboardRun[0].dispatchReservationKey, null);

    const retried = await film.press("press-1");
    assert.equal(retried.status, 200);
    assert.equal(film.submits.length, 1);
    assert.equal(chargedAmount(film.store), ONE_FILM);

    videoTest.__setStatusFetcherForTests(async (jobId) => ({ jobId, status: "failed", rawProviderStatus: "refunded" }));
    t.after(() => videoTest.__setStatusFetcherForTests(null));
    await pollRunningJobs(30);
    await reconcileUndeliveredQuotaRefunds(later(20));
    assert.equal(chargedAmount(film.store), 0);
    await rechargeRefundedBriefForSession(OWNER, film.store.videoBrief[0].id);
    assert.equal(chargedAmount(film.store), ONE_FILM, "同一个请求扣过两次，重试也只补扣一条的");
  });
}

/** 每分钟那一轮清扫，照线上走：它只在有数据库地址时才收中途断掉的提交。地址是假的，不会真的去连。 */
async function sweepEachMinute(t: TestContext) {
  const before = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://nobody@127.0.0.1:1/none";
  t.after(() => {
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
  });
  return (await sweepStuckTasks()).settledDispatchRequests;
}

/// 2027-01-01 复核：扣费记上了、片子还没建，是这份清扫存在的理由，以前却没有一条测试走到；把规则删掉也全绿
for (const [name, cut] of [
  [
    "the function is killed right after the charge is written down",
    async (film: DispatchHarness) => {
      const requests = db.videoDispatchRequest as unknown as Row;
      const { updateMany } = requests;
      await new Promise<void>((killed) => {
        requests.updateMany = async (args: Row) => {
          const written = await updateMany(args);
          if (!args.data.quotaConsumedAt) return written;
          killed();
          return new Promise(() => {}); // 这个进程到此为止，后面一句也没跑
        };
        void film.press("press-1");
      });
      requests.updateMany = updateMany;
    },
  ],
  [
    "the database goes away while the film is being written down, and stays away",
    async (film: DispatchHarness) => {
      let away = false;
      film.before = ({ table, method }) => {
        away ||= table === "videoBrief" && method === "create";
        if (away) throw new Error("connection reset");
      };
      const answer = await film.press("press-1");
      assert.deepEqual([answer.status, answer.body.reason], [503, "DISPATCH_INTERRUPTED"], "还没交给供应商，不能说成「收没收到还不知道」");
      film.before = () => {};
    },
  ],
] as const) {
  test(`${name}: the credit comes back within 16 minutes, the script is free, and the same press makes one film`, async (t) => {
    const film = installDispatch(t);
    await cut(film);
    assert.deepEqual([request(film).state, request(film).quotaConsumedAt !== null, films(film)], ["PROCESSING", true, 0]);
    assert.equal(chargedAmount(film.store), ONE_FILM);

    age(film, 16);
    assert.deepEqual(await sweepEachMinute(t), [request(film).id]);
    assert.equal(chargedAmount(film.store), 0);
    assert.equal(film.store.storyboardRun[0].dispatchReservationKey, null);

    assert.equal((await film.press("press-1")).status, 200);
    assert.deepEqual([film.submits.length, films(film), chargedAmount(film.store)], [1, 1, ONE_FILM]);
  });
}

test("the film was made but its answer could not be stored: the merchant is told the truth, and money stays where it is", async (t) => {
  const film = installDispatch(t);
  film.before = ({ table, method, args }) => {
    if (table === "videoDispatchRequest" && method === "updateMany" && args.data.responseStatus) throw new Error("connection reset");
  };
  const answer = await film.press("press-1");
  assert.equal(answer.status, 200);
  assert.equal(request(film).state, "PROCESSING");

  film.before = () => {};
  assert.equal((await film.press("press-1")).body.reason, "STORYBOARD_ALREADY_USED", "片子在成品库里，不是出错");
  age(film, 16);
  assert.deepEqual(await settleLostDispatchRequests(), [request(film).id]);
  assert.equal(chargedAmount(film.store), ONE_FILM, "片子在做，钱不退");
  assert.equal(film.store.videoJob[0].status, "RUNNING");

  const again = await film.press("press-1");
  assert.equal(again.status, 409);
  assert.equal(again.body.reason, "STORYBOARD_ALREADY_USED");
  assert.equal(film.submits.length, 1, "收口之后同一个提交标识也不会做出第二条");
});

test("the film could not be written down: the credit is back at once and the same press works", async (t) => {
  const film = installDispatch(t);
  let drops = 1;
  film.before = ({ table, method }) => {
    if (table === "videoBrief" && method === "create" && drops-- > 0) throw new Error("connection reset");
  };
  const first = await film.press("press-1");
  assert.equal(first.status, 500);
  assert.equal(first.body.retryable, true);
  assert.equal(chargedAmount(film.store), 0);
  assert.equal(films(film), 0);

  assert.equal((await film.press("press-1")).status, 200);
  assert.equal(film.submits.length, 1);
  assert.equal(chargedAmount(film.store), ONE_FILM);
});

test("cancelled while it is being submitted: not reported as an error, stays cancelled, and the credit comes back once", async (t) => {
  const film = installDispatch(t);
  film.onSubmit = async () => {
    const cancelled = await cancelUnifiedOrderForUser("owner-1", film.store.deliveryOrder[0].id);
    assert.equal(cancelled.ok, true);
    return "task-late";
  };
  const answer = await film.press("press-1");
  assert.equal(answer.status, 200);
  assert.equal(answer.body.nextUrl, `/app/library/${film.store.deliveryOrder[0].id}`);
  assert.equal(answer.body.userStatus.status, "failed");
  assert.equal(film.store.videoJob[0].status, "CANCELLED");

  await pollRunningJobs(30);
  await reconcileUndeliveredQuotaRefunds();
  await reconcileUndeliveredQuotaRefunds();
  assert.equal(film.store.videoJob[0].status, "CANCELLED");
  assert.equal(film.store.videoBrief[0].status, "RENDER_FAILED");
  assert.equal(chargedAmount(film.store), 0);
});

test("cancelled right after \"try again\": the video is back at once, not when the sweep next runs", async (t) => {
  const film = installDispatch(t);
  assert.equal((await film.press("press-1")).status, 200);
  videoTest.__setStatusFetcherForTests(async (jobId) => ({ jobId, status: "failed", rawProviderStatus: "refunded" }));
  t.after(() => videoTest.__setStatusFetcherForTests(null));
  await pollRunningJobs(30);
  await reconcileUndeliveredQuotaRefunds(later(20));
  assert.equal(chargedAmount(film.store), 0);

  /// 「再试一次」：先补扣，再重新交给供应商
  const brief = film.store.videoBrief[0];
  await retryFailedVideoJob(film.store.videoJob[0].id, { charge: () => rechargeRefundedBriefForSession(OWNER, brief.id) });
  assert.equal(chargedAmount(film.store), ONE_FILM);

  const cancelled = await cancelUnifiedOrderForUser("owner-1", film.store.deliveryOrder[0].id);
  assert.deepEqual([cancelled.ok, cancelled.ok && cancelled.refundedBriefs], [true, 1]);
  assert.equal(chargedAmount(film.store), 0, "以前要等补扣满五分钟、清扫跑到才还");
  await reconcileUndeliveredQuotaRefunds(later(20));
  assert.equal(chargedAmount(film.store), 0, "只还一次");
});

test("the supplier says no: the credit comes back once and the answer points to the film, not to a new one", async (t) => {
  const film = installDispatch(t);
  film.onSubmit = rejectedByProvider;
  const answer = await film.press("press-1");
  assert.equal(answer.status, 503);
  assert.equal(answer.body.reason, "FILM_NOT_ACCEPTED");
  assert.equal(chargedAmount(film.store), 0);
  assert.equal(film.store.videoJob[0].status, "FAILED");

  await reconcileUndeliveredQuotaRefunds(later(20));
  assert.equal(chargedAmount(film.store), 0, "清扫看得到这笔已经退过");
  assert.deepEqual(await film.press("press-1"), answer);
  assert.equal(films(film), 1);
});

test("two films sent at the same moment both end badly: each credit comes back once", async (t) => {
  const film = installDispatch(t, [approvedStoryboard(), approvedStoryboard({ id: "storyboard-2" })]);
  film.onSubmit = () => { throw new Error("socket hang up"); };
  const answers = await Promise.all([film.press("press-1", "storyboard-1"), film.press("press-2", "storyboard-2")]);
  assert.deepEqual(answers.map((answer) => answer.body.code), ["SUBMISSION_ACK_UNKNOWN", "SUBMISSION_ACK_UNKNOWN"]);
  assert.equal(chargedAmount(film.store), 2 * ONE_FILM);

  const settle = later(20);
  assert.equal((await reconcileUndeliveredQuotaRefunds(settle)).refundedBriefs.length, 2);
  assert.equal(chargedAmount(film.store), 0);
  await reconcileUndeliveredQuotaRefunds(settle);
  assert.equal(chargedAmount(film.store), 0);
});
