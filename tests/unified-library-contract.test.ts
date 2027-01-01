import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { unifiedLibraryRowSchema } from "../src/lib/contracts/unified-library";
import {
  deriveMakingProcess,
  filterCustomerLibraryRows,
  toUnifiedLibraryRow,
} from "../src/lib/services/unified-library-service";

type MapperInput = Parameters<typeof toUnifiedLibraryRow>[0];

function orderFixture(overrides: Record<string, unknown> = {}): MapperInput {
  return {
    id: "order-older-than-page-100",
    title: "Archived commercial asset",
    updatedAt: new Date("2026-07-14T12:00:00.000Z"),
    rounds: [
      {
        angles: [
          {
            videoBrief: {
              id: "brief-1",
              status: "READY",
              durationSec: 15,
              aspectRatio: "9:16",
              finalVideoUrl: null,
              finalThumbnailUrl: null,
              takedownAt: null,
              finalVideo: {
                status: "READY",
                stitchedVideoUrl: "https://assets.example.com/final.mp4",
                thumbnailUrl: "https://assets.example.com/thumb.jpg",
                segmentCount: 1,
              },
              videoJobs: [
                {
                  status: "SUCCEEDED",
                  lastProgress: 100,
                  submittedAt: new Date("2026-07-14T11:50:00.000Z"),
                },
              ],
            },
          },
        ],
      },
    ],
    ...overrides,
  } as unknown as MapperInput;
}

test("RF-029: list and detail share one runtime-validated SSR DTO mapper", () => {
  const row = toUnifiedLibraryRow(orderFixture());
  assert.ok(row);
  assert.deepEqual(unifiedLibraryRowSchema.parse(row), row);
  assert.deepEqual(Object.keys(row).sort(), [
    "aspectRatio",
    "batchId",
    /// 1025 · B1：CC BY 配乐署名随交付（单条读 FinalVideo.postProduction）。
    "bgmAttribution",
    "brandedVideoUrl",
    "briefId",
    /// P05-B：只重拼（换字幕样式 / 配乐）入口随行下发。
    "canRestitch",
    "canRetry",
    /// 2026-12-31：换设置 / 重拍没合成成功、已退回旧成片——页面要说一声，不能只是「正在合成」那句不见了。
    "changeFailed",
    "durationSec",
    /// 2026-11-10：还在生成时已经等了几分钟（从 0 起），等待页写「已等 N 分钟」；其余为 null。
    "elapsedMinutes",
    "failedSceneCount",
    /// 2026-12-31：没做成的片断在哪儿（界面按语言说成一句话）；别的状态为 null。
    "failureCause",
    /// 2026-11-17：这条片开头说的那句话，成品库按商品分栏后用它区分同一件商品的几条片。
    "hook",
    "id",
    /// PRD §4.3：素材库要收纳图文帖与轮播，因此多了 imageUrls 与 planId。
    "imageUrls",
    "isShowcase",
    "label",
    "planId",
    /// 1025 · B1：短视频帖是「待生产」，按形态分区。
    "postFormat",
    /// 2026-12-31：这条片拍的是哪件存好的商品；成品库认它归栏，不拿标题的头几个字当键。
    "product",
    "progress",
    /// P05-C：段重做在途时不能再重做别的段、也不能只重拼。
    "redoInFlight",
    /// 2026-11-10：只重拼在途（换字幕 / BGM / 片尾落款）——详情页据此提示并自动刷新。
    "restitchInFlight",
    /// 2026-12-31：「照原脚本再试一次」为什么不能点；能点为 null。服务端会拒绝的动作页面不摆出来。
    "retryBlocked",
    /// P05-C：成片各段与「重做这一段」入口。
    "segments",
    "source",
    "status",
    "thumbnailUrl",
    "title",
    "updatedAt",
    "videoJobId",
    "videoUrl",
    /// 2026-11-09：还在生成且等了很久时的已等待分钟数（详情页如实提示可取消重提）；其余为 null。
    "waitingMinutes",
  ]);
  assert.equal(row.waitingMinutes, null, "已完成的成片没有「等了多久」");
  assert.equal(row.elapsedMinutes, null, "已完成的成片没有「已等几分钟」");
  assert.equal(row.status, "ready");
  assert.equal(row.progress, 100);
  assert.equal(row.videoUrl, "https://assets.example.com/final.mp4");
});

test("RF-029: taken-down assets are excluded by the shared mapper", () => {
  const fixture = orderFixture();
  fixture.rounds[0]!.angles[0]!.videoBrief!.takedownAt = new Date();
  assert.equal(toUnifiedLibraryRow(fixture), null);
});

test("failed records without playable output are excluded from customer lists", () => {
  const ready = toUnifiedLibraryRow(orderFixture());
  assert.ok(ready);
  const failedWithoutVideo = {
    ...ready,
    id: "dead",
    status: "failed" as const,
    videoUrl: null,
  };
  const failedWithVideo = {
    ...failedWithoutVideo,
    id: "kept",
    videoUrl: "https://assets.example.com/recovered.mp4",
  };
  assert.deepEqual(
    filterCustomerLibraryRows([failedWithoutVideo, failedWithVideo, ready]).map(
      (row) => row.id,
    ),
    ["kept", ready.id],
  );
});

test("RF-029: detail query is direct and owner-scoped, never the take-100 list", async () => {
  const source = await readFile(
    "src/lib/services/unified-library-service.ts",
    "utf8",
  );
  const detail = source.slice(source.indexOf("export async function getUnifiedLibraryItem"));
  assert.match(detail, /deliveryOrder\.findFirst\(/);
  assert.match(detail, /id:\s*orderId/);
  assert.match(detail, /createdById:\s*userId/);
  assert.match(detail, /productCategory:\s*"unified_input"/);
  assert.doesNotMatch(detail, /loadUnifiedLibrary\(/);
  assert.doesNotMatch(detail, /take:\s*100/);
});

test("library detail derives making-process steps only from persisted evidence", () => {
  const steps = deriveMakingProcess({
    orderCreatedAt: new Date("2026-07-20T10:00:00.000Z"),
    briefCreatedAt: new Date("2026-07-20T10:01:00.000Z"),
    briefStatus: "RENDER_SUCCEEDED",
    storyboardStatus: "APPROVED",
    storyboardCreatedAt: new Date("2026-07-20T10:02:00.000Z"),
    storyboardApprovedAt: new Date("2026-07-20T10:04:00.000Z"),
    videoJobs: [
      {
        status: "SUCCEEDED",
        submittedAt: new Date("2026-07-20T10:05:00.000Z"),
        finishedAt: new Date("2026-07-20T10:10:00.000Z"),
      },
    ],
    finalVideoStatus: "READY",
    finalVideoFinishedAt: new Date("2026-07-20T10:11:00.000Z"),
    hasPlayableVideo: true,
  });
  assert.deepEqual(
    steps.map((step) => step.key),
    ["brief", "storyboard", "generation", "post-production"],
  );
  assert.ok(steps.every((step) => step.status === "completed"));
  assert.equal(steps[1]?.summary, "storyboard_approved");
});

test("制作过程：第 1 步的时间不晚于第 2 步（订单是点「生成视频」时才建的，比故事板晚）", () => {
  const steps = deriveMakingProcess({
    /// 真实顺序：建故事板 → 确认故事板 → 点生成视频（这时才有订单与 brief）
    orderCreatedAt: new Date("2026-11-10T02:11:00.000Z"),
    briefCreatedAt: new Date("2026-11-10T02:11:02.000Z"),
    briefStatus: "RENDER_SUCCEEDED",
    storyboardStatus: "APPROVED",
    storyboardCreatedAt: new Date("2026-11-10T02:04:00.000Z"),
    storyboardApprovedAt: new Date("2026-11-10T02:10:52.000Z"),
    videoJobs: [{ status: "SUCCEEDED", submittedAt: new Date("2026-11-10T02:11:02.000Z"), finishedAt: new Date("2026-11-10T02:57:41.000Z") }],
    finalVideoStatus: "READY",
    finalVideoFinishedAt: new Date("2026-11-10T02:59:00.000Z"),
    hasPlayableVideo: true,
  });
  assert.equal(steps[0]?.timestamp?.toISOString(), "2026-11-10T02:04:00.000Z", "需求确认 = 建故事板那一刻");
  assert.ok(steps[0]!.timestamp!.getTime() <= steps[1]!.timestamp!.getTime());
  /// 老数据（订单先于故事板、或没有故事板）照旧用 brief / 订单时间
  const legacy = deriveMakingProcess({
    orderCreatedAt: new Date("2026-07-20T10:00:00.000Z"),
    briefCreatedAt: new Date("2026-07-20T10:01:00.000Z"),
    briefStatus: "RENDER_SUCCEEDED",
    videoJobs: [],
    hasPlayableVideo: true,
  });
  assert.equal(legacy[0]?.timestamp?.toISOString(), "2026-07-20T10:01:00.000Z");
});

test("制作过程：镜头还在生成时「后期制作」是等待，不是「正在拼接」（成片记录派发时就建了，状态是 PENDING）", () => {
  const base = {
    orderCreatedAt: new Date("2026-11-17T21:37:00.000Z"),
    briefCreatedAt: new Date("2026-11-17T21:37:02.000Z"),
    briefStatus: "RENDERING" as const,
    storyboardStatus: "APPROVED" as const,
    storyboardCreatedAt: new Date("2026-11-17T21:29:00.000Z"),
    storyboardApprovedAt: new Date("2026-11-17T21:37:00.000Z"),
    hasPlayableVideo: false,
  };
  const generating = deriveMakingProcess({
    ...base,
    videoJobs: [{ status: "RUNNING", submittedAt: new Date("2026-11-17T21:37:34.000Z") }],
    finalVideoStatus: "PENDING",
  });
  assert.equal(generating[2]?.status, "current");
  assert.equal(generating[3]?.status, "pending");
  assert.equal(generating[3]?.summary, "post_pending");
  assert.equal(generating.filter((step) => step.status === "current").length, 1, "同一时刻只有一步在进行");

  const stitching = deriveMakingProcess({
    ...base,
    videoJobs: [{ status: "SUCCEEDED", submittedAt: new Date("2026-11-17T21:37:34.000Z"), finishedAt: new Date("2026-11-17T22:40:00.000Z") }],
    finalVideoStatus: "PENDING",
  });
  assert.equal(stitching[3]?.status, "current");
  assert.equal(stitching[3]?.summary, "post_processing");
});

test("制作过程：自己取消的记成取消，不画失败的警告；时间是取消那一刻", () => {
  const steps = deriveMakingProcess({
    orderCreatedAt: new Date("2026-12-31T15:44:00.000Z"),
    briefCreatedAt: new Date("2026-12-31T15:44:02.000Z"),
    briefStatus: "RENDER_FAILED",
    storyboardStatus: "APPROVED",
    videoJobs: [{ status: "CANCELLED", submittedAt: new Date("2026-12-31T15:44:10.000Z"), finishedAt: new Date("2026-12-31T15:50:00.000Z") }],
    finalVideoStatus: "FAILED",
    hasPlayableVideo: false,
  });
  assert.deepEqual(
    steps.slice(2).map((step) => [step.status, step.summary]),
    [["cancelled", "generation_cancelled"], ["pending", "post_cancelled"]],
  );
  assert.equal(steps[2]?.timestamp?.toISOString(), "2026-12-31T15:50:00.000Z");
});

test("制作过程：出片失败记在「视频生成」那一步，第 1 步「需求确认」照样是已完成（不能写成「需求处理未通过」）", () => {
  const steps = deriveMakingProcess({
    orderCreatedAt: new Date("2026-11-18T15:44:00.000Z"),
    briefCreatedAt: new Date("2026-11-18T15:44:02.000Z"),
    briefStatus: "RENDER_FAILED",
    storyboardStatus: "APPROVED",
    storyboardCreatedAt: new Date("2026-11-18T15:33:00.000Z"),
    storyboardApprovedAt: new Date("2026-11-18T15:43:00.000Z"),
    videoJobs: [{ status: "FAILED", submittedAt: new Date("2026-11-18T15:44:10.000Z"), finishedAt: new Date("2026-11-18T16:05:40.000Z") }],
    finalVideoStatus: "PENDING",
    hasPlayableVideo: false,
  });
  assert.equal(steps[0]?.status, "completed");
  assert.equal(steps[0]?.summary, "brief_locked");
  assert.equal(steps[2]?.status, "failed");
  assert.equal(steps[2]?.summary, "generation_failed");
});
