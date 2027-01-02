import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import {
  PRODUCT_IMAGES_MAX,
  PRODUCT_NAME_MAX,
  PRODUCT_SELLING_POINTS_MAX,
  productDraftFromPrompt,
  productProfileCreateSchema,
  productProfilePatchSchema,
  productProfilePrompt,
  productVideos,
  shelveProducts,
  type ShelfProduct,
} from "../src/lib/contracts/product-profile";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { PLATFORM_PRIMARY_NAV } from "../src/lib/platform-routes";
import React from "react";
import { productErrorText, productFormProblems } from "../src/components/products/product-form";
import { ProductShelf } from "../src/components/products/product-shelf";
import { PRODUCT_ERROR_CODES, PRODUCTS_COPY } from "../src/components/products/products-copy";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { matchesSearch } from "../src/lib/library/search";
import { renderPage } from "./helpers/render-page";
import { PHOTO, renderCreatePage, textOf } from "./helpers/create-page";

/**
 * 2026-11-10 商品档案：常拍的商品存一次（名字、卖点、尺寸、商品图），以后点一下就带进创作页。
 * 独立新表、没有外键、不物理删除；全部按属主读写。
 */

test("新建：要名字和至少一张商品图；图去重；多余字段不收", () => {
  const ok = productProfileCreateSchema.parse({
    name: "  三支装丝绒唇釉 ",
    sellingPoints: " 玫瑰、珊瑚、浆果三个颜色。 ",
    size: "",
    imageAssetIds: ["a1", "a2", "a1"],
  });
  assert.deepEqual(ok, {
    kind: "manual",
    name: "三支装丝绒唇釉",
    sellingPoints: "玫瑰、珊瑚、浆果三个颜色。",
    size: null,
    imageAssetIds: ["a1", "a2"],
  });
  /// 卖点、尺寸可以不带
  assert.equal(productProfileCreateSchema.parse({ name: "保温杯", imageAssetIds: ["a1"] }).kind, "manual");
  const bad = [
    { name: "", imageAssetIds: ["a1"] },
    { name: "保温杯", imageAssetIds: [] },
    { name: "字".repeat(PRODUCT_NAME_MAX + 1), imageAssetIds: ["a1"] },
    { name: "保温杯", sellingPoints: "字".repeat(PRODUCT_SELLING_POINTS_MAX + 1), imageAssetIds: ["a1"] },
    { name: "保温杯", imageAssetIds: Array.from({ length: PRODUCT_IMAGES_MAX + 1 }, (_, index) => `a${index}`) },
    { name: "保温杯", imageAssetIds: ["a1"], userId: "someone-else" },
    { name: "保温杯", imageAssetIds: ["a1"], fromOrderId: "o1" },
    null,
  ];
  for (const input of bad) assert.equal(productProfileCreateSchema.safeParse(input).success, false, JSON.stringify(input));
});

test("新建：也可以把拍过的一单存成档案（只带订单号）", () => {
  assert.deepEqual(productProfileCreateSchema.parse({ fromOrderId: " order-1 " }), { kind: "import", orderId: "order-1" });
  assert.equal(productProfileCreateSchema.safeParse({ fromOrderId: "" }).success, false);
});

test("修改：只改带上的字段；空补丁不收；尺寸传空串是清掉；归档是 true，放回来是 false", () => {
  assert.deepEqual(productProfilePatchSchema.parse({ name: "新名字" }), {
    name: "新名字",
    sellingPoints: undefined,
    size: undefined,
    imageAssetIds: undefined,
    archived: undefined,
  });
  assert.equal(productProfilePatchSchema.parse({ size: "" }).size, null);
  assert.equal(productProfilePatchSchema.parse({ size: "直径约 8 厘米" }).size, "直径约 8 厘米");
  assert.equal(productProfilePatchSchema.parse({ archived: true }).archived, true);
  assert.equal(productProfilePatchSchema.parse({ archived: false }).archived, false);
  assert.deepEqual(productProfilePatchSchema.parse({ imageAssetIds: ["a", "a", "b"] }).imageAssetIds, ["a", "b"]);
  for (const input of [{}, { archived: "yes" }, { imageAssetIds: [] }, { name: "" }, { userId: "x" }]) {
    assert.equal(productProfilePatchSchema.safeParse(input).success, false, JSON.stringify(input));
  }
});

test("带进创作页的那段话：名字：卖点，尺寸另起一行；卖点已经以名字开头就不重复", () => {
  const product = { name: "三支装丝绒唇釉", sellingPoints: "玫瑰、珊瑚、浆果三个颜色。", size: "每支长约 8 厘米" };
  assert.equal(
    productProfilePrompt(product, "zh"),
    "三支装丝绒唇釉：玫瑰、珊瑚、浆果三个颜色。\n商品实际大小：每支长约 8 厘米",
  );
  assert.equal(productProfilePrompt({ ...product, size: null }, "zh"), "三支装丝绒唇釉：玫瑰、珊瑚、浆果三个颜色。");
  assert.equal(productProfilePrompt({ name: "保温杯", sellingPoints: "", size: null }, "zh"), "保温杯");
  assert.equal(
    productProfilePrompt({ name: "保温杯", sellingPoints: "保温杯，装热水六小时还烫嘴。", size: null }, "zh"),
    "保温杯，装热水六小时还烫嘴。",
  );
  assert.equal(
    productProfilePrompt({ name: "Travel mug", sellingPoints: "Keeps coffee hot for six hours.", size: "fits a cup holder" }, "en"),
    "Travel mug: Keeps coffee hot for six hours.\nActual product size: fits a cup holder",
  );
  /// 冒号跟内容的语言走：英文界面里存的中文商品用全角冒号；尺寸那一行的引子仍跟界面语言（和创作页一致）
  assert.equal(
    productProfilePrompt({ ...product, size: null }, "en"),
    "三支装丝绒唇釉：玫瑰、珊瑚、浆果三个颜色。",
  );
  assert.equal(productProfilePrompt({ name: "Travel mug", sellingPoints: "Keeps coffee hot.", size: null }, "zh"), "Travel mug: Keeps coffee hot.");
});

test("法语商品：冒号前是不断行空格，跟着内容走；字太少看不出来时按尺寸那一行的语言", () => {
  const candle = { name: "Bougie à la lavande", sellingPoints: "Coulée à la main à Sherbrooke.", size: "8 cm de haut" };
  assert.equal(
    productProfilePrompt(candle, "fr"),
    "Bougie à la lavande\u00a0: Coulée à la main à Sherbrooke.\nDimensions réelles du produit\u00a0: 8 cm de haut",
  );
  assert.equal(
    productProfilePrompt({ ...candle, size: null }, "en"),
    "Bougie à la lavande\u00a0: Coulée à la main à Sherbrooke.",
    "英文界面里存的法语商品，照样按法语写",
  );
  const mug = { name: "Tasse bleue", sellingPoints: "350 ml", size: null };
  assert.equal(productProfilePrompt(mug, "fr"), "Tasse bleue\u00a0: 350 ml");
  assert.equal(productProfilePrompt({ name: "Blue mug", sellingPoints: "350 ml", size: null }, "en"), "Blue mug: 350 ml");
  /// 存成档案的名字不带冒号，也不带冒号前的那个空格
  assert.equal(productDraftFromPrompt(productProfilePrompt(candle, "fr")).name, "Bougie à la lavande");
});

test("接口错误码在界面上每种语言都有说法；接口里每个错误码都有对应", () => {
  const routes = readFileSync("src/app/api/products/route.ts", "utf8") + readFileSync("src/app/api/products/[id]/route.ts", "utf8");
  const codes = [...new Set([...routes.matchAll(/code: "([A-Z_]+)"/gu)].map((match) => match[1]))].filter((code) => code !== "INTERNAL_ERROR");
  assert.deepEqual(codes.sort(), [...PRODUCT_ERROR_CODES].sort());
  for (const locale of LOCALES) {
    const copy = PRODUCTS_COPY[locale];
    for (const code of PRODUCT_ERROR_CODES) assert.equal(productErrorText(copy, locale, code), copy.errors[code], `${locale} ${code}`);
    if (locale !== "zh-CN") assert.doesNotMatch(JSON.stringify(copy), /[\u3400-\u9fff]/u, locale);
    /// 这一页没有的码用全站那张表，都不认得才用「没存上」
    assert.equal(productErrorText(copy, locale, "NETWORK_ERROR"), CUSTOMER_ERROR_COPY[locale].NETWORK_ERROR);
    assert.equal(productErrorText(copy, locale, null), copy.saveFailed);
  }
  assert.doesNotMatch(readFileSync("src/components/products/product-form.tsx", "utf8") + readFileSync("src/components/products/product-shelf.tsx", "utf8"), /result\.error|payload\.error/, "界面不直接显示接口里的原文");
});

test("迁移：只新建一张独立的表，可重复执行，不动任何既有表", () => {
  const sql = readFileSync("prisma/migrations/20261110190000_product_profile/migration.sql", "utf8");
  const statements = sql.replace(/^--.*$/gmu, "");
  assert.match(statements, /CREATE TABLE IF NOT EXISTS "ProductProfile"/);
  assert.match(statements, /CREATE INDEX IF NOT EXISTS "ProductProfile_userId_archivedAt_updatedAt_idx"/);
  assert.doesNotMatch(statements, /\b(?:DROP|ALTER|REFERENCES|DELETE|TRUNCATE|UPDATE)\b/u);
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(schema.indexOf("model ProductProfile {"), schema.indexOf("enum AdEditPlanStatus {"));
  assert.match(model, /imageAssetIds String\[\]\s+@default\(\[\]\)/);
  assert.match(model, /archivedAt\s+DateTime\?/);
  assert.doesNotMatch(model, /@relation/, "没有外键：表没建时只有这一页不可用");
});

test("服务层：全部按属主读写；归档不删除；存图前核对是本人的图片；表没建时如实报不可用", () => {
  const service = readFileSync("src/lib/services/product-profile-service.ts", "utf8");
  assert.doesNotMatch(service, /productProfile\.(?:delete|deleteMany)\(/);
  for (const where of [
    /findMany\(\{\s+where: \{ userId, archivedAt: null \}/,
    /count\(\{ where: \{ userId, archivedAt: null \} \}\)/,
    /updateMany\(\{ where: \{ id, userId, archivedAt: restoring \? \{ not: null \} : null \}, data \}\)/,
    /findFirst\(\{ where: \{ id, userId, archivedAt: null \}, select: ROW_SELECT \}\)/,
  ]) assert.match(service, where);
  assert.match(service, /archivedAt: patch\.archived \? new Date\(\) : null/);
  assert.match(service, /where: \{ id: \{ in: ids \}, userId \}/, "图片只认本人的素材");
  assert.match(service, /if \(assetIds\.some\(\(assetId\) => !images\.has\(assetId\)\)\) throw new ProductProfileImagesError\(\);/);
  assert.equal(service.match(/if \(isMissingTableError\(error\)\) (?:throw new ProductProfileUnavailableError\(\)|return null);/g)?.length, 2);
  /// 从拍过的一单存：走按属主校验的那条已有的路
  assert.match(service, /await loadCreateRetryPrefill\(input\.orderId, userId\)/);
  /// 页面数据：表没建 → available=false，不吞成「你还没有商品」
  assert.match(service, /return \{ available: false, products: \[\], unsaved: \[\], archived: \[\] \};/);
});

test("接口：先鉴权、再校验、再调服务；找不到 / 没开通 / 图不可用各有各的答复", () => {
  const list = readFileSync("src/app/api/products/route.ts", "utf8");
  const one = readFileSync("src/app/api/products/[id]/route.ts", "utf8");
  for (const [source, parse, call] of [
    [list.slice(list.indexOf("export async function POST")), "productProfileCreateSchema.safeParse", "createProductProfile("],
    [one, "productProfilePatchSchema.safeParse", "updateProductProfile("],
  ] as const) {
    const auth = source.indexOf("await requireAuth()");
    assert.ok(auth >= 0 && auth < source.indexOf(parse) && source.indexOf(parse) < source.indexOf(call));
    assert.match(source, /if \(!auth\.ok\) return auth\.response;/);
    assert.doesNotMatch(source, /from "@\/lib\/db"/, "路由不直接碰库");
  }
  assert.match(list, /await listProductProfiles\(auth\.session\.user\.id\)/);
  assert.match(one, /code: "NOT_FOUND"[^\n]*\{ status: 404 \}/);
  assert.match(one, /code: "UNAVAILABLE"[^\n]*\{ status: 503 \}/);
  assert.match(list, /code: "INVALID_IMAGES"[^\n]*\{ status: 400 \}/);
  assert.match(list, /code: "LIMIT_REACHED"[^\n]*\{ status: 409 \}/);
});

test("导航：商品在成品库和品牌之间；页面标题跟导航名走；读不到不装成「你还没有商品」", () => {
  const ids = PLATFORM_PRIMARY_NAV.map((item) => item.id);
  assert.deepEqual(ids.slice(ids.indexOf("library"), ids.indexOf("library") + 3), ["library", "products", "brands"]);
  assert.equal(PLATFORM_PRIMARY_NAV.find((item) => item.id === "products")?.href, "/app/products");
  const page = readFileSync("src/app/(platform)/app/products/page.tsx", "utf8");
  assert.match(page, /workspaceNavTitle\("products"/);
  assert.match(page, /shelf\.available\s+\?/);
  assert.doesNotMatch(page, /\.catch\(\(\) =>/, "RF-012：页面加载器不把失败吞成空数据");
  assert.match(renderPage("en-US", React.createElement(ProductShelf, { locale: "en-US", shelf: null })), /data-testid="product-unavailable"/);
});

const shelfProduct = (extra: Partial<ShelfProduct> = {}): ShelfProduct => ({
  id: "p1",
  name: "Stoneware mug",
  sellingPoints: "Made by hand.",
  size: null,
  images: [{ assetId: "a1", url: "https://files.test/mug.jpg", mimeType: "image/jpeg", width: 900, height: 1200 }],
  updatedAt: "2027-01-01T10:00:00.000Z",
  videoCount: 3,
  lastUsedAt: "2027-01-02T10:00:00.000Z",
  ...extra,
});

test("货架：最后用过的在前；拍过几条数的是成品库里算在它名下的那几行，点过去看到的就是这个数", () => {
  const products = [
    shelfProduct({ id: "old", updatedAt: "2026-12-01T00:00:00.000Z" }),
    shelfProduct({ id: "edited", updatedAt: "2026-12-20T00:00:00.000Z", images: [{ assetId: "b1", url: "u", mimeType: "image/png", width: null, height: null }] }),
    shelfProduct({ id: "never", updatedAt: "2026-11-01T00:00:00.000Z", images: [] }),
  ];
  const row = (productId: string, day: string, status: string, videoUrl: string | null = null) => ({
    product: { id: productId },
    isShowcase: false,
    madeAt: new Date(`${day}T00:00:00.000Z`),
    status,
    source: "order" as const,
    videoUrl,
    redoInFlight: false,
    restitchInFlight: false,
  });
  const filmed = productVideos([
    row("old", "2026-12-24", "ready", "https://files.test/a.mp4"),
    row("old", "2026-12-30", "generating"),
    /// 没做成的、取消了的不数进「几条视频」，但刚试过的那件照样排在前面
    row("old", "2026-12-31", "failed"),
    row("never", "2027-01-01", "cancelled"),
    row("archived-long-ago", "2027-01-01", "ready", "https://files.test/b.mp4"),
    { ...row("old", "2027-01-02", "ready", "https://files.test/sample.mp4"), isShowcase: true },
    { ...row("old", "2027-01-02", "ready", "https://files.test/c.mp4"), product: null },
  ]);
  assert.deepEqual(filmed.map((video) => video.counted), [true, true, false, false, true]);
  const shelved = shelveProducts(products, filmed);
  assert.deepEqual(shelved.map((product) => [product.id, product.videoCount, product.lastUsedAt.slice(0, 10)]), [
    ["never", 0, "2027-01-01"],
    ["old", 2, "2026-12-31"],
    ["edited", 0, "2026-12-20"],
  ]);
  const service = readFileSync("src/lib/services/product-profile-service.ts", "utf8");
  assert.match(service, /shelveProducts\(products, productVideos\(wall\.rows\)\)/);
  /// 成品库按商品筛，认的也是这个 id
  assert.match(readFileSync("src/lib/library/library-view.ts", "utf8"), /return row\.product\?\.id \?\? libraryCardName\(row\);/);
});

test("货架：每件一张图、名字、拍过几条（去成品库里它的那几条）、一点就开拍；拍过没存的在同一排；归档的能放回来", () => {
  const html = renderPage("en-US", React.createElement(ProductShelf, {
    locale: "en-US",
    shelf: {
      products: [shelfProduct(), shelfProduct({ id: "p2", name: "Linen apron", videoCount: 0 }), shelfProduct({ id: "p3", name: "No photo", images: [], videoCount: 0 })],
      unsaved: [{ orderId: "o1", title: "Beeswax candle", thumbnailUrl: "https://files.test/candle.jpg" }],
      archived: [{ id: "p9", name: "Old teapot", imageUrl: null }],
    },
  }));
  assert.equal(html.match(/data-testid="product-new"/gu)?.length, 1, "只有一颗「新建商品」");
  assert.match(html, /<a(?=[^>]*href="\/app\/library\?product=p1")(?=[^>]*aria-label="3 videos with Stoneware mug")[^>]*>3 videos<\/a>/u);
  assert.match(html, /<a(?=[^>]*href="\/app\/create\?product=p1")(?=[^>]*aria-label="Make a video · Stoneware mug")/u);
  assert.match(html, /Linen apron<\/h2><p[^>]*>No videos yet/u);
  assert.match(html, /No photo<\/h2><p[^>]*>Its photos are gone\. Add some to make a video with it\.[\s\S]*?Add photos/u);
  assert.doesNotMatch(html, /href="\/app\/create\?product=p3"/u, "没有图的拍不了");
  assert.match(html, /data-testid="product-unsaved-card"[\s\S]*Beeswax candle[\s\S]*Used in a video, not saved yet[\s\S]*href="\/app\/create\?retry=o1"[\s\S]*aria-label="Save · Beeswax candle"/u);
  assert.match(html, /<details[^>]*data-testid="product-archived"[\s\S]*Archived[\s\S]*Old teapot[\s\S]*aria-label="Put back · Old teapot"/u);
  assert.doesNotMatch(html, /type="search"/u, "十来件以内不摆「找商品」");
  const many = renderPage("en-US", React.createElement(ProductShelf, {
    locale: "en-US",
    shelf: { products: Array.from({ length: 13 }, (_, index) => shelfProduct({ id: `p${index}` })), unsaved: [], archived: [] },
  }));
  assert.match(many, /<input[^>]*type="search"[^>]*aria-label="Find a product"/u);
  const shelf = readFileSync("src/components/products/product-shelf.tsx", "utf8");
  assert.match(shelf, /matchesSearch\(wanted, \[product\.name, product\.sellingPoints\]\)/, "打 merinos 找得到 mérinos：和成品库同一个搜法");
  assert.ok(matchesSearch("merinos laine", ["Couverture en laine mérinos"]));
  assert.match(shelf, /if \(products\.length >= PRODUCT_PROFILES_MAX\) setNotice\(\{ failed: true, text: copy\.errors\.LIMIT_REACHED \}\);\s+else setForm/, "存满了直说，不打开一张存不了的表单");
  const empty = renderPage("fr-CA", React.createElement(ProductShelf, { locale: "fr-CA", shelf: { products: [], unsaved: [], archived: [] } }));
  /// 什么都没有：整页一句话、一颗按钮，不再另摆一段说同一件事的话
  assert.match(empty, /<p[^>]*>Rien d’enregistré pour l’instant\.[^<]*<\/p>/u);
  assert.doesNotMatch(empty, /Vos produits, enregistrés avec leurs photos/u);
  assert.equal(empty.match(/Nouveau produit/gu)?.length, 1);
});

test("商品表单：缺什么写在那一格，照表单从上到下先带到第一处；超长的说超了多少，不悄悄剪；登录失效原地重新登录", () => {
  const ok = { name: "Mug", what: "", size: "", photos: 1, uploading: false };
  assert.deepEqual(productFormProblems(ok), []);
  assert.deepEqual(productFormProblems({ ...ok, name: " ", photos: 0 }), ["photos", "name"]);
  assert.deepEqual(productFormProblems({ ...ok, photos: 0, uploading: true }), ["uploading"], "还在传不算没有照片");
  assert.deepEqual(productFormProblems({ name: "n".repeat(PRODUCT_NAME_MAX + 1), what: "w".repeat(PRODUCT_SELLING_POINTS_MAX + 1), size: "", photos: 2, uploading: false }), ["name", "what"]);
  const form = readFileSync("src/components/products/product-form.tsx", "utf8");
  assert.match(form, /^"use client";/);
  assert.doesNotMatch(form + readFileSync("src/components/products/product-shelf.tsx", "utf8"), /from "@\/lib\/(?:services|db|ai|providers)/);
  assert.doesNotMatch(form, /maxLength/u);
  assert.match(form, /import \{ ProductPhotoField \} from "@\/components\/video-generation\/product-photo-field";/, "照片这一格就是新建视频页的那一格：每张坏的都点名、能单独再试");
  assert.match(form, /if \(first\) return reveal\(FIELD\[first\], \{ focus: true/u);
  assert.match(form, /if \(response\.status === 401\) reportSessionEnded\(\);/u);
  assert.match(form, /<DialogContent\s+sheet/u, "手机上是一整屏，按钮不掉到屏幕外面");
});

test("商品表单：填过东西的，手指蹭到外面先问一句；留下来接着填，光标回到刚才那一格；归档要先确认", () => {
  const form = readFileSync("src/components/products/product-form.tsx", "utf8");
  assert.match(form, /if \(unsaved\) setLeaving\(true\);\s*else leave\(\);/);
  assert.match(form, /if \(!next && !saving\) close\(\);/, "点遮罩、Esc、右上角的叉都走这里");
  const ask = form.slice(form.indexOf("<ConfirmDialog"));
  assert.match(ask, /testId="product-unsaved"[\s\S]*returnFocus=\{\(\) => lastField\.current\}[\s\S]*onConfirm=\{leave\}/);
  assert.match(readFileSync("src/components/ui/confirm-dialog.tsx", "utf8"), /finalFocus=\{returnFocus\}/);
  assert.match(readFileSync("src/components/products/product-shelf.tsx", "utf8"), /<ConfirmDialog[\s\S]{0,200}testId="product-archive-confirm"/);
});

test("创作页：?product= 带入商品图和那段话；「接着拍」先放存好的商品", () => {
  const page = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  /// 只按登录的人读：userId 就是 session.user.id
  assert.match(page, /const userId = session\.user\.id;/);
  assert.match(page, /await loadProductProfilePrefill\(userId, product\)/);
  /// 2027-01-01：尺寸那一行跟着商品自己的语言走，不再按界面语言取中文或英文两栏
  assert.match(page, /productPrompt\(productPrefill, locale\)/);
  assert.match(page, /return productProfilePrompt\(product, SIZE_LANGUAGE\[spoken\]\);/);
  assert.match(page, /await loadCreateShortcutsOrNone\(userId\)/);
  /// 2027-01-01：在创作页上点一张存好的商品，地址只变了参数，Next 不重建页面——换一个入口就换一张新表单
  assert.match(page, /\? `product:\$\{productPrefill\.id\}`/);
  assert.match(page, /key=\{origin\}\s+userId=\{userId\}\s+origin=\{origin\}/);
  assert.match(page, /`\/app\/create\?product=\$\{encodeURIComponent\(shortcut\.id\)\}`/);
  assert.match(page, /`\/app\/create\?retry=\$\{encodeURIComponent\(shortcut\.id\)\}`/);
  const service = readFileSync("src/lib/services/product-profile-service.ts", "utf8");
  const shortcuts = service.slice(service.indexOf("export async function loadCreateShortcutsOrNone"));
  assert.ok(shortcuts.indexOf('kind: "product"') < shortcuts.indexOf('kind: "order"'), "商品在前，最近拍过的补位");
  assert.match(shortcuts, /unsavedSources\(await listRecentCreateSources\(userId, limit \* 2\), products\)/);
  const source = { id: "product:p1", href: "/app/create?product=p1", title: "奶油色保温杯", thumbnailUrl: PHOTO.url };
  const blank = renderCreatePage("zh-CN", { products: [source] });
  assert.match(blank, /<a [^>]*href="\/app\/create\?product=p1"/);
  /// 带着商品进来时，「已载入」那句话说的是这件商品（名字原样，带 $ 也不走样）
  assert.match(page, /loadedFrom=\{resume \? null : productPrefill \? \{ kind: "product", name: productPrefill\.name \} : retryPrefill \? \{ kind: "film", newLanguage: newLanguage !== null \} : null\}/);
  const initial = { prompt: "奶油色保温杯。", photos: [PHOTO], options: DEFAULT_CREATE_OPTIONS };
  const loaded = (locale: "zh-CN" | "en-US") =>
    textOf(renderCreatePage(locale, { origin: "product:p1", loadedFrom: { kind: "product", name: "$& 保温杯" }, initial }));
  assert.match(loaded("zh-CN"), /「\$& 保温杯」的 1 张照片和存好的介绍都带过来了。这次想怎么拍，有想法就加上。/);
  assert.match(loaded("en-US"), /1 photo of “\$& 保温杯” and what you saved about it are here\. Add your idea for this video if you have one\./);
  /// 一张图都没带进来就不说「已载入」
  assert.doesNotMatch(
    renderCreatePage("zh-CN", { origin: "product:p1", loadedFrom: { kind: "product", name: "保温杯" }, initial: { ...initial, photos: [] } }),
    /data-testid="create-loaded"/,
  );
});
