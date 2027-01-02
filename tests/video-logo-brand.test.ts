import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { createElement } from "react";
import { Finishing } from "../src/components/finishing/finishing";
import { brandChange, chosenBrand, chosenLogo, type FinishingBrand, type FinishingValue } from "../src/components/finishing/finishing-value";
import { DEFAULT_CREATE_OPTIONS, finishingOf } from "../src/lib/create/create-draft";
import { filmRequest } from "../src/lib/create/creation-request";
import { db } from "../src/lib/db";
import { postProductionPlanSchema } from "../src/lib/schemas/unified-input";
import { resolveCornerLogoUrl, resolveSignoffLogoUrl } from "../src/lib/services/stitch-composer";
import { prepareRestitch } from "../src/lib/services/stitch-service";
import { restitchDefaultsFor } from "../src/lib/services/unified-library-service";
import { executeVideoDispatch } from "../src/lib/services/video-dispatch-runner";
import { normalizePostProductionSettings } from "../src/lib/video-generation/generation-supervisor";
import { buildMachineDispatchRequest } from "../src/lib/video-generation/machine-dispatch-request";
import { mergeRestitchPatch, parseRestitchPatch, RestitchRejectedError, restitchPatchIsNoop } from "../src/lib/video-generation/restitch-patch";
import type { PostProductionPlan, UnifiedVideoGenerationRequest } from "../src/types/video-generation";
import { renderApp } from "./helpers/create-page";
import type { Row } from "./helpers/film-db";
import { installDispatch, OWNER } from "./helpers/film-dispatch";

/**
 * 一家店存了两个品牌，做片时选了第二个：名字换了，Logo 却还是第一个品牌的（角上从头挂到尾，片尾也是），而且改不回来。
 * 现在后期快照里记着选定的那张 Logo 的素材编号，合成按它取；编号是浏览器送来的，所以每个入口都核对是不是这条片主人自己的图。
 */
const KILN: FinishingBrand = { id: "b1", name: "Kiln & Clay", brandName: "Kiln & Clay", cta: "See our profile", logoUrl: "https://files.test/kiln.png", logoAssetId: "logo-kiln", isDefault: true };
const MOSS: FinishingBrand = { id: "b2", name: "Maple & Moss", brandName: "Maple & Moss", cta: "Order today", logoUrl: "https://files.test/moss.png", logoAssetId: "logo-moss", isDefault: false };
const PLAIN: FinishingBrand = { id: "profile-1", name: "Plain Goods", brandName: "Plain Goods", cta: "", logoUrl: null, logoAssetId: null, isDefault: false };
const BRANDS = [KILN, MOSS, PLAIN];
const VALUE: FinishingValue = { ...finishingOf(DEFAULT_CREATE_OPTIONS), cornerLogo: true, signoffEnabled: true, signoffBrand: "Kiln & Clay", signoffLogo: true };

const SNAPSHOT: PostProductionPlan = {
  audio: { voiceover: { enabled: false, voiceId: "warm-confident", language: "en-CA", script: "" }, bgm: { trackId: "none", volume: 0 }, nativeMusic: true },
  captions: { enabled: true, style: "word_by_word", language: "en-CA", position: "bottom", exportSrt: true },
  signoff: { enabled: true, brandName: "Maple & Moss", cta: null, logo: true },
  cornerLogo: true,
};

/** db 是代理对象，t.mock.method 认不出它的方法：直接换上，测完换回。 */
function patch(t: TestContext, model: object, name: string, stand: (args: never) => Promise<unknown>) {
  const record = model as Record<string, unknown>;
  const original = record[name];
  record[name] = stand;
  t.after(() => void (record[name] = original));
}

/** 素材表：谁的图、什么格式。查的条件原样记下来。 */
function assets(t: TestContext, rows: Array<{ id: string; userId: string; mimeType?: string }>) {
  const asked: Array<{ id: string; userId: string }> = [];
  patch(t, db.mediaAsset, "findFirst", async ({ where }: { where: { id: string; userId: string } }) => {
    asked.push(where);
    const row = rows.find((entry) => entry.id === where.id && entry.userId === where.userId);
    return row ? { url: `https://files.test/${row.id}.png`, mimeType: row.mimeType ?? "image/png" } : null;
  });
  return asked;
}

/** 默认品牌那条路只能在没点名时走：走到了就记一笔。 */
function defaultBrand(t: TestContext, logoAssetId: string | null = "logo-kiln") {
  const lookups: string[] = [];
  patch(t, db.workspace, "findUnique", async ({ where }: { where: { ownerId: string } }) => {
    lookups.push(where.ownerId);
    return { id: "ws-1", name: "Shop", businessProfile: null };
  });
  patch(t, db.workspaceBrandPackage, "findMany", async () =>
    logoAssetId
      ? [{ id: "b1", name: "Kiln & Clay", brandName: "Kiln & Clay", cta: null, isDefault: true, logoAsset: { id: logoAssetId, url: `https://files.test/${logoAssetId}.png`, width: 400, height: 200 }, endCardAsset: null }]
      : []);
  return lookups;
}

const NO_NAME = { signoffBrand: "" };

test("这条片用哪个品牌：先认记下来的，再认快照里那张 Logo，再认落款上的名字，最后才是默认的；它没有 Logo 就没有，不拿别人的顶上", () => {
  assert.equal(chosenBrand(BRANDS, NO_NAME), KILN);
  assert.equal(chosenBrand(BRANDS, { brandId: "b2", logoAssetId: "logo-kiln", signoffBrand: "Kiln & Clay" }), MOSS, "记下来的最大");
  assert.equal(chosenBrand(BRANDS, { brandId: "removed", logoAssetId: "logo-moss", signoffBrand: "Kiln & Clay" }), MOSS, "改成片、再做一条：按那张 Logo 认");
  assert.equal(chosenBrand(BRANDS, { signoffBrand: " Plain Goods " }), PLAIN, "没有 Logo 的品牌按名字认");
  assert.equal(chosenBrand(BRANDS, { logoAssetId: "logo-of-a-removed-brand", signoffBrand: "Somebody else" }), KILN);
  assert.equal(chosenBrand([], NO_NAME), null);

  assert.deepEqual(chosenLogo(BRANDS, NO_NAME), { assetId: "logo-kiln", url: KILN.logoUrl });
  assert.deepEqual(chosenLogo(BRANDS, { logoAssetId: "logo-moss", signoffBrand: "" }), { assetId: "logo-moss", url: MOSS.logoUrl });
  assert.equal(chosenLogo(BRANDS, { brandId: "profile-1", signoffBrand: "" }), null);
  assert.equal(chosenLogo([PLAIN, MOSS], NO_NAME), null, "默认的品牌没有 Logo");
});

test("换品牌：Logo 一定跟着换；落款的字，开着落款或者还是原来那个品牌的原话才换，关着落款时商家自己写的不动", () => {
  const on = brandChange(BRANDS, VALUE, MOSS);
  assert.deepEqual(on, { brandId: "b2", logoAssetId: "logo-moss", signoffBrand: "Maple & Moss", signoffCta: "Order today" });
  const typedOn = brandChange(BRANDS, { ...VALUE, signoffBrand: "My own words" }, MOSS);
  assert.equal(typedOn.signoffBrand, "Maple & Moss", "落款开着：整张卡换成新品牌的");

  const off = { ...VALUE, signoffEnabled: false, signoffCta: "See our profile" };
  assert.equal(brandChange(BRANDS, off, MOSS).signoffBrand, "Maple & Moss", "关着，但字还是原来那个品牌的原话");
  assert.equal(brandChange(BRANDS, { ...off, signoffBrand: "", signoffCta: "" }, MOSS).signoffCta, "Order today", "没写过");
  const typedOff = brandChange(BRANDS, { ...off, brandId: "b1", signoffCta: "Sale ends Sunday" }, MOSS);
  assert.deepEqual(typedOff, { brandId: "b2", logoAssetId: "logo-moss" }, "她自己写的那句留着");

  const bare = brandChange(BRANDS, VALUE, PLAIN);
  assert.equal(bare.brandId, "profile-1");
  assert.equal(bare.logoAssetId, undefined);
  assert.ok("logoAssetId" in bare, "旧品牌的 Logo 要清掉，不是留着");
  assert.equal(chosenLogo(BRANDS, { ...VALUE, ...bare }), null);
});

test("开关那一栏：存了两个以上品牌才有「品牌」这一行，排在角上的 Logo 上面、落款关着也在；小图跟着它换；选没有 Logo 的，两个 Logo 开关都收起来并说明", () => {
  const changes: Partial<FinishingValue>[] = [];
  const render = (value: FinishingValue, brands: readonly FinishingBrand[] = BRANDS, locale: "en-US" | "fr-CA" = "en-US") =>
    renderApp(locale, createElement(Finishing, { value, onChange: (patch) => void changes.push(patch), locale, spokenLanguage: "en-CA", vertical: true, brands, shopName: "Shop" }));
  const thumbs = (html: string) => [...html.matchAll(/files\.test(?:%2F|\/)(\w+)\.png/gu)].map((match) => match[1]);
  const selected = (html: string) => /<option[^>]*selected=""[^>]*>([^<]+)<\/option>(?![\s\S]*data-testid="finishing-brand")/u.exec(html.slice(html.indexOf('data-testid="finishing-brand"')))?.[1];

  const first = render(VALUE);
  assert.deepEqual([...new Set(thumbs(first))], ["kiln"]);
  assert.equal(selected(first), "Kiln & Clay");
  const order = ["finishing-captions", "finishing-brand", "finishing-corner-logo", "finishing-end-card"].map((id) => first.indexOf(`data-testid="${id}"`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "字幕 → 品牌 → 角上的 Logo → 片尾落款");
  assert.ok(order.every((at) => at >= 0));
  assert.match(render({ ...VALUE, signoffEnabled: false }), /data-testid="finishing-brand"/u, "落款关着也能选：角上的 Logo 也归它管");

  const second = render({ ...VALUE, brandId: "b2", logoAssetId: "logo-moss", signoffBrand: "Maple & Moss" });
  assert.deepEqual([...new Set(thumbs(second))], ["moss"], "角上和片尾两处的小图都是第二个品牌的");
  assert.equal(selected(second), "Maple & Moss");
  assert.equal(selected(render({ ...VALUE, logoAssetId: "logo-moss", signoffBrand: "Typed by hand" })), "Maple & Moss", "改成片、再做一条：打开就在当初的那个品牌上");

  const none = render({ ...VALUE, brandId: "profile-1", logoAssetId: undefined, signoffBrand: "Plain Goods" });
  assert.deepEqual(thumbs(none), []);
  assert.match(none, /data-testid="finishing-no-logo"/u);
  assert.doesNotMatch(none, /data-testid="finishing-(?:corner-logo|end-card-logo)"/u);

  for (const brands of [[], [KILN]]) assert.doesNotMatch(render(VALUE, brands), /data-testid="finishing-brand"/u, "一个品牌、或者没有：页面和以前一样");
  assert.match(
    readFileSync("src/components/finishing/finishing.tsx", "utf8"),
    /if \(next\) onChange\(brandChange\(brands, value, next\)\);/u,
    "选品牌的那一下走 brandChange",
  );
  assert.match(readFileSync("src/components/finishing/finishing.tsx", "utf8"), /signoffBrand: brand\?\.brandName \?\? shopName/u, "打开落款填的是选定的品牌，不是排第一的");
  assert.deepEqual(changes, []);
});

test("「AI 生成」那一句说明：还能选的时候用正文的字号（做好就改不了）；别的说明还是小字", () => {
  const render = (aiLabel: "choose" | "carried") =>
    renderApp("en-US", createElement(Finishing, { value: VALUE, onChange: () => undefined, locale: "en-US", spokenLanguage: "en-CA", vertical: true, brands: BRANDS, shopName: "Shop", aiLabel }));
  const choose = render("choose");
  assert.match(choose, /<span class="text-body">TikTok, Instagram and YouTube ask you to turn on their own AI setting/u);
  assert.equal(choose.split('<span class="text-body">').length, 2, "只有这一句");
  assert.match(choose, /text-meta text-muted-foreground">Each spoken line shows/u);
  assert.doesNotMatch(render("carried"), /<span class="text-body">/u);
});

test("提交出片：带 Logo 的请求点名那一张；没带 Logo、或者选的品牌没有 Logo，请求和以前逐字一样", () => {
  const content = (options: Partial<FinishingValue>) => ({ prompt: "A speckled clay mug", photos: [], options: { ...DEFAULT_CREATE_OPTIONS, ...VALUE, ...options }, spokenLanguage: "en-CA" as const });
  const order = (options: Partial<FinishingValue>, brands = BRANDS) => {
    const body = content(options);
    return filmRequest(body, { logoAssetId: chosenLogo(brands, body.options)?.assetId ?? null, endCardPackage: null });
  };
  assert.equal(order({ logoAssetId: "logo-moss" }).logoAssetId, "logo-moss");
  assert.equal(order({}).logoAssetId, "logo-kiln", "没选过也点名：以后换了默认品牌，这条片不跟着变");
  assert.equal(order({ cornerLogo: false, signoffLogo: true, logoAssetId: "logo-moss" }).logoAssetId, "logo-moss", "只在片尾带也算");
  const off = order({ cornerLogo: false, signoffLogo: false, logoAssetId: "logo-moss" });
  assert.equal("logoAssetId" in off || "cornerLogo" in off || "logo" in off.signoff!, false);
  const bare = order({ brandId: "profile-1", signoffBrand: "Plain Goods" });
  assert.equal("logoAssetId" in bare || "cornerLogo" in bare || "logo" in bare.signoff!, false, "开关开着，品牌没有 Logo：不带");
  const draft = finishingOf({ ...VALUE, brandId: "b2", logoAssetId: "logo-moss" });
  assert.deepEqual([draft.brandId, draft.logoAssetId], ["b2", "logo-moss"], "草稿记得选了哪个品牌");
  assert.doesNotMatch(JSON.stringify(order({ brandId: "b2", logoAssetId: "logo-moss" })), /brandId/u, "选了哪个品牌只记在设备上，不交给服务端");
});

test("后期快照：点名的 Logo 跟着带 Logo 的片进去；机器接口下的单、没带 Logo 的片，快照里没有这一项", () => {
  const request = (over: Partial<UnifiedVideoGenerationRequest>) =>
    normalizePostProductionSettings({ ...(buildMachineDispatchRequest({ prompt: "A mug", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["a"], styleTemplateId: null }) as unknown as UnifiedVideoGenerationRequest), ...over });
  assert.equal(request({ cornerLogo: true, logoAssetId: "logo-moss" }).logoAssetId, "logo-moss");
  assert.equal(request({ signoff: { enabled: true, brandName: "Maple & Moss", logo: true }, logoAssetId: "logo-moss" }).logoAssetId, "logo-moss");
  assert.equal("logoAssetId" in request({ signoff: { enabled: true, brandName: "Maple & Moss" }, logoAssetId: "logo-moss" }), false);
  assert.equal("logoAssetId" in request({ cornerLogo: true }), false, "没点名：合成时用默认品牌的，和以前一样");
  assert.equal(postProductionPlanSchema.parse({ ...SNAPSHOT, logoAssetId: "logo-moss" }).logoAssetId, "logo-moss", "存进去读得回来");
  assert.equal(restitchDefaultsFor({ ...SNAPSHOT, logoAssetId: "logo-moss" })?.logoAssetId, "logo-moss", "改成片的表单从它起步");
  assert.equal("logoAssetId" in restitchDefaultsFor(SNAPSHOT)!, false);
});

test("合成取图：快照点了名就取那一张（角上和片尾同一张），按成片主人查；别人的图、不是图片的不带，也不拿默认品牌的顶上", async (t) => {
  const asked = assets(t, [{ id: "logo-moss", userId: "owner-1" }, { id: "logo-theirs", userId: "someone-else" }, { id: "clip", userId: "owner-1", mimeType: "video/mp4" }]);
  const fallbacks = defaultBrand(t);
  const pinned = { ...SNAPSHOT, logoAssetId: "logo-moss" };
  assert.equal(await resolveCornerLogoUrl(pinned, "owner-1"), "https://files.test/logo-moss.png");
  assert.equal(await resolveSignoffLogoUrl(pinned, "owner-1"), "https://files.test/logo-moss.png");
  assert.deepEqual(asked[0], { id: "logo-moss", userId: "owner-1" });
  for (const logoAssetId of ["logo-theirs", "clip", "gone"]) {
    assert.equal(await resolveCornerLogoUrl({ ...SNAPSHOT, logoAssetId }, "owner-1"), null, logoAssetId);
    assert.equal(await resolveSignoffLogoUrl({ ...SNAPSHOT, logoAssetId }, "owner-1"), null, logoAssetId);
  }
  assert.deepEqual(fallbacks, [], "点了名的从不去看默认品牌");
  assert.equal(await resolveCornerLogoUrl({ ...pinned, cornerLogo: false }, "owner-1"), null, "开关关着就不取");
  assert.equal(await resolveSignoffLogoUrl({ ...pinned, signoff: { ...SNAPSHOT.signoff!, logo: false } }, "owner-1"), null);
});

test("旧快照没有点名：照旧用主人默认品牌的 Logo", async (t) => {
  const asked = assets(t, []);
  const fallbacks = defaultBrand(t);
  assert.equal(await resolveCornerLogoUrl(SNAPSHOT, "owner-1"), "https://files.test/logo-kiln.png");
  assert.equal(await resolveSignoffLogoUrl(SNAPSHOT, "owner-1"), "https://files.test/logo-kiln.png");
  assert.deepEqual(fallbacks, ["owner-1", "owner-1"]);
  assert.deepEqual(asked, []);
});

test("提交出片时点名别家的 Logo：和别家的素材一样拒绝，不登记、不扣、不交给供应商；自己的那张进快照", async (t) => {
  const press = async (t: TestContext, logoAssetId: string) => {
    const film = installDispatch(t);
    assets(t, [{ id: "logo-moss", userId: "owner-1" }, { id: "logo-theirs", userId: "someone-else" }]);
    const request = buildMachineDispatchRequest({ prompt: "A speckled clay mug", voiceoverScript: null, durationSec: 15, aspectRatio: "9:16", assetIds: ["asset-1"], styleTemplateId: null });
    const response = await executeVideoDispatch({
      actor: OWNER,
      idempotencyKeyHeader: `press-${logoAssetId}`,
      body: { request: { ...request, cornerLogo: true, logoAssetId }, storyboardRunId: "storyboard-1" },
    });
    return { film, status: response.status, body: (await response.json()) as Row };
  };
  await t.test("别家的", async (t) => {
    const foreign = await press(t, "logo-theirs");
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.code, "RESOURCE_NOT_FOUND");
    assert.equal(foreign.film.store.videoDispatchRequest.length + foreign.film.store.usageLog.length + foreign.film.submits.length, 0);
  });
  await t.test("自己的", async (t) => {
    const own = await press(t, "logo-moss");
    assert.ok(own.status < 300, JSON.stringify(own.body));
    const stored = own.film.store.finalVideo[0]?.postProduction as PostProductionPlan;
    assert.equal(stored.logoAssetId, "logo-moss");
    assert.equal(stored.cornerLogo, true);
  });
});

test("改成片：换品牌就是换 Logo，算一处改动；别家的编号拒绝；两处 Logo 都关了，点名的那张不留", async (t) => {
  const kiln = { ...SNAPSHOT, logoAssetId: "logo-kiln" };
  const moss = mergeRestitchPatch(kiln, parseRestitchPatch({ logoAssetId: "logo-moss" }));
  assert.equal(moss.logoAssetId, "logo-moss");
  assert.equal(restitchPatchIsNoop(kiln, moss), false);
  assert.equal(restitchPatchIsNoop(SNAPSHOT, mergeRestitchPatch(SNAPSHOT, parseRestitchPatch({ logoAssetId: "logo-kiln" }))), false, "旧片第一次点名也存下来");
  assert.equal(mergeRestitchPatch(kiln, parseRestitchPatch({ captions: { ...SNAPSHOT.captions, position: "top" } })).logoAssetId, "logo-kiln", "没提到就沿用");
  const bare = mergeRestitchPatch(kiln, parseRestitchPatch({ cornerLogo: false, signoff: { enabled: true, brandName: "Plain Goods" } }));
  assert.equal("logoAssetId" in bare || "cornerLogo" in bare || "logo" in bare.signoff!, false);
  assert.throws(() => parseRestitchPatch({ logoAssetId: "https://files.test/logo.png".repeat(4) }), (error: unknown) => error instanceof RestitchRejectedError && error.code === "VALIDATION_FAILED");

  assets(t, [{ id: "logo-moss", userId: "owner-1" }, { id: "logo-theirs", userId: "someone-else" }]);
  patch(t, db.finalVideo, "findUnique", async () => ({
    id: "fv-1", status: "READY", segmentCount: 2, stitchedVideoUrl: "https://files.test/film.mp4", previousStitchedVideoUrl: null, stitchAttemptToken: null,
    postProduction: kiln,
    brief: { id: "brief-1", status: "QA_PENDING", contentAngle: { round: { deliveryOrder: { createdById: "owner-1" } } } },
    segments: [0, 1].map((segmentIndex) => ({ segmentIndex, status: "SUCCEEDED", outputVideoUrl: `https://abc.public.blob.vercel-storage.com/seg${segmentIndex}.mp4`, outputThumbUrl: null, assignedAssets: null })),
  }));
  patch(t, db.videoBrief, "findUnique", async () => ({ videoGenerationPlan: null }));
  const previous = process.env.STITCH_RUNTIME;
  process.env.STITCH_RUNTIME = "external";
  t.after(() => (previous === undefined ? delete process.env.STITCH_RUNTIME : (process.env.STITCH_RUNTIME = previous)));

  await assert.rejects(prepareRestitch("fv-1", { logoAssetId: "logo-theirs" }), (error: unknown) => error instanceof RestitchRejectedError && error.code === "RESOURCE_NOT_FOUND");
  assert.equal((await prepareRestitch("fv-1", { logoAssetId: "logo-moss" })).merged.logoAssetId, "logo-moss");
});
