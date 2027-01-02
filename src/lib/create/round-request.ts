import { CustomerFacingError } from "@/lib/api/customer-error-text";
import type { StoredAttempt } from "@/lib/create/stored-attempt";

/**
 * 创作页和服务端之间的每一次往来：写脚本、选画面、提交出片，在坏网络里怎么走完。
 *
 * 写脚本要一到三分钟，手机切一下网、锁一下屏就会断。以前断了直接亮出「Failed to fetch」，脚本却还在服务端写着。
 * 规矩：断了不等于没成——先去服务端问有没有；要再交，永远用同一把幂等键，所以不会多写一轮、不会多出一条片。
 * 服务端明确说没成的，原样抛出去，不在这里重试。
 *
 * 客户端安全；网络、时钟都可以换掉，测试里不用真等。
 */
const STORYBOARDS_URL = "/api/video-generation/storyboards";
const DISPATCH_URL = "/api/video-generation/dispatch";

/// 服务端写脚本的总预算是 200 秒，再留一点余量：过了这个点还没有，多半是没写成
export const SCRIPT_WAIT_MS = 210_000;
/// 离开过又回来：提交了这么久还没出现，就不再等了
export const SCRIPT_MAY_APPEAR_MS = 5 * 60_000;
/// 刚提交的头十几秒，服务端可能还没来得及登记「正在写」：这之前不凭「没在写」下结论
const SETTLED_AFTER_MS = 15_000;
/// 手机网关会悄悄丢掉几分钟没动静的连接，浏览器还在傻等：到点就当断了，自己去问
const SCRIPT_POST_TIMEOUT_MS = 240_000;
/// 提交出片最久要等供应商确认 90 秒
const DISPATCH_WAIT_MS = 150_000;
/// 比这 90 秒再宽一点还没答复，就当连接已经断了：同一把键再交一次，问出来的还是那一次的结果
const DISPATCH_POST_TIMEOUT_MS = 110_000;
const CHECK_EVERY_MS = 4_000;
/// 锁屏之后有的连接再也等不来答复：到点就放弃这一次，再问一遍。别的往来服务端几秒就答完，都用这个数
const ANSWER_TIMEOUT_MS = 60_000;
/// 选定开场画面只是往库里写一笔：等不到就早点当断了（再问之前会先看一眼那一轮，不会选两次）
const APPROVE_TIMEOUT_MS = 20_000;
/// 重画一张要等供应商收下，服务端自己的上限是 120 秒
const REDRAW_TIMEOUT_MS = 120_000;
/// 几秒内就断：多半根本没送到，不用等，直接再交一次
const QUICK_DROP_MS = 5_000;
const MAX_POSTS = 5;
/// 刚打开页面时的第一次询问撞上冷启动、网络抖动是常事（0805 实测因此把一轮确认好的故事板弄丢了）：隔一会儿再问，约 15 秒
const RESUME_BACKOFF_MS = [0, 800, 2_000, 4_000, 8_000];

export interface RequestEnvironment {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** 有网了才返回 */
  online: () => Promise<void>;
}

const browser: RequestEnvironment = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  online: () =>
    navigator.onLine ? Promise.resolve() : new Promise((resolve) => window.addEventListener("online", () => resolve(), { once: true })),
};

interface FailurePayload {
  code?: string;
  reason?: string;
  [key: string]: unknown;
}

/** 服务端明确回了「没成」。界面用 payload 里的错误码说话，不显示它的文字。 */
export class RequestRefused extends Error {
  constructor(
    readonly status: number,
    readonly payload: FailurePayload | null,
  ) {
    super(payload?.code ?? `HTTP ${status}`);
    this.name = "RequestRefused";
  }
}

/** 调一个返回 `{ ok: true, run }` 的接口；没成抛 RequestRefused，网断了或到点没答复抛浏览器自己的错误。 */
async function callForRun<Run>(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch = browser.fetch,
): Promise<Run> {
  const response = await fetchFn(url, { ...init, signal: init.signal ?? AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
  const payload = (await response.json().catch(() => null)) as { ok?: boolean; run?: Run } | null;
  if (response.ok && payload?.ok && payload.run) return payload.run;
  throw new RequestRefused(response.status, payload as FailurePayload | null);
}

/// 不知道成没成：网断了、网关超时或被中间的网络拦了一道（回来的不是我们自己的 JSON）、或者服务端说同一把键还在处理
function outcomeUnknown(error: unknown): boolean {
  if (!(error instanceof RequestRefused)) return true;
  if (error.payload?.code) return error.payload.code === "REQUEST_IN_PROGRESS";
  return error.status >= 500 || error.status < 400;
}

const roundUrl = (runId: string) => `${STORYBOARDS_URL}/${encodeURIComponent(runId)}`;

const sendJson = (method: "POST" | "PATCH", body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** 看一眼这一轮现在怎么样。服务端每被问一次就把还没画完的画面往前推一步。 */
export function readRound<Run>(runId: string): Promise<Run> {
  return callForRun<Run>(roundUrl(runId), { cache: "no-store" });
}

/** 改一句台词。同一句再存一遍也一样，所以没收到答复时让商家再点一次就行。 */
export function saveSpokenLine<Run>(runId: string, edit: { shot: number; line: number; text: string }): Promise<Run> {
  return callForRun<Run>(roundUrl(runId), sendJson("PATCH", { lines: [edit] }));
}

/**
 * 重画一张开场画面（老故事板是其中一帧）。每重画一次就是一张新的帧，不能自己重交：
 * 没收到答复就看一眼，那一张已经换成新的了 = 重画已经开始。
 */
export async function redrawFrame<Run extends { frames: ReadonlyArray<{ id: string }> }>(
  runId: string,
  frameId: string,
  wishes: { promptOverride?: string; sourceAssetIds?: string[] },
  env: RequestEnvironment = browser,
): Promise<Run> {
  const url = `${roundUrl(runId)}/frames/${encodeURIComponent(frameId)}/regenerate`;
  try {
    return await callForRun<Run>(url, { ...sendJson("POST", wishes), signal: AbortSignal.timeout(REDRAW_TIMEOUT_MS) }, env.fetch);
  } catch (error) {
    if (!outcomeUnknown(error)) throw error;
    await env.sleep(CHECK_EVERY_MS);
    const current = await callForRun<Run>(roundUrl(runId), { cache: "no-store" }, env.fetch).catch(() => null);
    if (current && !current.frames.some((frame) => frame.id === frameId)) return current;
    throw error;
  }
}

/** 让服务端真停下这一轮。已经结束了、或者不在了，也算停下了；没停成就抛出去，界面不能当作取消了。 */
export async function cancelRound(runId: string, env: RequestEnvironment = browser): Promise<void> {
  for (let post = 1; ; post += 1) {
    try {
      await callForRun(`${roundUrl(runId)}/cancel`, { method: "POST" }, env.fetch);
      return;
    } catch (error) {
      if (error instanceof RequestRefused && /^(?:INVALID_STATE|NOT_FOUND)$/u.test(error.payload?.code ?? "")) return;
      /// 取消两次和取消一次一样，没收到答复就再说一遍
      if (!outcomeUnknown(error) || post === 3) throw error;
      await env.sleep(post * 2_000);
    }
  }
}

/**
 * 脚本还没写出来就取消：还不知道是哪一轮，只有提交用的那把键。服务端记下来，写完了也不再去画画面，
 * 这时候关掉页面也算数。没停成不用说：真写出来了，还在等它的那一边会再去停一次。
 */
export async function cancelSubmission(key: string, env: RequestEnvironment = browser): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await env.fetch(STORYBOARDS_URL, { method: "DELETE", headers: { "Idempotency-Key": key }, keepalive: true });
      if (response.status < 500) return;
    } catch {
      // 网断了：再说一遍，取消两次和取消一次一样
    }
    await env.sleep(attempt * 2_000);
  }
}

/**
 * 选定开场画面（只有一张的轮次 `frameId` 传 null）。
 * 没收到答复、或者服务端说「状态变了」，就先看一眼：其实已经选定了的，接着往下提交，不用商家再点一次。
 * `onConnection`：没等到答复报 true（在歇一会儿、等网络回来之前就报），等到了报 false。开拍总是先过这一半，
 * 断网时页面要在这里就说出来，不能让人对着一颗转个不停的按钮。
 */
export async function approveRound<Run extends { status: string }>(
  runId: string,
  frameId: string | null,
  env: RequestEnvironment = browser,
  onConnection?: (lost: boolean) => void,
): Promise<Run> {
  for (let post = 1; ; post += 1) {
    try {
      const run = await callForRun<Run>(
        `${roundUrl(runId)}/approve`,
        { ...sendJson("POST", frameId ? { frameId } : {}), signal: AbortSignal.timeout(APPROVE_TIMEOUT_MS) },
        env.fetch,
      );
      onConnection?.(false);
      return run;
    } catch (error) {
      const unanswered = outcomeUnknown(error);
      if (!unanswered && !(error instanceof RequestRefused && error.payload?.code === "INVALID_STATE")) throw error;
      if (unanswered) {
        onConnection?.(true);
        await env.sleep(post * 2_000);
        await env.online();
      }
      const current = await callForRun<Run>(roundUrl(runId), { cache: "no-store" }, env.fetch).catch(() => null);
      if (current?.status === "APPROVED") return current;
      if (!unanswered || post === MAX_POSTS) throw error;
    }
  }
}

/** 一轮故事板当初提交的内容（恢复接口随那一轮一起带回来）。 */
export interface RoundContext {
  prompt: string;
  durationSec: number;
  aspectRatio: string;
  sourceAssets: Array<{ id: string }>;
}

/** 服务端那一轮是不是这次提交的：内容和提交时的请求体对得上。 */
export function isSameRound(fingerprint: string, context: RoundContext): boolean {
  try {
    const body = JSON.parse(fingerprint) as {
      prompt: string;
      durationSec: number;
      aspectRatio: string;
      sourceAssetIds: string[];
    };
    return (
      body.prompt === context.prompt
      && body.durationSec === context.durationSec
      && body.aspectRatio === context.aspectRatio
      && body.sourceAssetIds.join() === context.sourceAssets.map((asset) => asset.id).join()
    );
  } catch {
    return false;
  }
}

interface RoundSearch {
  /** 离开了这一页：不再提交、也不再问（抛 AbortError）；下次打开页面再接着找 */
  signal: AbortSignal;
  /** 放弃过的那几轮：同样的内容以前失败过一次，不能拿它冒充正在写的这一次 */
  skip: readonly string[];
}

/** 隔几秒去服务端看一眼这次提交的那一轮写出来没有；到点还没有 → null。只看，不提交任何东西。 */
export async function waitForRound<Round extends { run: { id: string }; context: RoundContext }>(
  fingerprint: string,
  until: number,
  search: RoundSearch,
  env: RequestEnvironment = browser,
): Promise<Round | null> {
  const found = await watchForRound<Round>(fingerprint, until, search, null, env);
  return typeof found === "string" ? null : found;
}

/**
 * 刷新之后接着等上次那一次提交：带着它的幂等键去问，服务端就说得出它还在不在写。
 * 没有那一轮、也没在写，连着两次都这样，而且离提交已经过了一会儿 → "not_written"（没写成，不用干等到点）；
 * 商家在别处取消了 → "cancelled"；到点还没有 → null。只看，从不替商家再交一次。
 */
export function waitForSubmittedRound<Round extends { run: { id: string }; context: RoundContext }>(
  attempt: StoredAttempt,
  search: RoundSearch,
  env: RequestEnvironment = browser,
): Promise<Round | "not_written" | "cancelled" | null> {
  return watchForRound<Round>(attempt.fingerprint, attempt.startedAt + SCRIPT_WAIT_MS + SETTLED_AFTER_MS, search, attempt, env);
}

async function watchForRound<Round extends { run: { id: string }; context: RoundContext }>(
  fingerprint: string,
  until: number,
  { signal, skip }: RoundSearch,
  attempt: StoredAttempt | null,
  env: RequestEnvironment,
): Promise<Round | "not_written" | "cancelled" | null> {
  let idle = 0;
  for (;;) {
    await env.online();
    signal.throwIfAborted();
    try {
      const response = await env.fetch(STORYBOARDS_URL, {
        cache: "no-store",
        headers: attempt ? { "Idempotency-Key": attempt.key } : undefined,
        signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      });
      const payload = (await response.json()) as { resume?: Round | null; writing?: boolean; cancelled?: boolean };
      const round = response.ok ? payload.resume : null;
      if (round && !skip.includes(round.run.id) && isSameRound(fingerprint, round.context)) return round;
      if (attempt && response.ok) {
        if (payload.cancelled) return "cancelled";
        idle = payload.writing === false ? idle + 1 : 0;
        if (idle >= 2 && env.now() >= attempt.startedAt + SETTLED_AFTER_MS) return "not_written";
      }
    } catch {
      // 这一次没问到，下一次再问
    }
    if (env.now() >= until) return null;
    await env.sleep(CHECK_EVERY_MS);
  }
}

/**
 * 打开创作页时问一次：有没有还没走完的一轮。`runId` 是指定要哪一轮，不指定就是最近的那一轮。
 * 没有 → null；一直没问到 → undefined。问不到只是少一条提示，不打扰商家，但不能当成「已经不在了」。
 */
export async function findRoundToResume<Round>(
  runId: string | null,
  signal: AbortSignal,
  env: RequestEnvironment = browser,
): Promise<Round | null | undefined> {
  for (const wait of RESUME_BACKOFF_MS) {
    if (wait > 0) await env.sleep(wait);
    signal.throwIfAborted();
    try {
      const response = await env.fetch(runId ? `${STORYBOARDS_URL}?run=${encodeURIComponent(runId)}` : STORYBOARDS_URL, {
        cache: "no-store",
        signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      });
      const payload = (await response.json()) as { ok?: boolean; resume?: Round | null };
      signal.throwIfAborted();
      if (response.ok && payload.ok) return payload.resume ?? null;
    } catch (error) {
      if (signal.aborted) throw error;
      console.debug("[studio-resume] fetch attempt failed", error);
    }
  }
  return undefined;
}

/**
 * 上次点了「生成视频」、没等到答复就离开了：那条片是不是已经提交好了？是就交回那一轮的 id 和当时的描述。
 * 只看，不提交——刷新页面永远不会替商家花钱。问不到就当作还没有：接下来带回那一轮，商家再点一次，
 * 同一把键交上去还是同一条片。
 */
export async function filmAlreadySubmitted(
  fingerprint: string,
  env: RequestEnvironment = browser,
): Promise<{ runId: string; prompt: string } | null> {
  try {
    const { storyboardRunId, request } = JSON.parse(fingerprint) as { storyboardRunId: string; request: { rawPrompt: string } };
    const run = await callForRun<{ status: string; canCancel?: boolean }>(roundUrl(storyboardRunId), { cache: "no-store" }, env.fetch);
    return run.status === "APPROVED" && run.canCancel === false ? { runId: storyboardRunId, prompt: request.rawPrompt } : null;
  } catch {
    return null;
  }
}

/** 上次在创作页上走到了哪里。 */
export type LastTime<Round> =
  /** 那条片已经交出去拍了 */
  | { kind: "filmed"; runId: string; prompt: string }
  /** 脚本可能还在写：接着等 */
  | { kind: "writing"; script: StoredAttempt }
  /** 有一轮没走完 */
  | { kind: "round"; round: Round }
  /** 要接着做的那一轮已经不在了 */
  | { kind: "closed" }
  | { kind: "nothing" };

/**
 * 打开创作页时回头看上次走到了哪里。全程只看，不替商家提交任何东西。
 *
 * 点名要哪一轮，就只管那一轮。没点名，先认表单里这份内容写成的那一轮：同时做两件商品时，
 * 服务端说的「最近的一轮」可能是另一件，照着它接回来，手上这一份就找不到了。
 */
export async function lookBack<Round>(
  last: {
    /** 表单里现在的内容 */
    form: RoundContext;
    /** 这份内容已经写成的那一轮；还没写过 → null */
    roundId: string | null;
    /** 点名要接着做的那一轮 */
    wantedRunId: string | null;
    /** 没等到答复就离开了的那两次提交 */
    script: StoredAttempt | null;
    film: StoredAttempt | null;
  },
  signal: AbortSignal,
  env: RequestEnvironment = browser,
): Promise<LastTime<Round>> {
  const { form, roundId, wantedRunId, script, film } = last;
  const submitted = film && (await filmAlreadySubmitted(film.fingerprint, env));
  signal.throwIfAborted();
  if (submitted && (!wantedRunId || wantedRunId === submitted.runId)) return { kind: "filmed", ...submitted };
  const maybeWriting = script !== null && env.now() - script.startedAt < SCRIPT_MAY_APPEAR_MS && isSameRound(script.fingerprint, form);
  if (maybeWriting && !wantedRunId) return { kind: "writing", script };
  const known = wantedRunId ?? roundId;
  const round = await findRoundToResume<Round>(known, signal, env);
  if (round) return { kind: "round", round };
  return { kind: known && round === null ? "closed" : "nothing" };
}

export interface RoundWatch extends RoundSearch {
  /** 断线时叫一声，界面换一句话 */
  onLost: () => void;
  /** 商家中途取消了：不再提交第二次，只等着看那一轮会不会写出来（写出来了由调用方去服务端取消） */
  cancelled: () => boolean;
}

/** 提交写脚本，一直等到有结果。null = 商家取消了，而且服务端没有写出来。 */
export async function requestRound<Run extends { id: string }>(
  submission: { fingerprint: string; key: string; body: string },
  watch: RoundWatch,
  env: RequestEnvironment = browser,
): Promise<Run | null> {
  const startedAt = env.now();
  for (let post = 1; ; post += 1) {
    const sentAt = env.now();
    try {
      return await callForRun<Run>(
        STORYBOARDS_URL,
        {
          method: "POST",
          headers: { "content-type": "application/json", "Idempotency-Key": submission.key },
          body: submission.body,
          signal: AbortSignal.timeout(SCRIPT_POST_TIMEOUT_MS),
        },
        env.fetch,
      );
    } catch (error) {
      if (!outcomeUnknown(error) || post === MAX_POSTS) throw error;
      if (!(error instanceof RequestRefused && error.payload?.code)) watch.onLost();
    }
    const mayBeWriting = env.now() - sentAt > QUICK_DROP_MS || watch.cancelled();
    await env.sleep(post * 2_000);
    const round = await waitForRound<{ run: Run; context: RoundContext }>(
      submission.fingerprint,
      mayBeWriting ? startedAt + SCRIPT_WAIT_MS : 0,
      watch,
      env,
    );
    if (round) return round.run;
    if (watch.cancelled()) return null;
  }
}

/**
 * 提交出片，一直等到服务端给出明确答复（成了或没成都原样返回）。
 * 「还在处理」不是答复：接着用同一把键问，等来的就是原来那次的结果，带着这条片的地址。除非服务端说那次已经中断了。
 * `onConnection`：没等到答复（多半是网断了）报 true，又通了报 false——页面据此说一声，不让人对着一个转个不停的按钮。
 */
export async function requestFilm<Payload extends { ok: boolean }>(
  submission: { key: string; body: string; onConnection?: (lost: boolean) => void },
  env: RequestEnvironment = browser,
): Promise<Payload> {
  const startedAt = env.now();
  for (let post = 1; ; post += 1) {
    const last = env.now() - startedAt > DISPATCH_WAIT_MS;
    try {
      const response = await env.fetch(DISPATCH_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": submission.key },
        body: submission.body,
        signal: AbortSignal.timeout(DISPATCH_POST_TIMEOUT_MS),
      });
      submission.onConnection?.(false);
      const payload = (await response.json().catch(() => null)) as (Payload & FailurePayload) | null;
      const working = payload?.code === "REQUEST_IN_PROGRESS" && payload.reason !== "DISPATCH_INTERRUPTED";
      if (payload && (last || !working)) return payload;
    } catch {
      // 网断了：同一把键再交一次，服务端收到过就会把原来的结果还回来
      submission.onConnection?.(true);
    }
    if (last) throw new CustomerFacingError("NETWORK_ERROR");
    await env.sleep(Math.min(post * 2_000, 8_000));
    await env.online();
  }
}
