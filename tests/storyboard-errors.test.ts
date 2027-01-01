import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { createFrameRegeneratePostHandler } from "../src/app/api/video-generation/storyboards/[id]/frames/[frameId]/regenerate/route";
import { createStoryboardPostHandler } from "../src/app/api/video-generation/storyboards/route";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { customerErrorText } from "../src/lib/api/customer-error-text";
import { storyboardErrorResponse } from "../src/lib/api/storyboard-error-response";
import { StoryboardRequestError } from "../src/lib/video-generation/storyboard-request-error";

/**
 * 故事板接口的失败（2026-12-31）：每一种都带错误码，说得更细时再带 reason，界面按自己的语言说话；
 * `error` 仍是中文原话，旧页面照样能显示。以前有三个接口直接往外抛，页面只拿到一张 500 错误页。
 */

const session = (role: string) =>
  (async () => ({ ok: true, session: { user: { id: "user-1", role, userType: role } } })) as never;

const VALID = {
  prompt: "Reusable beeswax food wraps, set of three.",
  durationSec: 15,
  aspectRatio: "9:16",
  sourceAssetIds: ["asset-1"],
};

const post = (body: unknown, key: string | null = "key-1") =>
  new NextRequest("http://localhost/api/video-generation/storyboards", {
    method: "POST",
    headers: key ? { "idempotency-key": key } : {},
    body: JSON.stringify(body),
  });

function creating(role = "CUSTOMER", outcome: () => unknown = () => ({ id: "run-1" })) {
  const received: Array<Record<string, unknown>> = [];
  const handler = createStoryboardPostHandler({
    requireAuth: session(role),
    createStoryboardRun: (async (input: Record<string, unknown>) => {
      received.push(input);
      return outcome();
    }) as never,
  });
  return { handler, received };
}

test("说得清楚的失败：code、更细的 reason 和中文原话一起回去；没料到的错也是同一种 JSON，不漏内部信息", async (t) => {
  const refused = storyboardErrorResponse(
    new StoryboardRequestError("试用账号今天合用的出图名额用完了。", "STORYBOARD_LIMIT_REACHED", 429, { reason: "TRIAL_DAILY_LIMIT" }),
    "POST",
  );
  assert.equal(refused.status, 429);
  const payload = await refused.json();
  assert.deepEqual(payload, { ok: false, code: "STORYBOARD_LIMIT_REACHED", reason: "TRIAL_DAILY_LIMIT", error: "试用账号今天合用的出图名额用完了。" });
  assert.equal(customerErrorText(payload, "en-US", "fallback"), CUSTOMER_ERROR_COPY["en-US"].TRIAL_DAILY_LIMIT, "界面先认更细的那一个");

  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  t.after(() => { console.error = original; });
  const unexpected = storyboardErrorResponse(new Error("connect ECONNREFUSED 10.0.0.3:5432"), "approve");
  assert.equal(unexpected.status, 500);
  const body = await unexpected.json();
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED|10\.0\.0\.3/u);
  assert.match(String(logged[0]?.[0]), /storyboards:approve/u);
});

test("五个接口的失败都从同一个出口走；路由自己写的错误码，每种界面语言都有话说", () => {
  for (const file of ["route.ts", "[id]/route.ts", "[id]/approve/route.ts", "[id]/cancel/route.ts", "[id]/frames/[frameId]/regenerate/route.ts"]) {
    const source = readFileSync(new URL(`../src/app/api/video-generation/storyboards/${file}`, import.meta.url), "utf8");
    assert.match(source, /storyboardErrorResponse\(error, /u, file);
    for (const [, code] of source.matchAll(/code: "([A-Z_]+)"/gu)) {
      for (const copy of Object.values(CUSTOMER_ERROR_COPY)) assert.ok(code! in copy, `${file}: ${code}`);
    }
  }
});

test("建故事板：没填对的说得出是哪一项；没带提交标识、服务层的拒绝原样带出去", async () => {
  const { handler, received } = creating();
  const answer = async (body: unknown, key?: string | null) => {
    const response = await handler(post(body, key));
    const { code, reason } = await response.json();
    return [response.status, code, reason];
  };
  assert.deepEqual(await answer({ ...VALID, prompt: "杯" }), [400, "VALIDATION_FAILED", "DESCRIPTION_TOO_SHORT"]);
  assert.deepEqual(await answer({ ...VALID, prompt: undefined }), [400, "VALIDATION_FAILED", "DESCRIPTION_TOO_SHORT"]);
  assert.deepEqual(await answer({ ...VALID, prompt: "字".repeat(4_001) }), [400, "VALIDATION_FAILED", undefined], "太长不能说成太短");
  assert.deepEqual(await answer({ ...VALID, durationSec: 60 }), [400, "VALIDATION_FAILED", "DURATION_NOT_SUPPORTED"]);
  assert.deepEqual(await answer({ ...VALID, spokenLanguage: "de-DE" }), [400, "VALIDATION_FAILED", undefined]);
  assert.deepEqual(await answer(VALID, null), [400, "IDEMPOTENCY_KEY_REQUIRED", undefined]);
  assert.equal(received.length, 0);

  const refusing = creating("CUSTOMER", () => {
    throw new StoryboardRequestError("请先放一张商品图。", "VALIDATION_FAILED", 400, { reason: "NO_PRODUCT_PHOTO" });
  });
  const response = await refusing.handler(post(VALID));
  assert.deepEqual([response.status, (await response.json()).reason], [400, "NO_PRODUCT_PHOTO"]);
});

test("建故事板：台词语言、开场、品牌名、行动指引交给服务层；没带这几项的旧页面照常；只有内部账号不计上限", async () => {
  const merchant = creating();
  const choices = { spokenLanguage: "fr-CA", openingAngle: "detail", brandName: "Ruche & Cie", callToAction: "Commandez aujourd'hui" };
  assert.equal((await merchant.handler(post({ ...VALID, ...choices }))).status, 201);
  assert.equal((await merchant.handler(post(VALID))).status, 201);
  const [chosen, plain] = merchant.received;
  for (const [key, value] of Object.entries(choices)) {
    assert.equal(chosen![key], value);
    assert.equal(plain![key], undefined);
  }
  assert.equal(chosen!.quotaExempt, false);
  assert.ok(typeof chosen!.interfaceLocale === "string", "场景卡用商家界面的语言写");

  const staff = creating("SUPER_ADMIN");
  await staff.handler(post(VALID));
  assert.equal(staff.received[0]!.quotaExempt, true);
});

test("机器任务的故事板：写好的挂到任务上；脚本写到一半取消的不挂，任务还等着确认，商家可以再写一份", async () => {
  const attached: unknown[] = [];
  for (const status of ["GENERATING", "CANCELLED"]) {
    const handler = createStoryboardPostHandler({
      requireAuth: session("CUSTOMER"),
      findLinkedMachineVideoStoryboard: async () => null,
      createStoryboardRun: (async () => ({ id: `run-${status}`, status })) as never,
      attachMachineVideoTaskStoryboard: async ({ storyboardRunId }) => void attached.push(storyboardRunId),
    });
    const response = await handler(post({ ...VALID, machineTaskId: "ctask000000000000000001" }));
    assert.deepEqual([response.status, (await response.json()).run.status], [201, status]);
  }
  assert.deepEqual(attached, ["run-GENERATING"]);
});

test("重画：只有内部账号不计上限", async () => {
  for (const [role, exempt] of [["CUSTOMER", false], ["OPERATOR", true]] as const) {
    const received: Array<Record<string, unknown>> = [];
    const handler = createFrameRegeneratePostHandler({
      requireAuth: session(role),
      regenerateStoryboardFrame: (async (input: Record<string, unknown>) => {
        received.push(input);
        return { id: "run-1" };
      }) as never,
    });
    await handler(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "run-1", frameId: "f0" }) });
    assert.equal(received[0]!.quotaExempt, exempt, role);
  }
});
