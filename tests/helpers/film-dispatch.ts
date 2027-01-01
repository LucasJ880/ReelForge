import type { TestContext } from "node:test";
import type { Session } from "next-auth";
import { __resetShuyuRuntimeProbeForTests } from "../../src/lib/video-generation/shuyu-runtime";
import { __testVideoPlans__ } from "../../src/lib/providers/shuyu";
import { buildMachineDispatchRequest } from "../../src/lib/video-generation/machine-dispatch-request";
import { packDirectorScript } from "../../src/lib/video-generation/director-line";
import { parseDirectorJob } from "../../src/lib/video-generation/director-plan";
import { __setMediaAssetRepositoryForTests } from "../../src/lib/services/media-asset-service";
import { setRetryWriteDelaysForTests } from "../../src/lib/services/retry-write";
import { executeVideoDispatch } from "../../src/lib/services/video-dispatch-runner";
import { __test__ as videoTest } from "../../src/lib/services/video-service";
import { installFilmDb, type FilmDb, type FilmStore, type Row } from "./film-db";

/**
 * 「提交出片」整条跑一遍：真的派发核心、真的幂等登记、真的扣额度与返还，只有供应商和数据库是假的。零计费。
 */

const PHOTO = "https://blob.example.test/owner-1/mug.jpg";
const OPENING_FRAME = "https://blob.example.test/owner-1/opening.png";

const SCRIPT = packDirectorScript({
  job: parseDirectorJob({
    id: "sb-mug", title: "Clay mug", genre: "fmcg", productType: "printed-hard", aspectRatio: "9:16", spokenLanguage: "en-CA", durationSec: 15,
    references: [{ id: "photo-1", source: PHOTO, kind: "product", role: "the speckled clay mug; ignore the background" }],
    frames: [{
      id: "opening", references: ["photo-1"], variants: 1,
      prompt: "A bright kitchen counter in the morning. A hand sets the speckled clay mug from image 1 down beside a steaming kettle.",
    }],
    video: {
      openingFrame: "opening", references: ["photo-1"],
      logline: "A morning coffee poured into a speckled clay mug, then hands show its handle and glaze.",
      look: "Handheld phone-style e-commerce ad, bright daylight, close shots, hard cuts on the beat.",
      openingState: "The mug stands on the counter beside a steaming kettle.",
      voice: "a warm young woman's voice speaking Canadian English, upbeat and close-mic",
      music: "light acoustic pop around 110 bpm with guitar and claps",
      shots: [
        { fromSec: 0, toSec: 3, line: "Coffee gone cold again?" },
        { fromSec: 3, toSec: 7, line: "This clay keeps it warm." },
        { fromSec: 7, toSec: 11, line: "Fired twice, made to last." },
        { fromSec: 11, toSec: 15, line: "Yours before the weekend." },
      ].map((shot, index) => ({
        fromSec: shot.fromSec, toSec: shot.toSec,
        action: `${index === 0 ? "" : "Hard cut. "}Hands only: a hand shows step ${index + 1} of the mug on the counter.`,
        ...(index === 0 ? { space: "Kitchen counter, window on the left.", light: "Bright soft window daylight." } : {}),
        framing: "Close shot from the front at chest height.",
        camera: "Locked off.",
        sound: `A soft clink; the voice says "${shot.line}"`,
      })),
      endState: "The mug rests on the counter in bright daylight, picture still.",
      throughout: ["the mug stays exactly as image 1 in colour, glaze and handle"],
    },
  }),
  scenario: null, model: "test", attempts: 1, warnings: [],
});

/** 商家选好开场画面、等着按「开始生成」的一轮。 */
export function approvedStoryboard(overrides: Row = {}): Row {
  return {
    id: "storyboard-1", userId: "owner-1", idempotencyKey: "round-1", status: "APPROVED", approvalPolicy: "MANUAL",
    purpose: "single-video-storyboard", durationSec: 15, aspectRatio: "9:16", sourcePrompt: "A speckled clay mug", inputImageUrls: [PHOTO],
    inputAssetIds: ["asset-1"], personAssetIds: [], anchorCutoutUrls: [], visualReference: SCRIPT, videoBriefId: null, videoJobId: null,
    dispatchReservationKey: null, approvedAt: new Date(), createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}

/** 这一轮的开场画面，已经画好。 */
export function openingFrame(storyboard: Row, overrides: Row = {}): Row {
  return {
    id: `${storyboard.id}-frame-1`, storyboardRunId: storyboard.id, ordinal: 0, attempt: 1, isCurrent: true, beat: "opening", prompt: "opening",
    status: "SUCCEEDED", submissionState: "ACCEPTED", externalTaskId: "image-task-1", lastProviderStatus: "succeeded", planId: "image-plan",
    errorCode: null, outputUrl: OPENING_FRAME, outputAsset: { id: "asset-2", userId: "owner-1", url: OPENING_FRAME }, ...overrides,
  };
}

export interface DispatchHarness extends FilmDb {
  /// 供应商此刻接不接单（价目 / 余额查得到）
  supplierUp: boolean;
  /// 真正交给供应商的次数，按幂等键记
  submits: string[];
  /// 供应商收到提交时做什么：返回任务号，或抛错
  onSubmit: (providerRequestKey: string) => Promise<string> | string;
  /// 供应商能不能接单的探测结果有短缓存：忘掉它，当成隔了一阵子
  forgetSupplier: () => void;
  press: (key: string, storyboardRunId?: string) => Promise<{ status: number; body: Row }>;
}

export const OWNER = { user: { id: "owner-1", email: "owner@example.test", role: "CUSTOMER", userType: "PLATFORM" }, expires: "2099-01-01" } as unknown as Session;

export function installDispatch(t: TestContext, storyboards: Row[] = [approvedStoryboard()], rows: Partial<FilmStore> = {}): DispatchHarness {
  const film = installFilmDb(t, { storyboardRun: storyboards, storyboardFrame: storyboards.map((run) => openingFrame(run)), ...rows });
  const env: Record<string, string> = {
    SHUYU_API_KEY: "test-only", VIDEO_PROVIDER: "shuyu", VIDEO_ENGINE_MOCK: "false", AIVORA_DRY_RUN: "false", QUOTA_ENFORCE: "true",
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const harness: DispatchHarness = Object.assign(film, {
    supplierUp: true,
    submits: [] as string[],
    onSubmit: () => `task-${harness.submits.length}`,
    forgetSupplier: () => {
      __resetShuyuRuntimeProbeForTests();
      __testVideoPlans__.resetVideoPlanCache();
    },
    press: async (key: string, storyboardRunId = "storyboard-1") => {
      harness.forgetSupplier();
      const response = await executeVideoDispatch({
        actor: OWNER,
        idempotencyKeyHeader: key,
        body: { request: buildMachineDispatchRequest({ prompt: "A speckled clay mug", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["asset-1"], styleTemplateId: null }), storyboardRunId },
      });
      return { status: response.status, body: (await response.json()) as Row };
    },
  });
  const plan = {
    plan_id: "video-plan-25", kind: "video", model: "studio-video", display_name: "Seedance 2.5", status: "available", unit: "second",
    resolution: "720P", sale_points: 100,
    capabilities: { aspect_ratios: ["9:16", "16:9", "1:1"], input_images_max: 9, modes: ["text2video", "image2video"], durations: [5, 10, 15, 30] },
  };
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (!harness.supplierUp) throw new Error("supplier unreachable");
    if (url.endsWith("/prices")) return Response.json({ object: "list", data: [plan] });
    if (url.endsWith("/account/balance")) return Response.json({ object: "balance", available_points: 100_000, unit: "points" });
    throw new Error(`unexpected request: ${url}`);
  });
  __setMediaAssetRepositoryForTests({
    create: async () => { throw new Error("no upload in this test"); },
    findMany: async ({ where }) => where.id.in.map((id) => ({
      id, userId: where.userId, workspaceId: null, storageKey: `owner/${id}.jpg`, url: PHOTO, mimeType: "image/jpeg", byteSize: 1, sha256: "x",
      width: 1080, height: 1920, createdAt: new Date(), updatedAt: new Date(),
    })),
  });
  videoTest.__setSubmitterForTests(async ({ providerRequestKey = "" }) => {
    harness.submits.push(providerRequestKey);
    return { jobId: await harness.onSubmit(providerRequestKey) };
  });
  const restoreDelays = setRetryWriteDelaysForTests([0, 0, 0]);
  t.after(() => {
    restoreDelays();
    videoTest.__setSubmitterForTests(null);
    __setMediaAssetRepositoryForTests(null);
    harness.forgetSupplier();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return harness;
}
