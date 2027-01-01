import assert from "node:assert/strict";
import test from "node:test";
import {
  createShuyuVideoTask,
  getShuyuBalance,
  SHUYU_API_BASE_URL,
  ShuyuApiError,
  __testVideoPlans__,
} from "../src/lib/providers/shuyu";
import { ShuyuVideoProvider } from "../src/lib/video-generation/providers/shuyu-video-provider";
import {
  ProviderSubmissionError,
  shouldAutomaticallyRetrySubmission,
} from "../src/lib/video-generation/providers/submission-error";
import { looksLikeContentRefusal } from "../src/lib/video-generation/refund-auto-retry-policy";

const pricePayload = {
  object: "list",
  data: [
    {
      plan_id: "video-plan-02",
      kind: "video",
      model: "studio-video",
      unit: "generation",
      resolution: "720P",
      sale_points: 900,
      display_name: "Seedance 2.0 · 720P",
      capabilities: {
        aspect_ratios: ["9:16", "16:9", "1:1"],
        input_images_max: 9,
        modes: ["frames2video", "image2video", "text2video"],
        durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        quality: "720P",
      },
      status: "available",
    },
  ],
};

const fundedPayload = {
  object: "balance",
  available_points: 10_000,
  unit: "points",
};

const healthPayload = {
  object: "service_health",
  status: "operational",
  capabilities: { image: "available", video: "available" },
  checked_at: "2026-07-19T02:00:00.000Z",
};

test("Shuyu provider sends the exact documented body and persisted Idempotency-Key", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchStub: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/health")) {
      return new Response(JSON.stringify(healthPayload), { status: 200 });
    }
    if (url.endsWith("/prices")) {
      return new Response(JSON.stringify(pricePayload), { status: 200 });
    }
    if (url.endsWith("/account/balance")) {
      return new Response(JSON.stringify(fundedPayload), { status: 200 });
    }
    return new Response(JSON.stringify({ task_id: "task_opaque-123" }), {
      status: 201,
    });
  };
  const provider = new ShuyuVideoProvider("studio-video", {
    fetchImpl: fetchStub,
    env: { shuyu_api_key: "secret-lowercase-alias" },
  });

  const result = await provider.createVideoJob({
    providerRequestKey: "job-12345678-attempt-1",
    prompt: "Show the product clearly",
    negativePrompt: "watermark, morphing",
    durationSec: 10,
    aspectRatio: "9:16",
    resolution: "1080p",
    model: "studio-video",
    referenceImages: [
      { url: "https://example.com/product.jpg", role: "content" },
    ],
  });

  /// 0804 起返回实际提交所用套餐与单支积分(提交级降级后回写计价快照用)。
  /// 夹具价目里唯一审计套餐是 video-plan-02(900 分/条,按条计费)。
  assert.deepEqual(result, {
    providerJobId: "task_opaque-123",
    providerId: "shuyu",
    providerPlanId: "video-plan-02",
    providerUnitPoints: 900,
  });
  const submission = calls.find((call) =>
    call.url.endsWith("/videos/generations"),
  );
  assert.ok(submission);
  assert.equal(submission.init?.method, "POST");
  const headers = new Headers(submission.init?.headers);
  assert.equal(headers.get("authorization"), "Bearer secret-lowercase-alias");
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(headers.get("idempotency-key"), "job-12345678-attempt-1");
  assert.deepEqual(JSON.parse(String(submission.init?.body)), {
    plan_id: "video-plan-02",
    model: "studio-video",
    mode: "image2video",
    prompt:
      "Show the product clearly\nNegative constraints: watermark, morphing",
    duration: 10,
    aspect_ratio: "9:16",
    input_images: ["https://example.com/product.jpg"],
  });
  assert.doesNotMatch(String(submission.init?.body), /resolution/);
});

test("Shuyu omits unsupported generate_audio while preserving the audio prompt", async () => {
  /// 0728 真机实测：带上 generate_audio 会整条被拒
  ///   `提交被拒绝: Unknown request field: generate_audio.`
  /// 历史 Shuyu 原片同时证明：省略该字段时，上游会按 prompt 生成原生口播。
  const submissions: Array<Record<string, unknown>> = [];
  const fetchStub: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/health")) {
      return new Response(JSON.stringify(healthPayload), { status: 200 });
    }
    if (url.endsWith("/prices")) {
      return new Response(JSON.stringify(pricePayload), { status: 200 });
    }
    if (url.endsWith("/account/balance")) {
      return new Response(JSON.stringify(fundedPayload), { status: 200 });
    }
    submissions.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ task_id: "task_opaque-1" }), { status: 201 });
  };
  const provider = new ShuyuVideoProvider("studio-video", {
    fetchImpl: fetchStub,
    env: { SHUYU_API_KEY: "configured" },
  });

  await provider.createVideoJob({
    providerRequestKey: "native-audio-attempt-1",
    prompt: "Spoken dialogue requested by the caller.",
    durationSec: 5,
    model: "studio-video",
    generateAudio: true,
  });
  await provider.createVideoJob({
    providerRequestKey: "silent-video-attempt-1",
    prompt: "Product beauty shot with room ambience.",
    durationSec: 5,
    model: "studio-video",
    generateAudio: false,
  });

  for (const body of submissions) {
    assert.ok(
      !("generate_audio" in body),
      "generate_audio 不得出现在 Shuyu 请求体中，无论调用方是否请求",
    );
  }
  assert.equal(
    submissions[0]?.prompt,
    "Spoken dialogue requested by the caller.",
    "原生口播指令必须原样保留在 prompt 中",
  );
});

test("a failed task keeps the supplier's own reason, scrubbed; a running one and the merchant's words stay out", async () => {
  const lookup = (payload: Record<string, unknown>) =>
    new ShuyuVideoProvider("studio-video", {
      env: { SHUYU_API_KEY: "canonical-key" },
      fetchImpl: async () => new Response(JSON.stringify({ task_id: "task-1", ...payload }), { status: 200 }),
    }).getVideoJobStatus("task-1");

  const refused = await lookup({
    status: "refunded",
    prompt: "A cream for sensitive skin",
    error: { code: "OutputVideoSensitiveContentDetected", message: "see https://cdn.example.com/a.mp4?sig=1 with Bearer abc123" },
    fail_reason: "x".repeat(900),
  });
  assert.match(refused.errorMessage!, /^Shuyu generation failed and provider points were refunded \| error: /);
  assert.match(refused.errorMessage!, /OutputVideoSensitiveContentDetected/);
  assert.match(refused.errorMessage!, /fail_reason: x+/);
  assert.doesNotMatch(refused.errorMessage!, /cdn\.example|abc123|sensitive skin/);
  assert.ok(refused.errorMessage!.length < 400);
  assert.ok(looksLikeContentRefusal(refused.errorMessage), "说得清是内容没过审，就不原样再交一次");

  const random = await lookup({ status: "refunded", prompt: "A cream for sensitive skin", error_code: 0 });
  assert.equal(random.errorMessage, "Shuyu generation failed and provider points were refunded | error_code: 0");
  assert.equal(looksLikeContentRefusal(random.errorMessage), false, "商家写的字不算供应商的理由");
  assert.equal((await lookup({ status: "failed", message: "upstream crashed" })).errorMessage, "message: upstream crashed");
  assert.equal((await lookup({ status: "refunded" })).errorMessage, "Shuyu generation failed and provider points were refunded");
  assert.equal((await lookup({ status: "processing", message: "rendering" })).errorMessage, undefined);
});

test("Shuyu status mapping waits through refund states and only fails after refunded", async () => {
  const statuses = [
    ["queued", "queued"],
    ["processing", "processing"],
    ["refund_pending", "processing"],
    ["refund_error", "processing"],
    ["refunded", "failed"],
  ] as const;
  for (const [raw, normalized] of statuses) {
    const provider = new ShuyuVideoProvider("studio-video", {
      env: { SHUYU_API_KEY: "canonical-key" },
      fetchImpl: async (input) => {
        assert.equal(
          String(input),
          `${SHUYU_API_BASE_URL}/tasks/task_opaque-123`,
        );
        return new Response(
          JSON.stringify({ task_id: "task_opaque-123", status: raw }),
          { status: 200 },
        );
      },
    });
    const result = await provider.getVideoJobStatus("task_opaque-123");
    assert.equal(result.rawProviderStatus, raw);
    assert.equal(result.normalizedStatus, normalized);
  }

  const completed = new ShuyuVideoProvider("studio-video", {
    env: { SHUYU_API_KEY: "canonical-key" },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          status: "completed",
          outputs: [{ url: "https://cdn.example.com/video.mp4" }],
          secret: "discarded",
        }),
        { status: 200 },
      ),
  });
  const completeResult = await completed.getVideoJobStatus("compat-id-456");
  assert.equal(completeResult.normalizedStatus, "succeeded");
  assert.equal(completeResult.providerJobId, "compat-id-456");
  assert.equal(completeResult.videoUrl, "https://cdn.example.com/video.mp4");
  assert.doesNotMatch(JSON.stringify(completeResult.rawProviderResponse), /secret/);

  const mismatched = new ShuyuVideoProvider("studio-video", {
    env: { SHUYU_API_KEY: "canonical-key" },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ task_id: "another-task", status: "processing" }),
        { status: 200 },
      ),
  });
  await assert.rejects(
    () => mismatched.getVideoJobStatus("expected-task"),
    /different identifier/,
  );

  const conflictingCompatibilityId = new ShuyuVideoProvider("studio-video", {
    env: { SHUYU_API_KEY: "canonical-key" },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          task_id: "expected-task",
          id: "another-task",
          status: "processing",
        }),
        { status: 200 },
      ),
  });
  await assert.rejects(
    () => conflictingCompatibilityId.getVideoJobStatus("expected-task"),
    /different identifier/,
  );
});

test("Shuyu submit timeout, 5xx, 409, and malformed success fail closed", async () => {
  const cases: Array<{
    name: string;
    response?: Response;
    reject?: Error;
    disposition: "definitely_not_created" | "acknowledgement_unknown";
  }> = [
    {
      name: "transport failure",
      reject: new Error("socket closed"),
      disposition: "acknowledgement_unknown",
    },
    {
      name: "upstream 503",
      response: new Response(
        JSON.stringify({
          error: { type: "temporarily_unavailable", message: "Try later" },
        }),
        { status: 503 },
      ),
      disposition: "acknowledgement_unknown",
    },
    {
      name: "idempotency conflict",
      response: new Response(
        JSON.stringify({
          error: { type: "idempotency_conflict", message: "Conflict" },
        }),
        { status: 409 },
      ),
      disposition: "acknowledgement_unknown",
    },
    {
      name: "malformed accepted response",
      response: new Response(JSON.stringify({ status: "queued" }), {
        status: 201,
      }),
      disposition: "acknowledgement_unknown",
    },
    {
      name: "conflicting accepted identifiers",
      response: new Response(
        JSON.stringify({ task_id: "task-one", id: "task-two" }),
        { status: 201 },
      ),
      disposition: "acknowledgement_unknown",
    },
    {
      name: "documented insufficient balance rejection",
      response: new Response(
        JSON.stringify({
          error: {
            type: "insufficient_balance",
            message: "Not enough points.",
            available_points: 0,
            required_points: 900,
          },
        }),
        { status: 402 },
      ),
      disposition: "definitely_not_created",
    },
  ];

  for (const item of cases) {
    let thrown: unknown;
    try {
      await createShuyuVideoTask({
        env: { SHUYU_API_KEY: "secret" },
        fetchImpl: async () => {
          if (item.reject) throw item.reject;
          return item.response as Response;
        },
        providerRequestKey: "request-key-123",
        prompt: "Test",
        duration: 5,
        aspectRatio: "9:16",
        inputImages: [],
      });
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof ProviderSubmissionError, item.name);
    assert.equal(thrown.disposition, item.disposition, item.name);
    assert.equal(shouldAutomaticallyRetrySubmission(thrown), false, item.name);
  }
});

test("Shuyu preflight rejects bad request keys and overlong merged prompts before fetch", async () => {
  let calls = 0;
  const provider = new ShuyuVideoProvider("studio-video", {
    env: { SHUYU_API_KEY: "configured" },
    fetchImpl: async () => {
      calls += 1;
      throw new Error("must not fetch");
    },
  });
  await assert.rejects(
    () =>
      provider.createVideoJob({
        providerRequestKey: "short",
        prompt: "valid",
        durationSec: 5,
      }),
    (error) =>
      error instanceof ProviderSubmissionError &&
      error.disposition === "definitely_not_created",
  );
  await assert.rejects(
    () =>
      provider.createVideoJob({
        providerRequestKey: "request-key-123",
        prompt: "x".repeat(4_990),
        negativePrompt: "y".repeat(50),
        durationSec: 5,
      }),
    /5000 characters/,
  );
  assert.equal(calls, 0);
});

test("Shuyu response bodies remain inside the timeout and 512KB stream cap", async () => {
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  let slowBodyCancelled = false;
  const slowBody = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"object":"balance",'));
      slowTimer = setTimeout(() => {
        controller.enqueue(
          new TextEncoder().encode('"available_points":1,"unit":"points"}'),
        );
        controller.close();
      }, 1_000);
    },
    cancel() {
      slowBodyCancelled = true;
      if (slowTimer) clearTimeout(slowTimer);
    },
  });
  await assert.rejects(
    () =>
      getShuyuBalance({
        env: { SHUYU_API_KEY: "configured" },
        timeoutMs: 250,
        fetchImpl: async () => new Response(slowBody, { status: 200 }),
      }),
    (error) => error instanceof ShuyuApiError && error.code === "timeout",
  );
  assert.equal(slowBodyCancelled, true);

  await assert.rejects(
    () =>
      getShuyuBalance({
        env: { SHUYU_API_KEY: "configured" },
        fetchImpl: async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array(512_001));
                controller.close();
              },
            }),
            { status: 200 },
          ),
      }),
    (error) =>
      error instanceof ShuyuApiError && error.code === "invalid_response",
  );
});

/* ── P03-A1 · 套餐分档(draft/final)在适配器层的边界 ─────────────────────── */

function tieredPlan(overrides: Record<string, unknown>) {
  return {
    ...pricePayload.data[0],
    unit: "second",
    capabilities: { ...pricePayload.data[0].capabilities, quality: undefined },
    ...overrides,
  };
}
/// 1026 实价形态:720P 700 分/条(默认)、720P 88 分/秒、1080P 240 分/秒(final)。
const DRAFT_FLAT = tieredPlan({ plan_id: "video-plan-01", unit: "generation", sale_points: 700 });
const DRAFT_PER_SECOND = tieredPlan({ plan_id: "video-plan-03", sale_points: 88 });
const FINAL_1080 = tieredPlan({ plan_id: "video-plan-13", resolution: "1080P", sale_points: 240 });

function tieredFetch(
  plans: Array<Record<string, unknown>>,
  rejectPlanIds: string[],
  submissions: Array<Record<string, unknown>>,
): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url.endsWith("/health")) return new Response(JSON.stringify(healthPayload), { status: 200 });
    if (url.endsWith("/prices")) {
      return new Response(JSON.stringify({ object: "list", data: plans }), { status: 200 });
    }
    if (url.endsWith("/account/balance")) {
      return new Response(JSON.stringify(fundedPayload), { status: 200 });
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    submissions.push(body);
    if (rejectPlanIds.includes(String(body.plan_id))) {
      /// 0804 真机形态:/prices 说 available,提交时却被 400 拒单。
      return new Response(
        JSON.stringify({
          error: { type: "invalid_request", message: "The requested video option is unavailable" },
        }),
        { status: 400 },
      );
    }
    return new Response(JSON.stringify({ task_id: `task_${String(body.plan_id)}` }), { status: 201 });
  };
}

async function withQuietWarn<T>(run: () => Promise<T>): Promise<T> {
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    return await run();
  } finally {
    console.warn = warn;
  }
}

test("提交级降级不跨 tier:draft 档全被拒也不会换到 1080P 去扣费", async () => {
  __testVideoPlans__.resetVideoPlanCache();
  try {
    /// 场景 1:只有一个 draft 档 + 一个 final 档。默认档被拒 → 没有同档候选 → 如实失败,
    /// 绝不拿 1080P 顶上。
    const lonely: Array<Record<string, unknown>> = [];
    const lonelyProvider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, FINAL_1080], ["video-plan-01"], lonely),
      env: { SHUYU_API_KEY: "configured" },
    });
    await withQuietWarn(() =>
      assert.rejects(
        () =>
          lonelyProvider.createVideoJob({
            providerRequestKey: "tier-lonely-attempt-1",
            prompt: "Show the product.",
            durationSec: 5,
            resolution: "1080p",
          }),
        (error: unknown) =>
          error instanceof ProviderSubmissionError &&
          /video option is unavailable/i.test(error.message),
      ),
    );
    assert.deepEqual(lonely.map((body) => body.plan_id), ["video-plan-01"]);

    /// 场景 2:draft 两档 + final 一档。默认档被拒 → 换到同档的 88 分/秒,跳过 1080P。
    __testVideoPlans__.resetVideoPlanCache();
    const paired: Array<Record<string, unknown>> = [];
    const pairedProvider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, DRAFT_PER_SECOND, FINAL_1080], ["video-plan-01"], paired),
      env: { SHUYU_API_KEY: "configured" },
    });
    const result = await withQuietWarn(() =>
      pairedProvider.createVideoJob({
        providerRequestKey: "tier-paired-attempt-1",
        prompt: "Show the product.",
        durationSec: 5,
        resolution: "1080p",
      }),
    );
    assert.deepEqual(paired.map((body) => body.plan_id), ["video-plan-01", "video-plan-03"]);
    assert.equal(result.providerPlanId, "video-plan-03");
    assert.equal(result.providerUnitPoints, 88 * 5);
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});

test("options.resolution=\"1080p\" 不等于要 final 档:默认仍是最便宜的 720P", async () => {
  /// 模板锁参与 video-service 今天一律传 resolution:\"1080p\"(成片拉伸口径);
  /// 如果适配器据此推断 final,全部客户任务会被静默切到 240 分/秒的 1080P 档。
  __testVideoPlans__.resetVideoPlanCache();
  try {
    const submissions: Array<Record<string, unknown>> = [];
    const provider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([FINAL_1080, DRAFT_FLAT, DRAFT_PER_SECOND], [], submissions),
      env: { SHUYU_API_KEY: "configured" },
    });
    const result = await provider.createVideoJob({
      providerRequestKey: "tier-default-attempt-1",
      prompt: "Show the product.",
      durationSec: 15,
      resolution: "1080p",
    });
    assert.equal(result.providerPlanId, "video-plan-01");
    assert.equal(result.providerUnitPoints, 700);
    assert.deepEqual(submissions.map((body) => body.plan_id), ["video-plan-01"]);
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});

test("客户显式选 1080P planId 在适配器层被拒(预检、不可重试、零提交);qualityTier 只是诉求,不是授权", async () => {
  __testVideoPlans__.resetVideoPlanCache();
  try {
    const submissions: Array<Record<string, unknown>> = [];
    const provider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, FINAL_1080], [], submissions),
      env: { SHUYU_API_KEY: "configured" },
    });
    const rejectedAsFinal = (error: unknown) =>
      error instanceof ProviderSubmissionError &&
      error.stage === "preflight" &&
      error.retryable === false &&
      /final-tier/.test(error.message);
    await assert.rejects(
      () =>
        provider.createVideoJob({
          providerRequestKey: "tier-customer-final-attempt-1",
          prompt: "Show the product.",
          durationSec: 5,
          providerPlanId: "video-plan-13",
        }),
      rejectedAsFinal,
    );
    /// 「请求 final」不推出「准许 final」:qualityTier=final 没有授权(env / 显式)同样被拒。
    await assert.rejects(
      () =>
        provider.createVideoJob({
          providerRequestKey: "tier-request-final-no-auth-1",
          prompt: "Show the product.",
          durationSec: 5,
          qualityTier: "final",
        }),
      rejectedAsFinal,
    );
    assert.equal(submissions.length, 0, "被拒的 final 选择不得产生任何提交");
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});

test("诉求 final + 授权(env):默认取 1080P 档首位;显式 planId 指向 draft 时如实拒绝,不静默降档", async () => {
  __testVideoPlans__.resetVideoPlanCache();
  try {
    const submissions: Array<Record<string, unknown>> = [];
    const provider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, DRAFT_PER_SECOND, FINAL_1080], [], submissions),
      env: { SHUYU_API_KEY: "configured", SHUYU_ALLOW_FINAL_TIER: "1" },
    });
    const finalDefault = await provider.createVideoJob({
      providerRequestKey: "tier-final-default-1",
      prompt: "Show the product.",
      durationSec: 5,
      qualityTier: "final",
    });
    assert.equal(finalDefault.providerPlanId, "video-plan-13");
    assert.equal(finalDefault.providerUnitPoints, 240 * 5);

    const explicitFinal = await provider.createVideoJob({
      providerRequestKey: "tier-final-explicit-1",
      prompt: "Show the product.",
      durationSec: 5,
      providerPlanId: "video-plan-13",
      qualityTier: "final",
    });
    assert.equal(explicitFinal.providerPlanId, "video-plan-13");

    await assert.rejects(
      () =>
        provider.createVideoJob({
          providerRequestKey: "tier-final-but-draft-plan-1",
          prompt: "Show the product.",
          durationSec: 5,
          providerPlanId: "video-plan-01",
          qualityTier: "final",
        }),
      (error: unknown) =>
        error instanceof ProviderSubmissionError &&
        error.stage === "preflight" &&
        error.retryable === false &&
        /draft tier but a final-tier/.test(error.message),
    );
    assert.deepEqual(submissions.map((body) => body.plan_id), ["video-plan-13", "video-plan-13"]);

    /// 生产(VERCEL_ENV=production)忽略 env:同样的显式 1080P 请求被拒、零提交。
    __testVideoPlans__.resetVideoPlanCache();
    const productionSubmissions: Array<Record<string, unknown>> = [];
    const production = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, FINAL_1080], [], productionSubmissions),
      env: { SHUYU_API_KEY: "configured", SHUYU_ALLOW_FINAL_TIER: "1", VERCEL_ENV: "production" },
    });
    await assert.rejects(
      () =>
        production.createVideoJob({
          providerRequestKey: "tier-final-production-1",
          prompt: "Show the product.",
          durationSec: 5,
          providerPlanId: "video-plan-13",
        }),
      (error: unknown) =>
        error instanceof ProviderSubmissionError && /final-tier/.test(error.message),
    );
    assert.equal(productionSubmissions.length, 0);
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});

test("脚本路径:SHUYU_ALLOW_FINAL_TIER=1 + 显式 1080P planId → 放行;不传 planId 默认仍是 720P", async () => {
  /// 真机验收脚本用 ShuyuVideoProvider 出 1080P:shell 里设 env,再显式传 providerPlanId。
  /// env 只开「显式选 final」,默认解析照旧走 draft 档首位。
  __testVideoPlans__.resetVideoPlanCache();
  try {
    const submissions: Array<Record<string, unknown>> = [];
    const provider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT, DRAFT_PER_SECOND, FINAL_1080], [], submissions),
      env: { SHUYU_API_KEY: "configured", SHUYU_ALLOW_FINAL_TIER: "1" },
    });
    const byDefault = await provider.createVideoJob({
      providerRequestKey: "env-final-default-1",
      prompt: "Show the product.",
      durationSec: 15,
      resolution: "1080p",
    });
    assert.equal(byDefault.providerPlanId, "video-plan-01");
    assert.equal(byDefault.providerUnitPoints, 700);

    const explicit = await provider.createVideoJob({
      providerRequestKey: "env-final-explicit-1",
      prompt: "Show the product.",
      durationSec: 5,
      providerPlanId: "video-plan-13",
    });
    assert.equal(explicit.providerPlanId, "video-plan-13");
    assert.equal(explicit.providerUnitPoints, 240 * 5);
    assert.deepEqual(submissions.map((body) => body.plan_id), ["video-plan-01", "video-plan-13"]);
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});

test("P03-D0:非空参考音频/视频在预检拒绝(不可重试),内容审核与 Shuyu 均零网络请求", async (t) => {
  let shuyuCalls = 0;
  let globalCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    globalCalls += 1;
    throw new Error("must not fetch");
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const provider = new ShuyuVideoProvider("studio-video", {
    env: { SHUYU_API_KEY: "configured" },
    fetchImpl: async () => {
      shuyuCalls += 1;
      throw new Error("must not fetch");
    },
  });
  const base = {
    providerRequestKey: "reference-media-key-1",
    prompt: "Show the product.",
    durationSec: 5,
  };
  const rejectedPreflight = (pattern: RegExp) => (error: unknown) =>
    error instanceof ProviderSubmissionError &&
    error.stage === "preflight" &&
    error.retryable === false &&
    error.disposition === "definitely_not_created" &&
    pattern.test(error.message);

  await assert.rejects(
    () =>
      provider.createVideoJob({
        ...base,
        referenceAudios: [{ url: "https://cdn.example.test/voice.mp3", durationSec: 8 }],
      }),
    rejectedPreflight(/reference audio/),
  );
  await assert.rejects(
    () =>
      provider.createVideoJob({
        ...base,
        referenceVideos: [{ url: "https://cdn.example.test/motion.mp4" }],
      }),
    rejectedPreflight(/reference videos/),
  );
  assert.equal(shuyuCalls, 0);
  assert.equal(globalCalls, 0);
});

test("P03-D0:空数组的参考音频/视频等同未传,照常走到提交", async () => {
  __testVideoPlans__.resetVideoPlanCache();
  try {
    const submissions: Array<Record<string, unknown>> = [];
    const provider = new ShuyuVideoProvider("studio-video", {
      fetchImpl: tieredFetch([DRAFT_FLAT], [], submissions),
      env: { SHUYU_API_KEY: "configured" },
    });
    await provider.createVideoJob({
      providerRequestKey: "reference-media-empty-1",
      prompt: "Show the product.",
      durationSec: 5,
      referenceAudios: [],
      referenceVideos: [],
    });
    assert.equal(submissions.length, 1);
    assert.equal("reference_audios" in submissions[0]!, false);
    assert.equal("reference_videos" in submissions[0]!, false);
  } finally {
    __testVideoPlans__.resetVideoPlanCache();
  }
});
