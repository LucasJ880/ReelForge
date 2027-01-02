/**
 * 写脚本和提交出片时网络断了怎么办（创作页）：断了不等于没成，先去服务端问；要再交，永远用同一把键。
 * 假的网络和时钟：一次 fetch 就是剧本里的下一步，睡觉只拨钟。
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CustomerFacingError } from "../src/lib/api/customer-error-text";
import {
  RequestRefused,
  SCRIPT_MAY_APPEAR_MS,
  SCRIPT_WAIT_MS,
  approveRound,
  cancelRound,
  cancelSubmission,
  filmAlreadySubmitted,
  findRoundToResume,
  isSameRound,
  lookBack,
  redrawFrame,
  requestFilm,
  requestRound,
  waitForRound,
  waitForSubmittedRound,
  type RequestEnvironment,
} from "../src/lib/create/round-request";
import { attemptFor, loadStoredAttempt, persistStoredAttempt } from "../src/lib/create/stored-attempt";

type Step = { takes?: number; status?: number; body?: unknown; drop?: true; silent?: true };
type Method = "POST" | "GET" | "DELETE";
type Call = { method: Method; url: string; key: string | null; body: string | null; at: number };

const SUBMISSION = {
  fingerprint: JSON.stringify({ prompt: "Muslin baby bibs", durationSec: 15, aspectRatio: "9:16", sourceAssetIds: ["a", "b"] }),
  key: "key-1",
  body: "{\"prompt\":\"Muslin baby bibs\"}",
};
const CONTEXT = { prompt: "Muslin baby bibs", durationSec: 15, aspectRatio: "9:16", sourceAssets: [{ id: "a" }, { id: "b" }] };
const RUN = { id: "run-1", status: "GENERATING" };

/// 没给时限的那几次：连接悄悄断了，真的浏览器就永远等下去
const waitsForever: string[] = [];

/** steps：每次请求按方法取下一步；取完了 GET 一律回「还没有」。`silent` = 连接悄悄断了，只有时限到了才知道。 */
function network(steps: { POST: Step[]; GET?: Step[]; DELETE?: Step[] }) {
  const calls: Call[] = [];
  let clock = 1_000_000;
  const queues = { POST: [...steps.POST], GET: [...(steps.GET ?? [])], DELETE: [...(steps.DELETE ?? [])] };
  const env: RequestEnvironment = {
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    online: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      const method = (init?.method ?? "GET") as Method;
      calls.push({
        method,
        url,
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body: (init?.body as string | undefined) ?? null,
        at: clock,
      });
      const step = queues[method].shift() ?? (method === "GET" ? { body: { ok: true, resume: null } } : { drop: true });
      clock += step.takes ?? 100;
      if (step.drop) throw new TypeError("Failed to fetch");
      if (step.silent) {
        if (!init?.signal) waitsForever.push(`${method} ${url}`);
        throw new DOMException("signal timed out", "TimeoutError");
      }
      return new Response(typeof step.body === "string" ? step.body : JSON.stringify(step.body), { status: step.status ?? 200 });
    }) as typeof fetch,
  };
  return { env, calls, posts: () => calls.filter((call) => call.method === "POST") };
}

function watch(overrides: { cancelled?: () => boolean; signal?: AbortSignal; skip?: string[] } = {}) {
  let lost = 0;
  return {
    watch: {
      skip: overrides.skip ?? [],
      onLost: () => {
        lost += 1;
      },
      cancelled: overrides.cancelled ?? (() => false),
      signal: overrides.signal ?? new AbortController().signal,
    },
    lost: () => lost,
  };
}

test("写脚本写到一半断线：不再提交，去服务端等到那一轮写出来", async () => {
  const net = network({
    POST: [{ takes: 60_000, drop: true }],
    GET: [{ body: { ok: true, resume: null } }, { body: { ok: true, resume: null } }, { body: { ok: true, resume: { run: RUN, context: CONTEXT } } }],
  });
  const seen = watch();
  assert.deepEqual(await requestRound(SUBMISSION, seen.watch, net.env), RUN);
  assert.equal(net.posts().length, 1, "服务端多半还在写，断线后不能再交一次");
  assert.equal(seen.lost(), 1);
});

test("几秒内就断、服务端也没有：用同一把键、同样的内容再交一次", async () => {
  const net = network({ POST: [{ takes: 300, drop: true }, { takes: 90_000, body: { ok: true, run: RUN } }] });
  assert.deepEqual(await requestRound(SUBMISSION, watch().watch, net.env), RUN);
  assert.deepEqual(net.posts().map(({ key, body }) => ({ key, body })), [
    { key: "key-1", body: SUBMISSION.body },
    { key: "key-1", body: SUBMISSION.body },
  ]);
});

test("等够了写脚本的时间还没有，才用同一把键再交；网关超时（没有我们自己的 JSON）也按断线处理", async () => {
  const net = network({
    POST: [{ takes: 60_000, status: 504, body: "An error occurred with your deployment" }, { body: { ok: true, run: RUN } }],
  });
  const started = net.env.now();
  assert.deepEqual(await requestRound(SUBMISSION, watch().watch, net.env), RUN);
  const [, second] = net.posts();
  assert.ok(second.at - started >= SCRIPT_WAIT_MS, "脚本可能还在写，提早再交就会多写一份");
  assert.equal(second.key, "key-1");
});

test("服务端明确说没写成：不重试，把错误码原样交出去", async () => {
  const net = network({ POST: [{ status: 503, body: { ok: false, code: "DIRECTOR_SCRIPT_FAILED", error: "没写成" } }] });
  const seen = watch();
  await assert.rejects(requestRound(SUBMISSION, seen.watch, net.env), (error: unknown) => {
    assert.ok(error instanceof RequestRefused);
    assert.equal(error.payload?.code, "DIRECTOR_SCRIPT_FAILED");
    return true;
  });
  assert.equal(net.calls.length, 1);
  assert.equal(seen.lost(), 0);
});

test("同一把键还在处理：接着等，不说断线", async () => {
  const net = network({
    POST: [{ status: 409, body: { ok: false, code: "REQUEST_IN_PROGRESS" } }, { body: { ok: true, run: RUN } }],
  });
  const seen = watch();
  assert.deepEqual(await requestRound(SUBMISSION, seen.watch, net.env), RUN);
  assert.equal(seen.lost(), 0);
});

test("断线后商家取消了：不再提交；那一轮后来写出来了就交回去（好让页面去服务端取消），没写出来就是 null", async () => {
  const appears = network({
    POST: [{ takes: 500, drop: true }],
    GET: [{ body: { ok: true, resume: null } }, { body: { ok: true, resume: { run: RUN, context: CONTEXT } } }],
  });
  assert.deepEqual(await requestRound(SUBMISSION, watch({ cancelled: () => true }).watch, appears.env), RUN);
  assert.equal(appears.posts().length, 1);

  const never = network({ POST: [{ takes: 500, drop: true }] });
  assert.equal(await requestRound(SUBMISSION, watch({ cancelled: () => true }).watch, never.env), null);
  assert.equal(never.posts().length, 1);
});

test("脚本还没写出来就取消：拿提交用的那把键去停；没送到就再说，服务端答了就不再说，始终不抛错", async () => {
  const heard = network({ POST: [], DELETE: [{ drop: true }, { body: { ok: true, cancelled: true } }] });
  await cancelSubmission("key-1", heard.env);
  assert.deepEqual(heard.calls.map(({ method, url, key }) => [method, url, key]), [
    ["DELETE", "/api/video-generation/storyboards", "key-1"],
    ["DELETE", "/api/video-generation/storyboards", "key-1"],
  ]);
  /// 已经拿去出片的停不了：说一遍就够，页面不用管
  const refused = network({ POST: [], DELETE: [{ status: 409, body: { ok: false, code: "STORYBOARD_IN_DISPATCH" } }] });
  await cancelSubmission("key-1", refused.env);
  assert.equal(refused.calls.length, 1);
  const offline = network({ POST: [] });
  await cancelSubmission("key-1", offline.env);
  assert.equal(offline.calls.length, 3);
});

test("离开了创作页：不再提交也不再问", async () => {
  const left = new AbortController();
  const net = network({ POST: [{ takes: 500, drop: true }] });
  net.env.sleep = async () => left.abort();
  await assert.rejects(requestRound(SUBMISSION, watch({ signal: left.signal }).watch, net.env), { name: "AbortError" });
  assert.equal(net.calls.length, 1);
});

test("认那一轮只认内容对得上的：别的内容、放弃过的那一轮都不算", async () => {
  assert.equal(isSameRound(SUBMISSION.fingerprint, CONTEXT), true);
  assert.equal(isSameRound(SUBMISSION.fingerprint, { ...CONTEXT, prompt: "Another product" }), false);
  assert.equal(isSameRound(SUBMISSION.fingerprint, { ...CONTEXT, sourceAssets: [{ id: "b" }, { id: "a" }] }), false);
  assert.equal(isSameRound("not json", CONTEXT), false);

  const signal = new AbortController().signal;
  const other = network({ POST: [], GET: [{ body: { ok: true, resume: { run: RUN, context: { ...CONTEXT, durationSec: 30 } } } }] });
  assert.equal(await waitForRound(SUBMISSION.fingerprint, 0, { signal, skip: [] }, other.env), null);
  const same = { body: { ok: true, resume: { run: RUN, context: CONTEXT } } };
  const discarded = network({ POST: [], GET: [same] });
  assert.equal(await waitForRound(SUBMISSION.fingerprint, 0, { signal, skip: ["run-1"] }, discarded.env), null);
  const taken = network({ POST: [], GET: [same] });
  assert.deepEqual((await waitForRound(SUBMISSION.fingerprint, 0, { signal, skip: ["run-0"] }, taken.env))?.run, RUN);
  assert.equal([...other.calls, ...discarded.calls, ...taken.calls].every((call) => call.method === "GET"), true, "等的时候绝不提交");
});

test("打开创作页问上一轮：没有 = null，一直问不到 = undefined（不能当成「已经不在了」）；指名的那一轮带着编号问", async () => {
  const signal = new AbortController().signal;
  const found = { run: RUN, context: CONTEXT };
  const flaky = network({ POST: [], GET: [{ drop: true }, { status: 503, body: "starting" }, { body: { ok: true, resume: found } }] });
  assert.deepEqual(await findRoundToResume("run/1", signal, flaky.env), found);
  assert.equal(flaky.calls[0]!.url, "/api/video-generation/storyboards?run=run%2F1");

  const none = network({ POST: [], GET: [{ body: { ok: true, resume: null } }] });
  assert.equal(await findRoundToResume(null, signal, none.env), null);
  assert.deepEqual(none.calls.map((call) => call.url), ["/api/video-generation/storyboards"]);

  const silent = network({ POST: [], GET: Array.from({ length: 10 }, () => ({ drop: true as const })) });
  assert.equal(await findRoundToResume("run-1", signal, silent.env), undefined);
  assert.equal(silent.calls.length, 5);

  const left = new AbortController();
  const leaving = network({ POST: [], GET: [{ drop: true }] });
  leaving.env.sleep = async () => left.abort();
  await assert.rejects(findRoundToResume(null, left.signal, leaving.env), { name: "AbortError" });
  assert.equal(leaving.calls.length, 1, "离开了就不再问");
});

test("选定画面时没收到答复：先看一眼，已经选定了就接着走；没选定才再说一遍", async () => {
  const approved = { id: "run-1", status: "APPROVED" };
  const heard = network({ POST: [{ drop: true }], GET: [{ body: { ok: true, run: approved } }] });
  assert.deepEqual(await approveRound("run-1", "frame-2", heard.env), approved);
  assert.deepEqual(heard.posts().map(({ url, body }) => [url, body]), [["/api/video-generation/storyboards/run-1/approve", '{"frameId":"frame-2"}']]);

  const lost = network({
    POST: [{ drop: true }, { body: { ok: true, run: approved } }],
    GET: [{ body: { ok: true, run: { ...approved, status: "AWAITING_APPROVAL" } } }],
  });
  assert.deepEqual(await approveRound("run-1", null, lost.env), approved);
  assert.deepEqual(lost.posts().map((call) => call.body), ["{}", "{}"]);

  /// 服务端说「状态变了」：别的窗口已经选定过 → 算选定；其实没有 → 照实说没成
  const conflict = { status: 409, body: { ok: false, code: "INVALID_STATE" } };
  const elsewhere = network({ POST: [conflict], GET: [{ body: { ok: true, run: approved } }] });
  assert.deepEqual(await approveRound("run-1", "frame-2", elsewhere.env), approved);
  const refused = network({ POST: [conflict], GET: [{ body: { ok: true, run: { ...approved, status: "GENERATING" } } }] });
  await assert.rejects(approveRound("run-1", "frame-2", refused.env), RequestRefused);
  assert.equal(refused.posts().length, 1);
});

test("重画没收到答复：那一张已经换成新的就算开始了；还是原来那张就如实说没成，绝不自己再交一次", async () => {
  const before = { id: "run-1", frames: [{ id: "frame-1" }, { id: "frame-2" }] };
  const after = { id: "run-1", frames: [{ id: "frame-1" }, { id: "frame-3" }] };
  const started = network({ POST: [{ drop: true }], GET: [{ body: { ok: true, run: after } }] });
  assert.deepEqual(await redrawFrame("run-1", "frame-2", { promptOverride: "closer" }, started.env), after);
  assert.deepEqual(started.posts().map(({ url, body }) => [url, body]), [
    ["/api/video-generation/storyboards/run-1/frames/frame-2/regenerate", '{"promptOverride":"closer"}'],
  ]);
  const unheard = network({ POST: [{ drop: true }], GET: [{ body: { ok: true, run: before } }] });
  await assert.rejects(redrawFrame("run-1", "frame-2", {}, unheard.env), TypeError);
  assert.equal(unheard.posts().length, 1, "每重画一次就要画一张新的");
});

test("连接悄悄断了、浏览器还在傻等：每一次往来到点就当断了，接着去问结果", async (t) => {
  const limits = t.mock.method(AbortSignal, "timeout");
  const silent = { silent: true } as const;
  const approved = { id: "run-1", status: "APPROVED", canCancel: false };
  const ok = { body: { ok: true, run: approved } };

  assert.deepEqual(await approveRound("run-1", "frame-2", network({ POST: [silent], GET: [silent, ok] }).env), approved);
  const film = network({ POST: [silent, { body: { ok: true, redirectTo: "/app/library/o1" } }] });
  assert.deepEqual(await requestFilm({ key: "k", body: "{}" }, film.env), { ok: true, redirectTo: "/app/library/o1" });
  assert.deepEqual(film.posts().map((call) => call.key), ["k", "k"], "还是那一条片");

  const redrawn = { id: "run-1", frames: [{ id: "frame-3" }] };
  const redraw = network({ POST: [silent], GET: [{ body: { ok: true, run: redrawn } }] });
  assert.deepEqual(await redrawFrame("run-1", "frame-2", {}, redraw.env), redrawn);
  assert.equal(redraw.posts().length, 1, "每重画一次就要画一张新的");

  await cancelRound("run-1", network({ POST: [silent, ok] }).env);
  const written = { run: RUN, context: CONTEXT };
  const waiting = network({ POST: [], GET: [silent, { body: { ok: true, resume: written } }] });
  assert.deepEqual(await waitForRound(SUBMISSION.fingerprint, waiting.env.now() + SCRIPT_WAIT_MS, { signal: new AbortController().signal, skip: [] }, waiting.env), written);
  const back = network({ POST: [], GET: [silent, { body: { ok: true, resume: written } }] });
  assert.deepEqual(await findRoundToResume(null, new AbortController().signal, back.env), written);

  assert.deepEqual(waitsForever, []);
  /// 服务端自己最久：提交出片等供应商确认 90 秒，重画一张 120 秒。没到那时候不能当它断了
  const given = limits.mock.calls.map((call) => call.arguments[0]);
  /// 选定开场画面只是往库里写一笔，20 秒等不到就当断了；别的往来最少给 60 秒
  const short = given.filter((limit) => limit < 60_000);
  assert.ok(short.length > 0 && short.every((limit) => limit === 20_000), String(given));
  assert.ok(given.includes(110_000) && given.includes(120_000), String(given));
});

test("放弃这一轮：没收到答复就再说一遍；已经结束的、不在了的也算停下了；明确没停成要抛出来", async () => {
  const done = { body: { ok: true, run: { id: "run-1", status: "CANCELLED" } } };
  const lost = network({ POST: [{ drop: true }, { status: 502, body: "bad gateway" }, done] });
  await cancelRound("run-1", lost.env);
  assert.deepEqual(new Set(lost.posts().map((call) => call.url)), new Set(["/api/video-generation/storyboards/run-1/cancel"]));
  assert.equal(lost.posts().length, 3);
  for (const code of ["INVALID_STATE", "NOT_FOUND"]) {
    await cancelRound("run-1", network({ POST: [{ status: 409, body: { ok: false, code } }] }).env);
  }
  await assert.rejects(cancelRound("run-1", network({ POST: [{ status: 500, body: { ok: false, code: "INTERNAL_ERROR" } }] }).env), RequestRefused);
  await assert.rejects(cancelRound("run-1", network({ POST: [] }).env), TypeError);
});

test("上次提交出片没等到答复就离开了：回来只看那一轮，已经交出去拍了才算提交好；绝不替商家再交", async () => {
  const fingerprint = JSON.stringify({ request: { rawPrompt: "Muslin baby bibs" }, storyboardRunId: "run-1" });
  const answer = (run: object) => network({ POST: [], GET: [{ body: { ok: true, run } }] });
  const filming = answer({ id: "run-1", status: "APPROVED", canCancel: false });
  assert.deepEqual(await filmAlreadySubmitted(fingerprint, filming.env), { runId: "run-1", prompt: "Muslin baby bibs" });
  for (const net of [
    answer({ id: "run-1", status: "APPROVED", canCancel: true }),
    answer({ id: "run-1", status: "AWAITING_APPROVAL", canCancel: true }),
    network({ POST: [], GET: [{ drop: true }] }),
  ]) {
    assert.equal(await filmAlreadySubmitted(fingerprint, net.env), null);
    assert.equal(net.posts().length, 0);
  }
  assert.equal(await filmAlreadySubmitted("not json"), null);
});

const NOTHING_LEFT = { form: CONTEXT, roundId: null, wantedRunId: null, script: null, film: null };
const LIST = "/api/video-generation/storyboards";

test("打开创作页回头看：先认表单里这份写成的那一轮，不拿「最近的一轮」当它；那一轮不在了就说一声", async () => {
  const signal = new AbortController().signal;
  const mine = { run: RUN, context: CONTEXT };
  const found = network({ POST: [], GET: [{ body: { ok: true, resume: mine } }] });
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, roundId: "run-1" }, signal, found.env), { kind: "round", round: mine });
  assert.deepEqual(found.calls.map((call) => call.url), [`${LIST}?run=run-1`]);

  const gone = network({ POST: [] });
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, roundId: "run-1" }, signal, gone.env), { kind: "closed" });

  /// 还没写成过脚本的表单：问最近的一轮，没有就什么都不说
  const latest = network({ POST: [], GET: [{ body: { ok: true, resume: mine } }, { body: { ok: true, resume: null } }] });
  assert.deepEqual(await lookBack(NOTHING_LEFT, signal, latest.env), { kind: "round", round: mine });
  assert.deepEqual(await lookBack(NOTHING_LEFT, signal, latest.env), { kind: "nothing" });
  assert.deepEqual(latest.calls.map((call) => call.url), [LIST, LIST]);

  /// 一直问不到，不能当成「已经不在了」
  const silent = network({ POST: [], GET: Array.from({ length: 5 }, () => ({ drop: true as const })) });
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, roundId: "run-1" }, signal, silent.env), { kind: "nothing" });
});

test("打开创作页回头看：点名要哪一轮就是哪一轮，别的没写完的脚本、没等到答复的提交都不插队", async () => {
  const signal = new AbortController().signal;
  const wanted = { run: { ...RUN, id: "run-9" }, context: CONTEXT };
  const script = { fingerprint: SUBMISSION.fingerprint, key: "key-1", startedAt: 1_000_000 };
  const film = { fingerprint: JSON.stringify({ request: { rawPrompt: "Another product" }, storyboardRunId: "run-2" }), key: "film-1", startedAt: 1_000_000 };
  const net = network({
    POST: [],
    GET: [{ body: { ok: true, run: { id: "run-2", status: "APPROVED", canCancel: false } } }, { body: { ok: true, resume: wanted } }],
  });
  const last = await lookBack({ ...NOTHING_LEFT, roundId: "run-2", wantedRunId: "run-9", script, film }, signal, net.env);
  assert.deepEqual(last, { kind: "round", round: wanted });
  assert.equal(net.calls.at(-1)!.url, `${LIST}?run=run-9`);
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, wantedRunId: "run-9" }, signal, network({ POST: [] }).env), { kind: "closed" });
});

test("打开创作页回头看：上次的提交先认——片已经在拍、脚本可能还在写；内容改过的、隔太久的不再等；全程不提交", async () => {
  const signal = new AbortController().signal;
  const script = { fingerprint: SUBMISSION.fingerprint, key: "key-1", startedAt: 1_000_000 };
  const film = { fingerprint: JSON.stringify({ request: { rawPrompt: "Muslin baby bibs" }, storyboardRunId: "run-1" }), key: "film-1", startedAt: 1_000_000 };
  const filming = network({ POST: [], GET: [{ body: { ok: true, run: { id: "run-1", status: "APPROVED", canCancel: false } } }] });
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, roundId: "run-1", film }, signal, filming.env), {
    kind: "filmed",
    runId: "run-1",
    prompt: "Muslin baby bibs",
  });

  const writing = network({ POST: [] });
  assert.deepEqual(await lookBack({ ...NOTHING_LEFT, script }, signal, writing.env), { kind: "writing", script });
  assert.equal(writing.calls.length, 0);
  assert.equal((await lookBack({ ...NOTHING_LEFT, form: { ...CONTEXT, prompt: "Another product" }, script }, signal, writing.env)).kind, "nothing");
  const later = network({ POST: [] });
  await later.env.sleep(SCRIPT_MAY_APPEAR_MS);
  assert.equal((await lookBack({ ...NOTHING_LEFT, script }, signal, later.env)).kind, "nothing");
  for (const net of [filming, writing, later]) assert.equal(net.posts().length, 0);

  const left = new AbortController();
  left.abort();
  await assert.rejects(lookBack(NOTHING_LEFT, left.signal, network({ POST: [] }).env), { name: "AbortError" });
});

test("提交出片时断线：同一把键、同样的内容再交，直到服务端给出答复", async () => {
  const accepted = { ok: true, nextUrl: "/app/library/order-1" };
  const net = network({
    POST: [
      { takes: 40_000, drop: true },
      { status: 409, body: { ok: false, code: "REQUEST_IN_PROGRESS" } },
      { body: accepted },
    ],
  });
  const connection: boolean[] = [];
  const order = { key: "film-1", body: "{}", onConnection: (lost: boolean) => void connection.push(lost) };
  assert.deepEqual(await requestFilm(order, net.env), accepted);
  assert.deepEqual(connection, [true, false, false], "断了告诉页面，又通了也告诉一声");
  assert.deepEqual(net.posts().map((call) => [call.url, call.key, call.body]), [
    ["/api/video-generation/dispatch", "film-1", "{}"],
    ["/api/video-generation/dispatch", "film-1", "{}"],
    ["/api/video-generation/dispatch", "film-1", "{}"],
  ]);
});

test("提交出片：服务端说上一次提交中断了，就把话原样交回去（按钮要说的是「再点一次」），不在后台一直问", async () => {
  const interrupted = { ok: false, code: "REQUEST_IN_PROGRESS", reason: "DISPATCH_INTERRUPTED" };
  const net = network({ POST: [{ status: 409, body: interrupted }] });
  assert.deepEqual(await requestFilm({ key: "film-1", body: "{}" }, net.env), interrupted);
  assert.equal(net.calls.length, 1);
});

test("提交出片：服务端明确拒绝就原样返回；一直连不上才说网络断了", async () => {
  const refused = { ok: false, code: "QUOTA_EXCEEDED" };
  const once = network({ POST: [{ status: 402, body: refused }] });
  assert.deepEqual(await requestFilm({ key: "film-1", body: "{}" }, once.env), refused);
  assert.equal(once.calls.length, 1);

  const offline = network({ POST: [] });
  await assert.rejects(
    requestFilm({ key: "film-1", body: "{}" }, offline.env),
    (error: unknown) => error instanceof CustomerFacingError && error.code === "NETWORK_ERROR",
  );
  assert.ok(offline.calls.length > 3);
  assert.equal(new Set(offline.calls.map((call) => call.key)).size, 1);
});

test("幂等键跟着内容走：同样的内容接着用原来的键，改了内容换一把；存在这台设备上，隔天作废", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  const first = attemptFor(null, "content-1", 1_000, () => "k1");
  persistStoredAttempt(storage, "attempt:user-1", first);
  const reopened = loadStoredAttempt(storage, "attempt:user-1", 2_000);
  assert.deepEqual(reopened, { fingerprint: "content-1", key: "k1", startedAt: 1_000 });
  assert.deepEqual(attemptFor(reopened, "content-1", 5_000, () => "k2"), { fingerprint: "content-1", key: "k1", startedAt: 5_000 });
  assert.equal(attemptFor(reopened, "content-2", 5_000, () => "k2").key, "k2");

  assert.equal(loadStoredAttempt(storage, "attempt:user-2", 2_000), null, "别的账号看不到");
  assert.equal(loadStoredAttempt(storage, "attempt:user-1", 1_000 + 25 * 60 * 60_000), null);
  store.set("attempt:user-1", "{broken");
  assert.equal(loadStoredAttempt(storage, "attempt:user-1"), null);
  persistStoredAttempt(storage, "attempt:user-1", null);
  assert.equal(store.size, 0);
});

/// 刷新之后等的是上一次提交：服务端说它没在写、也没有那一份，就不用干等五分钟
test("刷新后接着等：带着那把键去问；没在写、也没有，连着两次而且过了头十几秒 → 没写成；别处取消了 → 取消；只看，从不再交一次", async () => {
  const signal = new AbortController().signal;
  const idle = { body: { ok: true, resume: null, writing: false, cancelled: false } };
  const busy = { body: { ok: true, resume: null, writing: true, cancelled: false } };
  const failed = network({ POST: [], GET: [busy, idle, busy, idle, idle] });
  const attempt = { fingerprint: SUBMISSION.fingerprint, key: SUBMISSION.key, startedAt: failed.env.now() - 60_000 };
  assert.equal(await waitForSubmittedRound(attempt, { signal, skip: [] }, failed.env), "not_written");
  assert.equal(failed.calls.length, 5, "中间又说在写，就从头数：连着两次才算");
  assert.ok(failed.calls.every((call) => call.method === "GET" && call.key === SUBMISSION.key));

  /// 刚交上去的头十几秒，服务端可能还没登记：这时候的「没在写」不算数
  const early = network({ POST: [], GET: [idle, idle, idle, { body: { ok: true, resume: { run: RUN, context: CONTEXT }, writing: false } }] });
  const fresh = { ...attempt, startedAt: early.env.now() };
  assert.deepEqual(await waitForSubmittedRound(fresh, { signal, skip: [] }, early.env), { run: RUN, context: CONTEXT });

  const cancelled = network({ POST: [], GET: [{ body: { ok: true, resume: null, writing: false, cancelled: true } }] });
  assert.equal(await waitForSubmittedRound(attempt, { signal, skip: [] }, cancelled.env), "cancelled");

  /// 服务端不说在不在写（老答复、问不到）：照旧等到点，最久 210 秒多一点，不是五分钟
  const silent = network({ POST: [] });
  const old = { ...attempt, startedAt: silent.env.now() };
  assert.equal(await waitForSubmittedRound(old, { signal, skip: [] }, silent.env), null);
  assert.ok(silent.env.now() - old.startedAt < SCRIPT_WAIT_MS + 30_000);
  assert.equal([...failed.calls, ...early.calls, ...cancelled.calls, ...silent.calls].some((call) => call.method === "POST"), false);
});

test("问上次那一次的接口：先看登记、再找那一轮；没带键就不多说", async () => {
  const route = await readFile("src/app/api/video-generation/storyboards/route.ts", "utf8");
  const get = route.slice(route.indexOf("export async function GET("), route.indexOf("function readIdempotencyKey("));
  assert.ok(get.indexOf("storyboardWritingState(") > 0 && get.indexOf("storyboardWritingState(") < get.indexOf("findResumableStoryboardRunForUser("), "顺序反了会漏掉刚写完的那一份");
  assert.match(get, /\.\.\.\(idempotencyKey \? \{ writing: submission === "writing", cancelled: submission === "cancelled" \} : \{\}\)/);
  const writing = await readFile("src/components/video-generation/use-script-writing.ts", "utf8");
  assert.match(writing, /if \(found === "not_written"\) throw new RequestRefused\(0, null\);/, "和平常没写成一样：说一句，这一次不再留着");
  assert.match(writing, /if \(found === "cancelled"\) \{\s+keep\(null\);\s+watch\.cancel\(\);\s+return null;/);
});

/// 断着网按「生成视频」：先过的是选定画面这一半，以前它一声不吭地等网络回来
test("选定画面时断了网：歇一会儿、等网络之前就说断了，等到答复再说通了；这一步最多等 20 秒就当断了", async () => {
  const approved = { id: "run-1", status: "APPROVED" };
  const said: Array<[boolean, number]> = [];
  const lost = network({ POST: [{ drop: true }, { body: { ok: true, run: approved } }], GET: [{ body: { ok: true, run: { ...approved, status: "AWAITING_APPROVAL" } } }] });
  const slept: number[] = [];
  const sleep = lost.env.sleep;
  lost.env.sleep = async (ms) => {
    slept.push(said.length);
    await sleep(ms);
  };
  assert.deepEqual(await approveRound("run-1", "frame-2", lost.env, (down) => said.push([down, lost.calls.length])), approved);
  assert.deepEqual(said.map(([down]) => down), [true, false]);
  assert.deepEqual(slept, [1], "先说断了，再歇");
  const fine = network({ POST: [{ body: { ok: true, run: approved } }] });
  const quiet: boolean[] = [];
  await approveRound("run-1", "frame-2", fine.env, (down) => quiet.push(down));
  assert.deepEqual(quiet, [false]);
  const source = await readFile("src/lib/create/round-request.ts", "utf8");
  assert.match(source, /const APPROVE_TIMEOUT_MS = 20_000;/);
  assert.match(source, /signal: AbortSignal\.timeout\(APPROVE_TIMEOUT_MS\) \},/);
  assert.equal(source.split("APPROVE_TIMEOUT_MS").length - 1, 2, "别的往来还是各自的上限");
  assert.match(await readFile("src/components/video-generation/create-studio.tsx", "utf8"), /approveRound<StoryboardRunView>\(current\.id, frameId, undefined, order\.onConnection\)/);
});
