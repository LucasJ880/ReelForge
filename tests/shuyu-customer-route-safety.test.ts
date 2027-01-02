import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createVideoRouteSnapshot } from "../src/lib/video-generation/video-route-registry";
import {
  getVideoRouteSnapshotRuntimeAvailability,
  selectVideoRouteSnapshot,
} from "../src/lib/video-generation/video-route-selection";

test("ordinary authenticated customer can persist the audited Shuyu snapshot", () => {
  const snapshot = selectVideoRouteSnapshot({
    requestedRouteId: "buddy",
    isInternalStaff: false,
    env: {
      VIDEO_PROVIDER: "byteplus",
      VIDEO_ENGINE_MOCK: "false",
      SEEDANCE_RUNTIME_PROFILE: "volcengine_cn_legacy",
    },
  });
  assert.deepEqual(snapshot, {
    videoRouteSnapshot: "buddy",
    videoModelSnapshot: "studio-video",
    videoProviderAdapterSnapshot: "shuyu",
  });
});

test("customer-facing dispatch routes never grant staff a legacy provider override", async () => {
  const [singleRoute] = await Promise.all([
    readFile("src/lib/services/video-dispatch-runner.ts", "utf8"),
  ]);
  assert.match(singleRoute, /selectVideoRouteSnapshot\(\{[\s\S]{0,320}isInternalStaff:\s*false/);
  assert.doesNotMatch(singleRoute, /mayOverrideVideoRoute/);
});

test("zero Shuyu balance is unavailable before submission and exposes no raw balance", async () => {
  const availability = await getVideoRouteSnapshotRuntimeAvailability({
    snapshot: createVideoRouteSnapshot("buddy"),
    env: { SHUYU_API_KEY: "configured" },
    shuyuRequiredPoints: 1_560,
    fetchImpl: async (input) =>
      String(input).endsWith("/health")
        ? new Response(
            JSON.stringify({
              object: "service_health",
              status: "operational",
              capabilities: { image: "available", video: "available" },
              checked_at: "2026-07-19T02:00:00.000Z",
            }),
            { status: 200 },
          )
        : String(input).endsWith("/prices")
        ? new Response(
            JSON.stringify({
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
            }),
            { status: 200 },
          )
        : new Response(
            JSON.stringify({
              object: "balance",
              available_points: 0,
              unit: "points",
            }),
            { status: 200 },
          ),
  });
  assert.deepEqual(availability, {
    available: false,
    funded: false,
    reason: "insufficient_balance",
  });
});

test("direct dispatch replays before provider checks and checks the needed points before quota", async () => {
  const source = await readFile(
    "src/lib/services/video-dispatch-runner.ts",
    "utf8",
  );
  const availabilityIndex = source.indexOf("await getVideoRouteSnapshotRuntimeAvailability");
  assert.equal(source.match(/await getVideoRouteSnapshotRuntimeAvailability/g)?.length, 1, "只查一次、只查选定的这条线路");
  assert.doesNotMatch(source, /resolveRouteWithFailover|failedOver|allowFailover/, "没有换线路这一层");
  const claimIndex = source.indexOf("await claimVideoDispatchRequest");
  const quotaIndex = source.indexOf("await assertQuotaBatchForSession");
  assert.ok(availabilityIndex > 0);
  assert.ok(claimIndex < availabilityIndex);
  assert.ok(quotaIndex > availabilityIndex);
  const availabilityBlock = source.slice(availabilityIndex, quotaIndex);
  assert.match(
    availabilityBlock,
    /code:\s*"SERVICE_UNAVAILABLE"[\s\S]*?action:\s*"retry"/,
  );
  /// 0803 起单支计价由 /prices 实时解析:预检要的点数必须来自审计套餐解析,不允许退回固定常量。
  assert.match(source, /shuyuRequiredPoints: buddyPerVideoPoints,/);
  assert.match(source, /resolveShuyuVideoPlan\(/);
  assert.doesNotMatch(source, /SHUYU_VIDEO_POINTS_PER_GENERATION/);
  assert.doesNotMatch(source, /切换火山线路|切换线路/);
  assert.match(availabilityBlock, /稍后重试；若持续发生，请联系支持/);
});

test("Shuyu adapter validates the request locally before submitting; batch keeps its provider preflight boundaries", async () => {
  const [providerSource] = await Promise.all([
    readFile(
      "src/lib/video-generation/providers/shuyu-video-provider.ts",
      "utf8",
    ),
  ]);
  /// 内容审核 2026-11-17 整套删除（生产一直关着，是空操作）：适配器里不再有审核钩子。
  /// 留下的本地预检（提示词长度、参考图）仍然全部排在提交之前。
  assert.doesNotMatch(providerSource, /content-review|reviewTextOrThrow|reviewMediaOrThrow/);
  const submitIndex = providerSource.indexOf("await createShuyuVideoTask");
  assert.ok(submitIndex > 0);
  for (const preflight of [
    "Shuyu prompt must not exceed 5000 characters after negative constraints",
    "HTTPS reference images",
  ]) {
    const index = providerSource.indexOf(preflight);
    assert.ok(index > 0 && index < submitIndex, preflight);
  }
});
