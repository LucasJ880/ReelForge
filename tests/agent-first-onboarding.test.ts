import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { MAX_PRODUCT_IMAGES, productPhotoAsset } from "../src/lib/create/product-photo";
import { requestFilm } from "../src/lib/create/round-request";
import { attemptFor } from "../src/lib/create/stored-attempt";
import { createPageSource, PHOTO, renderCreatePage, tagOf, textOf } from "./helpers/create-page";

/// 2027-01-01：创作页按块拆进了各自的文件。界面上有什么直接看渲染出来的页面，不再对着一个大文件找字

test("创作首页直接进入单页生成流程，不再强制先和 Agent 对话", async () => {
  const page = await readFile("src/app/(platform)/app/create/page.tsx", "utf8");

  assert.match(page, /StreamlinedVideoStudio/);
  assert.doesNotMatch(page, /AgentCreativeStudio/);
  assert.doesNotMatch(createPageSource(), /\/api\/personal\/agent-chat/);
  const html = renderCreatePage("zh-CN");
  for (const part of ["product-assets", "generation-mode", "video-specs", "video-prompt", "generate-bar"]) {
    assert.ok(html.includes(`data-testid="streamlined-${part}"`), part);
  }
});

test("单页工作流提供中英文五步首用提示，并可持久隐藏", () => {
  const zh = renderCreatePage("zh-CN");
  const en = renderCreatePage("en-US");
  assert.match(textOf(zh), /第一次使用，顺着五步完成/);
  assert.match(textOf(en), /Follow five clear steps for your first video/);
  for (const html of [zh, en]) assert.ok(html.includes('data-testid="streamlined-first-use-guide"'));
  assert.match(zh, /<button[^>]*aria-label="知道了，隐藏提示"/);
  assert.match(en, /<button[^>]*aria-label="Got it, hide this guide"/);

  const source = createPageSource();
  assert.match(source, /deviceStorage\(\)\.setItem\(GUIDE_STORAGE_KEY, "dismissed"\)/);
  assert.match(source, /storage\.getItem\(GUIDE_STORAGE_KEY\) === "dismissed"\) setShowGuide\(false\)/);
});

test("产品图限制与提示卡里的缩略图条均明确落地", () => {
  const source = createPageSource();
  assert.equal(MAX_PRODUCT_IMAGES, 9);
  assert.match(source, /forceRole: "product_image"/);
  /// 2026-11-17：导演线路只照着商品实拍图拍，「参考」素材入口和「参考方式」随老线路删了
  /// 没有实拍图就拍不了，「不放图也行（text-to-video）」那句跟着去掉
  assert.doesNotMatch(source, /forceRole: "reference_image"|forceRole: "product_demo_clip"|referenceMode|uploadReferenceAssets|text-to-video/);

  const photos = (count: number) => Array.from({ length: count }, (_, index) => productPhotoAsset({ ...PHOTO, id: `asset-${index}`, width: 800, height: 800 }, index));
  const page = (count: number) =>
    renderCreatePage("zh-CN", { initial: { prompt: "婴儿纱布口水巾，三条一包。", photos: photos(count), options: DEFAULT_CREATE_OPTIONS } });
  /// 每张照片一格，都能单独拿掉；放满九张就收起「再加几张」，不摆一个点不动的按钮
  const two = page(2);
  assert.match(two, /alt="商品图 1，共 2 张"/);
  assert.match(two, /aria-label="移除商品图 2"/);
  assert.match(textOf(two), /2 \/ 9 张.*再加几张/);
  const nine = page(9);
  assert.match(textOf(nine), /9 \/ 9 张/);
  assert.doesNotMatch(nine, /id="create-add-photos"/);
  assert.match(tagOf(nine, 'type="file"'), / disabled=""/);
  /// 一张都没有时那个框占一整行，写明要放什么
  assert.match(textOf(renderCreatePage("zh-CN")), /0 \/ 9 张 添加商品图/);
});

test("生成复用 plan/dispatch、客户安全错误与请求级幂等契约", async () => {
  const studio = await readFile("src/components/video-generation/streamlined-video-studio.tsx", "utf8");

  /// 提交出片只走这一个接口，带着这一次的幂等键；接口的错误码由共用的错误文案表说成人话
  const sent: Array<{ url: string; method?: string; key: string | null }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method, key: new Headers(init.headers).get("Idempotency-Key") });
    return Response.json({ ok: true, nextUrl: "/app/library/order-1" });
  }) as typeof fetch;
  await requestFilm({ key: "key-1", body: "{}" }, { fetch: fetchFn, sleep: async () => undefined, now: () => 0, online: async () => undefined });
  assert.deepEqual(sent, [{ url: "/api/video-generation/dispatch", method: "POST", key: "key-1" }]);
  assert.match(studio, /noticeFromPayload\(payload, locale, copy\.filmFailed\)/);
  assert.match(studio, /shouldResetDispatchAttempt\(payload\)/);
  /// 内容没变就是同一次提交，键不变；变了换一把
  const first = attemptFor(null, "a");
  assert.match(first.key, /^[0-9a-f-]{36}$/);
  assert.equal(attemptFor(first, "a").key, first.key);
  assert.notEqual(attemptFor(first, "b").key, first.key);
});

test("规格栏只有客户的线路卡：线路只有一条，创作页不带线路 id 派发，也不硬编码 provider route id", () => {
  const source = createPageSource();

  /// 2026-11-17：只有一条出片线路，客户不用看供应商和模型清单，「线路」卡收掉了
  assert.doesNotMatch(source, /CustomerRoutePicker|routes\/catalog/);
  assert.doesNotMatch(source, /VideoRouteSelector|canSelectVideoRoute|selectedVideoRouteId|videoRouteId/);
  assert.doesNotMatch(source, /byteplus_international|volcengine_cn_legacy|value="buddy"/);
});
