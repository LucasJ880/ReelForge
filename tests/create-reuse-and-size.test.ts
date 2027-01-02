import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import { listRecentCreateSources } from "../src/lib/services/create-retry-prefill-service";
import { loadCreateShortcutsOrNone } from "../src/lib/services/product-profile-service";
import { applyProductSize, detectProductSize, PRODUCT_SIZE_MAX, stripProductSize } from "../src/lib/create/product-size";
import { detectHookAngle, stripHookAngle } from "../src/lib/create/hook-angles";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { count, PHOTO, renderActionBar, renderCreatePage, textOf } from "./helpers/create-page";
import { withOldOpeningSentence } from "./helpers/old-opening-sentence";

/**
 * 2026-11-10 创作页三件事：
 *   - 接着拍这些商品：回来的商家不用每次重新传图、重新写描述（不建新表，一件商品 = 以前某一单用过的那组图）；
 *   - 商品尺寸：描述后面补一行实际大小，商品在画面里不忽大忽小；
 *   - 出故事板的三段等待写明现在在哪一段。
 * 数据库全部 monkey-patch，零计费。
 */
function patch(t: TestContext, model: Record<string, unknown>, patches: Record<string, unknown>) {
  const originals: Record<string, unknown> = {};
  for (const key of Object.keys(patches)) {
    originals[key] = model[key];
    model[key] = patches[key];
  }
  t.after(() => {
    for (const key of Object.keys(originals)) model[key] = originals[key];
  });
}

const order = (id: string, prompt: string, assetIds: string[], owner = "owner-1") => ({
  id,
  productInput: { rawPrompt: prompt },
  rounds: [{ angles: [{ videoBrief: { storyboardRun: { userId: owner, sourcePrompt: prompt, inputAssetIds: assetIds } } }] }],
});

test("最近拍过的商品：只按属主读，同一组图只留最近一次，图不归本人的那一单不出现", async (t) => {
  const orderWhere: Array<Record<string, unknown>> = [];
  const assetWhere: Array<Record<string, unknown>> = [];
  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, {
    findMany: async (args: { where: Record<string, unknown>; orderBy: unknown; take: number }) => {
      orderWhere.push(args.where);
      assert.deepEqual(args.orderBy, { createdAt: "desc" });
      return [
        order("o-5", "保温杯 通勤", ["cup-1", "cup-2"]),
        order("o-4", "保温杯 换个开头", ["cup-1", "cup-2"]),
        order("o-3", "唇釉 三个颜色", ["lip-1"]),
        order("o-2", "别人的故事板", ["x-1"], "someone-else"),
        order("o-1", "图已经删了的商品", ["gone-1"]),
        { id: "o-0", productInput: { rawPrompt: "没有故事板的老订单" }, rounds: [] },
      ];
    },
  });
  patch(t, db.mediaAsset as unknown as Record<string, unknown>, {
    findMany: async (args: { where: Record<string, unknown> }) => {
      assetWhere.push(args.where);
      return [
        { id: "cup-1", url: "/media/cup-1.jpg", mimeType: "image/jpeg" },
        { id: "lip-1", url: "/media/lip-1.png", mimeType: "image/png" },
      ];
    },
  });
  const sources = await listRecentCreateSources("owner-1");
  assert.equal(orderWhere[0].createdById, "owner-1");
  assert.equal(orderWhere[0].productCategory, "unified_input");
  assert.equal(assetWhere[0].userId, "owner-1", "图片也只认本人的");
  assert.deepEqual(sources.map((source) => source.orderId), ["o-5", "o-3"]);
  assert.deepEqual(sources[0], { orderId: "o-5", prompt: "保温杯 通勤", thumbnailUrl: "/media/cup-1.jpg", firstAssetId: "cup-1", imageCount: 2 });
});

test("最近拍过的商品：一单都没有 → 空列表，不去查图片；数量封顶", async (t) => {
  let assetQueries = 0;
  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, { findMany: async () => [] });
  patch(t, db.mediaAsset as unknown as Record<string, unknown>, {
    findMany: async () => {
      assetQueries++;
      return [];
    },
  });
  assert.deepEqual(await listRecentCreateSources("owner-1"), []);
  assert.equal(assetQueries, 0);

  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, {
    findMany: async () => Array.from({ length: 10 }, (_, index) => order(`o-${index}`, `商品 ${index}`, [`a-${index}`])),
  });
  patch(t, db.mediaAsset as unknown as Record<string, unknown>, {
    findMany: async (args: { where: { id: { in: string[] } } }) =>
      args.where.id.in.map((id) => ({ id, url: `/media/${id}.jpg`, mimeType: "image/jpeg" })),
  });
  assert.equal((await listRecentCreateSources("owner-1", 4)).length, 4);
});

test("最近拍过的商品：查询出错时创作页照常能用——当作没有，并留一行日志", async (t) => {
  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, {
    findMany: async () => {
      throw new Error("connection reset");
    },
  });
  patch(t, db.productProfile as unknown as Record<string, unknown>, { findMany: async () => [] });
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
  t.after(() => {
    console.warn = original;
  });
  await assert.rejects(listRecentCreateSources("owner-1"), /connection reset/, "底层函数照常抛");
  assert.deepEqual(await loadCreateShortcutsOrNone("owner-1"), []);
  assert.ok(warnings.some((line) => line.includes("[create] recent sources unavailable") && line.includes("connection reset")));
});

test("商品尺寸：补一行、换一行、清空就去掉；描述为空不加", () => {
  const base = "这只保温杯通勤用，早上倒的水到办公室还是热的。";
  const sized = applyProductSize(base, "直径约 8 厘米，一只手能握住", "zh");
  assert.equal(sized, `${base}\n商品实际大小：直径约 8 厘米，一只手能握住`);
  assert.equal(detectProductSize(sized), "直径约 8 厘米，一只手能握住");
  assert.equal(detectProductSize(base), null);
  /// 换一个：只剩新的那一行
  const changed = applyProductSize(sized, "高 20 厘米", "zh");
  assert.equal(changed, `${base}\n商品实际大小：高 20 厘米`);
  /// 清空 / 只有空白：去掉这一行
  assert.equal(applyProductSize(sized, "", "zh"), base);
  assert.equal(applyProductSize(sized, "   ", "zh"), base);
  assert.equal(stripProductSize(sized), base);
  /// 描述为空：先让商家写要拍什么
  assert.equal(applyProductSize("", "直径 8 厘米", "zh"), "");
  /// 打字途中的空格不能被吃掉（输入框直接绑在描述上）
  assert.equal(detectProductSize(applyProductSize(base, "直径 ", "zh")), "直径 ");
  /// 封顶、不带换行
  const long = applyProductSize(base, `${"长".repeat(80)}\n第二行`, "zh");
  assert.equal(Array.from(detectProductSize(long) ?? "").length, PRODUCT_SIZE_MAX);
  /// 英文界面写的那一行，中文界面也认得、换得掉
  const english = applyProductSize(base, "about 8 cm across", "en");
  assert.equal(detectProductSize(english), "about 8 cm across");
  assert.equal(applyProductSize(english, "高 20 厘米", "zh"), `${base}\n商品实际大小：高 20 厘米`);
  /// 2027-01-01：法语片的那一行用法语写，冒号前是不断行空格；三种语言写的都认得、互相换得掉
  const french = applyProductSize(english, "environ 8 cm de large", "fr");
  assert.equal(french, `${base}\nDimensions réelles du produit\u00a0: environ 8 cm de large`);
  assert.equal(detectProductSize(french), "environ 8 cm de large");
  assert.equal(applyProductSize(french, "about 8 cm across", "en"), english);
  assert.equal(applyProductSize(sized, "environ 8 cm de large", "fr"), french);
  /// 商家手改过的冒号：前面是普通空格、没有空格，都还是那一行
  for (const colon of [" :", ":", "\u202f:"]) {
    assert.equal(stripProductSize(`${base}\nDimensions réelles du produit${colon} 8 cm`), base, JSON.stringify(colon));
  }
  /// 加上去会超上限：原样返回
  const nearLimit = "字".repeat(3995);
  assert.equal(applyProductSize(nearLimit, "直径约 8 厘米", "zh"), nearLimit);
});

test("尺寸行和「换个开头」互不打架：各换各的，另一行留着", () => {
  const base = "这只保温杯通勤用。";
  const both = withOldOpeningSentence(applyProductSize(base, "直径约 8 厘米", "zh"), "pain", "zh");
  assert.equal(detectProductSize(both), "直径约 8 厘米");
  assert.equal(detectHookAngle(both), "pain");
  const resized = applyProductSize(both, "高 20 厘米", "zh");
  assert.equal(detectHookAngle(resized), "pain", "换尺寸不丢开头方向");
  assert.equal(detectProductSize(resized), "高 20 厘米");
  const rehooked = withOldOpeningSentence(resized, "result", "zh");
  assert.equal(detectProductSize(rehooked), "高 20 厘米", "换开头不丢尺寸");
  assert.equal(stripProductSize(stripHookAngle(rehooked)), base);
});

test("创作页接线：空白页才摆最近的商品；进度分段跟着真实状态走", () => {
  /// 2027-01-01：界面拆进各自的文件，这里看渲染出来的页面
  const source = { id: "order:1", href: "/app/create?retry=1", title: "婴儿纱布口水巾", thumbnailUrl: "https://blob.example/bib.jpg", imageCount: 3 };
  const blank = renderCreatePage("zh-CN", { recentSources: [source] });
  /// 2026-11-10 商品档案：这一行现在既有存好的商品也有最近拍过的一单，去处由页面给；拍过的一单仍走「再做一条」那条路
  assert.match(blank, /<a [^>]*href="\/app\/create\?retry=1"/);
  assert.match(textOf(blank), /接着拍这些商品.*婴儿纱布口水巾 3 张图/);
  for (const initial of [
    { prompt: "婴儿纱布口水巾，三条一包。", photos: [], options: DEFAULT_CREATE_OPTIONS },
    { prompt: "", photos: [PHOTO], options: DEFAULT_CREATE_OPTIONS },
  ]) {
    assert.ok(!renderCreatePage("zh-CN", { recentSources: [source], initial }).includes('data-testid="recent-sources"'), "已经开始填了就不摆");
  }
  const createPage = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  assert.match(createPage, /`\/app\/create\?retry=\$\{encodeURIComponent\(shortcut\.id\)\}`/, "走「再做一条」同一条路");
  /// 导演线路（11-17 起唯一的出片方式）只有两段：写镜头脚本 → 出开场画面；老线路的三段随它一起删了
  const writing = renderActionBar({ step: { kind: "wait", what: "storyboard" } });
  const stages = writing.slice(writing.indexOf('data-testid="storyboard-stages"'), writing.indexOf("</ol>"));
  assert.match(stages, /aria-current="step"[^>]*>写镜头脚本（约 1–3 分钟）<\/li>.*出开场画面<\/li>/);
  assert.equal(count(stages, "<li"), 2);
  const components = readdirSync("src/components/video-generation").map((name) => readFileSync(`src/components/video-generation/${name}`, "utf8"));
  assert.doesNotMatch(components.join("\n"), /排镜头（约 40–60 秒）|写口播稿/);
  /// 尺寸写成描述最后一行，用台词的语言写（脚本照着它写），不跟界面语言走
  assert.match(
    readFileSync("src/components/video-generation/more-options.tsx", "utf8"),
    /// 2027-01-01：法语片有自己的一行了，按表取，不再是「中文，否则英文」
    /onPromptChange\(applyProductSize\(prompt, size, SIZE_LANGUAGE\[spokenLanguage\]\)\)/,
  );
  for (const component of components) {
    assert.doesNotMatch(component, /import (?!type )[^;]*from "@\/lib\/services\//, "客户端组件不引服务端模块");
  }
  const page = readFileSync("src/app/(platform)/app/create/page.tsx", "utf8");
  assert.match(page, /const recentSources = retryPrefill \|\| machinePrefill \|\| productPrefill\s+\? \[\]/, "带着预填进来的不查");
  /// 2026-11-10：改由 loadCreateShortcutsOrNone 读（存好的商品 + 最近拍过的），兜底仍在服务层
  assert.match(page, /await loadCreateShortcutsOrNone\(userId\)/, "读不到就不显示，不拦创作");
  const shortcutService = readFileSync("src/lib/services/product-profile-service.ts", "utf8");
  assert.match(shortcutService, /console\.warn\("\[create\] recent sources unavailable:"/, "兜底时留一行日志");
  assert.doesNotMatch(page, /\.catch\(\(\)\s*=>\s*(?:\[\]|null)\)/, "页面里不把失败吞成空数据（RF-012）；兜底在服务层并记日志");
});
