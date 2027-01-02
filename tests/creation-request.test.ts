/**
 * 创作页填的东西 → 两次提交的请求体。两边都拿服务端真正的校验来过：
 * 写脚本走真的路由处理函数（它是 strict 的，多一个键就 400），出片走派发那一份 schema。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { createStoryboardPostHandler } from "../src/app/api/video-generation/storyboards/route";
import { DEFAULT_CREATE_OPTIONS, type CreateOptions } from "../src/lib/create/create-draft";
import { filmRequest, postTarget, storyboardRequestBody, type CreationContent } from "../src/lib/create/creation-request";
import { productPhotoAsset } from "../src/lib/create/product-photo";
import { unifiedVideoGenerationRequestSchema } from "../src/lib/schemas/unified-input";

const PHOTOS = ["asset-1", "asset-2"].map((id, index) =>
  productPhotoAsset({ id, url: `https://blob.example/${id}.jpg`, mimeType: "image/jpeg", width: 1200, height: 1600 }, index));

function content(options: Partial<CreateOptions> = {}, over: Partial<CreationContent> = {}): CreationContent {
  return {
    prompt: "  Muslin baby bibs, three in a pack.  ",
    photos: PHOTOS,
    options: { ...DEFAULT_CREATE_OPTIONS, ...options },
    spokenLanguage: "en-CA",
    ...over,
  };
}

/** 交给真的路由，返回 service 收到的那一份。 */
async function received(body: unknown): Promise<Record<string, unknown>> {
  const calls: Array<Record<string, unknown>> = [];
  const handler = createStoryboardPostHandler({
    requireAuth: (async () => ({ ok: true, session: { user: { id: "user-1", role: "CUSTOMER" } } })) as never,
    createStoryboardRun: (async (input: Record<string, unknown>) => {
      calls.push(input);
      return { id: "run-1", status: "GENERATING", frames: [] };
    }) as never,
    findLinkedMachineVideoStoryboard: (async () => null) as never,
    attachMachineVideoTaskStoryboard: (async () => undefined) as never,
  });
  const response = await handler(new NextRequest("http://localhost/api/video-generation/storyboards", {
    method: "POST",
    headers: { "idempotency-key": "key-1" },
    body: JSON.stringify(body),
  }));
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  return calls[0]!;
}

const film = (options: Partial<CreateOptions> = {}, hasLogo = false, over: Partial<CreationContent> = {}) => {
  const request = filmRequest(content(options, over), { logoAssetId: hasLogo ? "logo-1" : null, endCardPackage: null });
  const parsed = unifiedVideoGenerationRequestSchema.safeParse(JSON.parse(JSON.stringify(request)));
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  return request;
};

test("写脚本：一项没动时只带必填的和台词语言；没选的不带", async () => {
  const body = storyboardRequestBody(content(), null);
  assert.deepEqual(body, {
    prompt: "Muslin baby bibs, three in a pack.",
    durationSec: 15,
    aspectRatio: "9:16",
    sourceAssetIds: ["asset-1", "asset-2"],
    approvalPolicy: "MANUAL",
    purpose: "single-video-storyboard",
    styleTemplateId: null,
    spokenLanguage: "en-CA",
  });
  const input = await received(body);
  assert.equal(input.spokenLanguage, "en-CA");
  assert.equal(input.userInitiated, true);
});

test("写脚本：开场、自己写的口播稿、片尾的品牌名和行动指引、机器任务，选了的都交给写手", async () => {
  const input = await received(storyboardRequestBody(content({
    openingAngle: "pain",
    voiceoverScript: " Spit happens. ",
    signoffEnabled: true,
    signoffBrand: " Norda ",
    signoffCta: " Shop the link ",
  }, { spokenLanguage: "fr-CA" }), "machine-task-1"));
  assert.equal(input.spokenLanguage, "fr-CA");
  assert.equal(input.openingAngle, "pain");
  assert.equal(input.voiceoverScript, "Spit happens.");
  assert.equal(input.brandName, "Norda");
  assert.equal(input.callToAction, "Shop the link");
  /// 落款没开、或者没写品牌名：一个字都不往脚本里带
  for (const options of [{ signoffBrand: "Norda", signoffCta: "Shop" }, { signoffEnabled: true, signoffBrand: " ", signoffCta: "Shop" }]) {
    const body = storyboardRequestBody(content(options), null);
    assert.equal("brandName" in body || "callToAction" in body, false);
  }
});

test("同样的内容每次拼出来逐字一样：断线重交、刷新后找回，都靠它认出是同一次", () => {
  const options = { openingAngle: "result", aiLabel: true, cornerLogo: true } as const;
  assert.equal(JSON.stringify(storyboardRequestBody(content(options), null)), JSON.stringify(storyboardRequestBody(content(options), null)));
  const again = () => JSON.stringify(filmRequest(content(options), { logoAssetId: "logo-1", endCardPackage: null }));
  assert.equal(again(), again());
});

test("出片：没写自己的稿子就不带「开着口播」，服务端按镜头脚本定；字幕默认开、随片子附一份 SRT", () => {
  const request = film();
  assert.equal(request.rawPrompt, "Muslin baby bibs, three in a pack.");
  assert.equal(request.audio?.voiceover?.enabled, false);
  assert.deepEqual(request.audio?.bgm, { trackId: "none", volume: 0 });
  assert.deepEqual(request.captions, { enabled: true, style: "word_by_word", language: "en-CA", position: "bottom", exportSrt: true });
  assert.equal(request.platform, null);
  for (const key of ["signoff", "cornerLogo", "aiLabel"]) assert.equal(key in request, false, `${key}：没开就不带这个键`);
  const narrated = film({ voiceoverScript: " 三条装，随手一擦就干净。 " }, false, { spokenLanguage: "zh-CN" });
  assert.equal(narrated.audio?.voiceover?.enabled, true);
  assert.equal(narrated.audio?.voiceover?.script, "三条装，随手一擦就干净。");
});

test("P04-B：口播 / 字幕的语言就是选定的台词语言，三种都一样", () => {
  for (const spokenLanguage of ["en-CA", "fr-CA", "zh-CN"] as const) {
    const request = film({}, false, { spokenLanguage });
    assert.equal(request.language, spokenLanguage);
    assert.equal(request.audio?.voiceover?.language, spokenLanguage);
    assert.equal(request.captions?.language, spokenLanguage);
  }
});

test("Logo：开了、而且自己的品牌包里真有，才带这两个开关；请求里从来没有图片地址", () => {
  const options = { cornerLogo: true, signoffEnabled: true, signoffBrand: "Norda", signoffLogo: true };
  const request = film(options, true);
  assert.equal(request.cornerLogo, true);
  assert.deepEqual(request.signoff, { enabled: true, brandName: "Norda", cta: null, logo: true });
  const none = film(options, false);
  assert.equal("cornerLogo" in none, false);
  assert.deepEqual(none.signoff, { enabled: true, brandName: "Norda", cta: null });
  assert.doesNotMatch(JSON.stringify(request), /logoUrl/);
});

test("发到哪里：三家通用的竖屏不分平台、标注由商家定；抖音恒带「AI生成」；不是竖屏就不带平台", () => {
  assert.deepEqual(postTarget(DEFAULT_CREATE_OPTIONS), { platform: null, aiLabel: false });
  const labelled = film({ aiLabel: true });
  assert.equal(labelled.platform, null);
  assert.equal(labelled.aiLabel, true);
  const douyin = film({ platform: "douyin" });
  assert.equal(douyin.platform, "douyin");
  assert.equal(douyin.aiLabel, true);
  const wide = film({ platform: "douyin", aspectRatio: "16:9" });
  assert.equal(wide.platform, null);
  assert.equal("aiLabel" in wide, false);
});

test("干净视频：没选品牌尾卡时只带商品照片，都标成商品图", () => {
  const request = film();
  assert.equal(request.selectedBrandEndingMode, "none");
  assert.equal(request.brandKit, null);
  assert.equal(request.cta, null);
  assert.deepEqual(request.attachments.map((asset) => [asset.assetId, asset.userAssignedRole]), [["asset-1", "product_image"], ["asset-2", "product_image"]]);
});
