/**
 * 抖音发布包的其余部件：文案起稿（LLM 失败不回退模板）、封面排版与合成、矩阵账号名单、
 * Aivora 尾卡内容、契约与接线。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { aiBadgeBottom, aiBadgeGeometry } from "../src/lib/compliance/ai-generated-badge";
import sharp from "sharp";
import {
  AIVORA_MATRIX_END_CARD,
  BRAND_END_CARD_ENTRY_ENABLED,
  brandEndCardEntryEnabledFor,
} from "../src/lib/brand/brand-end-card-policy";
import { decideDouyinMatrixAccount, douyinMatrixAccounts } from "../src/lib/brand/douyin-matrix-access";
import {
  cleanHashtag,
  douyinCaptionText,
  douyinCopySchema,
  douyinKitRenderSchema,
  douyinKitRequestSchema,
} from "../src/lib/contracts/douyin-publish-kit";
import { DOUYIN_KIT_COPY } from "../src/i18n/douyin-kit-copy";
import { DouyinCopyError, generateDouyinCopy } from "../src/lib/services/douyin-copy-service";
import { runFfmpeg } from "../src/lib/media/ffmpeg-bin";
import {
  aivoraMatrixEndCardPlan,
  filmAiLabel,
  renderDouyinKitAssets,
  type DouyinKitContext,
} from "../src/lib/services/douyin-publish-kit-service";
import { __test__ as endCardTest } from "../src/lib/video-generation/brand-end-card-renderer";
import {
  buildCoverOverlaySvg,
  composeDouyinCover,
  coverOverlayLayout,
  coverTitleLines,
} from "../src/lib/video-generation/douyin-cover-compositor";
import { ffmpegHasLibass, installMemoryStorage, makeClip, useBundledCjkFont } from "./helpers/synthetic-media";

const goodCopy = {
  title: "通勤路上一直在用的保温杯",
  body: "早上灌的热水，下午还是温的。杯口不烫嘴，单手就能开。",
  hashtags: ["保温杯", "通勤好物", "办公室日常"],
};

test("[douyin-copy] 走 fast 档；输出按契约校验并清洗话题", async () => {
  const calls: Array<{ tier: string; stage?: string; system: string; user: string }> = [];
  const { copy, modelUsed } = await generateDouyinCopy(
    { productBrief: "316 不锈钢保温杯，500ml", voiceoverScript: "一拧即开，随时补水。" },
    {
      chat: async (options) => {
        calls.push(options);
        return { data: { ...goodCopy, hashtags: ["#保温杯", " 通勤 好物 ", "＃办公室日常"] }, modelUsed: "fake-fast" };
      },
    },
  );
  assert.equal(modelUsed, "fake-fast");
  assert.deepEqual(copy.hashtags, ["保温杯", "通勤好物", "办公室日常"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tier, "fast");
  assert.equal(calls[0].stage, "douyin_publish_copy");
  assert.match(calls[0].system, /简体中文/);
  assert.match(calls[0].system, /严禁广告法极限词/);
  assert.match(calls[0].system, /严禁站外引流/);
  assert.match(calls[0].user, /316 不锈钢保温杯/);
  assert.match(calls[0].user, /一拧即开/);
});

test("[douyin-copy] LLM 失败 → 明确报错给用户，绝不回退到模板文案", async () => {
  await assert.rejects(
    generateDouyinCopy(
      { productBrief: "保温杯" },
      { chat: async () => { throw new Error("429 You exceeded your current quota"); } },
    ),
    (err: unknown) => {
      assert.ok(err instanceof DouyinCopyError);
      assert.equal(err.code, "LLM_UNAVAILABLE");
      assert.match(err.message, /文案生成失败/);
      assert.match(err.message, /手动填写/);
      assert.match(err.detail ?? "", /429/);
      return true;
    },
  );
  /// 输出不成形（话题太少 / 标题超长）同样是失败，不是「凑合用」
  for (const data of [
    { ...goodCopy, hashtags: ["保温杯"] },
    { ...goodCopy, title: "标".repeat(31) },
    { title: "只有标题的输出" },
    null,
  ]) {
    await assert.rejects(
      generateDouyinCopy({ productBrief: "保温杯" }, { chat: async () => ({ data, modelUsed: "fake" }) }),
      (err: unknown) => err instanceof DouyinCopyError && err.code === "LLM_INVALID_OUTPUT",
    );
  }
  await assert.rejects(
    generateDouyinCopy({ productBrief: "   " }, { chat: async () => ({ data: goodCopy, modelUsed: "fake" }) }),
    (err: unknown) => err instanceof DouyinCopyError && err.code === "INPUT_EMPTY",
  );
  /// 服务里没有任何兜底文案
  const source = readFileSync("src/lib/services/douyin-copy-service.ts", "utf8");
  /// 只有一个出口返回文案：LLM 的输出通过契约校验之后
  assert.equal((source.match(/return \{ copy:/g) ?? []).length, 1);
});

test("[douyin-kit] 契约：话题 1–5 个（AI 写的那一版要 3–5 个）；整段文案；请求动作", () => {
  assert.equal(cleanHashtag(" ##保温 杯 "), "保温杯");
  assert.equal(douyinCopySchema.safeParse(goodCopy).success, true);
  /// 改之前下限是 3：页面先填的那一版取自成片的台词，话题只有商品名（加上店名也才两个），一打开就是红字、导不出
  assert.equal(douyinCopySchema.safeParse({ ...goodCopy, hashtags: ["手工陶瓷马克杯"] }).success, true);
  assert.equal(douyinCopySchema.safeParse({ ...goodCopy, hashtags: [] }).success, false);
  assert.equal(douyinCopySchema.safeParse({ ...goodCopy, hashtags: [" # "] }).success, false);
  /// 提示词照旧向 AI 要 3–5 个；页面上的提示不再说 3 个，也不把台词那一版说成 AI 写的
  assert.match(readFileSync("src/lib/services/douyin-copy-service.ts", "utf8"), /hashtags：\$\{WRITER_HASHTAG_MIN\}–\$\{DOUYIN_HASHTAG_MAX\} 个话题/);
  assert.equal(DOUYIN_KIT_COPY.fieldHashtagsHint, "最多 {max} 个，用空格或逗号隔开，# 不用写");
  assert.match(DOUYIN_KIT_COPY.copyHint, /照片子里说的话.*「重写一版」让 AI 写/u);
  assert.doesNotMatch(DOUYIN_KIT_COPY.copyHint, /AI 先写/u);
  /// 打开这一页不调模型
  assert.doesNotMatch(readFileSync("src/app/(platform)/app/library/[id]/douyin/page.tsx", "utf8"), /generateDouyinCopy/);
  assert.equal(douyinCopySchema.safeParse({ ...goodCopy, hashtags: ["a", "b", "c", "d", "e", "f"] }).success, false);
  assert.equal(
    douyinCaptionText(douyinCopySchema.parse(goodCopy)),
    `${goodCopy.title}\n${goodCopy.body}\n#保温杯 #通勤好物 #办公室日常`,
  );
  assert.equal(douyinKitRequestSchema.safeParse({ action: "copy" }).success, true);
  assert.equal(douyinKitRequestSchema.safeParse({ action: "unregister" }).success, true);
  assert.equal(douyinKitRequestSchema.safeParse({ action: "register", accountLabel: "号 A", publishUrl: "" }).success, true);
  assert.equal(douyinKitRequestSchema.safeParse({ action: "register", accountLabel: " " }).success, false);
  assert.equal(douyinKitRequestSchema.safeParse({ action: "register", accountLabel: "号 A", publishUrl: "不是网址" }).success, false);
  assert.equal(douyinKitRequestSchema.safeParse({ action: "render" }).success, false);
  const render = douyinKitRenderSchema.parse({ orderId: "order_1", copy: goodCopy });
  assert.equal(render.includeVideo, true);
});

test("[douyin-cover] 标题折行：最少行数、各行等宽不留单字尾行、优先标点后断、不拆英文、超长截断加省略号", () => {
  assert.deepEqual(coverTitleLines("保温杯"), ["保温杯"]);
  assert.deepEqual(coverTitleLines("三秒开盖，一手掌握"), ["三秒开盖，一手掌握"]);
  assert.deepEqual(coverTitleLines("通勤路上一直在用的保温杯"), ["通勤路上一直", "在用的保温杯"]);
  /// 之前的贪心折法会把「的」单独甩到第三行
  assert.deepEqual(coverTitleLines("通勤路上一直在用的保温杯，下午还是温的"), [
    "通勤路上一直",
    "在用的保温杯，",
    "下午还是温的",
  ]);
  /// 真机验收踩到的：等宽折法把「咖啡」劈开了，逗号就在后面一个字
  assert.deepEqual(coverTitleLines("早高峰带杯热咖啡，到工位还能喝"), ["早高峰带杯热咖啡，", "到工位还能喝"]);
  /// 标点不落行首
  for (const line of coverTitleLines("早上灌的热水到下午，还是温的")) assert.doesNotMatch(line, /^[，。！？、]/u);
  /// 英文单词 / 数字不拆（拉丁字符按半个字宽算）
  assert.deepEqual(coverTitleLines("Aivora 500ml 保温杯实测"), ["Aivora 500ml", "保温杯实测"]);
  const long = coverTitleLines("这是一个非常非常长的标题用来测试超过三行以后会不会被截断并且加上省略号");
  assert.equal(long.length, 3);
  assert.ok(long[2].endsWith("…"));
  for (const line of long) assert.ok(Array.from(line).length <= 9, line);
  /// 一个超长英文单词也不会抛错或超过三行
  assert.equal(coverTitleLines("Supercalifragilisticexpialidocious 保温杯").length, 3);
  assert.deepEqual(coverTitleLines("   "), []);
});

test("[douyin-cover] 版式：标题与标识都落在 3:4 居中裁切的可见区内；标识字高不低于短边 5%", () => {
  const layout = coverOverlayLayout({ width: 1080, height: 1920, lineCount: 3 });
  assert.equal(layout.safeTop, 240);
  assert.equal(layout.safeBottom, 1680);
  for (const baseline of layout.baselines) {
    assert.ok(baseline - layout.titleFontSize >= layout.safeTop, `baseline ${baseline}`);
    assert.ok(baseline + layout.titleFontSize * 0.3 <= layout.safeBottom, `baseline ${baseline}`);
  }
  assert.ok(layout.badgeFontSize * 0.9 >= 1080 * 0.05, `badge ${layout.badgeFontSize}`);
  const svg = buildCoverOverlaySvg({ width: 1080, height: 1920, title: "通勤路上一直在用的<保温杯> & 更多" });
  assert.match(svg, />AI生成<\/text>/);
  assert.match(svg, /&lt;保温杯&gt; &amp;/);
  assert.equal((svg.match(/text-anchor="middle"/g) ?? []).length, 2);
  /// 横版不裁
  const wide = coverOverlayLayout({ width: 1920, height: 1080, lineCount: 1 });
  assert.equal(wide.safeTop, 0);
  assert.equal(wide.safeBottom, 1080);
});

test("[douyin-cover] 确定性合成：同一帧 + 同一标题得到同一张封面，尺寸统一，标题区确实被画上了字", async (t) => {
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font not installed");
  const frame = await sharp({ create: { width: 720, height: 1280, channels: 3, background: { r: 20, g: 60, b: 110 } } })
    .png()
    .toBuffer();
  const first = await composeDouyinCover({ frame, title: goodCopy.title, width: 1080, height: 1920 });
  const second = await composeDouyinCover({ frame, title: goodCopy.title, width: 1080, height: 1920 });
  assert.deepEqual(first.lines, ["通勤路上一直", "在用的保温杯"]);
  assert.ok(first.jpeg.equals(second.jpeg), "同一输入两次合成的字节不一致");
  const meta = await sharp(first.jpeg).metadata();
  assert.equal(meta.width, 1080);
  assert.equal(meta.height, 1920);
  assert.equal(meta.format, "jpeg");
  /// 标题区有白字（纯色底图上不可能自己出现亮像素）
  const layout = coverOverlayLayout({ width: 1080, height: 1920, lineCount: 2 });
  const region = await sharp(first.jpeg)
    .extract({ left: 100, top: layout.baselines[0] - layout.titleFontSize, width: 880, height: layout.lineHeight * 2 })
    .greyscale()
    .raw()
    .toBuffer();
  assert.ok(region.some((value) => value > 230), "标题区没有白字");
  const other = await composeDouyinCover({ frame, title: "换一个标题试试", width: 1080, height: 1920 });
  assert.ok(!other.jpeg.equals(first.jpeg));
  await assert.rejects(composeDouyinCover({ frame, title: "  ", width: 1080, height: 1920 }), /empty/);
});

test("[douyin-kit] Aivora 尾卡：只有品牌名和「主页看更多」，没有网址、联系方式", () => {
  assert.deepEqual(AIVORA_MATRIX_END_CARD, { brandName: "Aivora", cta: "主页看更多", durationSeconds: 2 });
  const plan = aivoraMatrixEndCardPlan();
  assert.equal(plan.mode, "auto_end_card");
  assert.equal(plan.brandName, "Aivora");
  assert.equal(plan.cta, "主页看更多");
  assert.equal(plan.website, null);
  assert.equal(plan.slogan, null);
  assert.deepEqual(plan.contactLines, []);
  /// 渲染器真正画出来的字只有这两行
  const svg = endCardTest.buildSvg({ briefId: "douyin-kit-test", plan, aspectRatio: "9:16" });
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
  assert.deepEqual(texts, ["Aivora", "主页看更多"]);
  assert.doesNotMatch(texts.join(" "), /https?:|www\.|\.com|\.app|二维码|微信|@/i);
});

test("[douyin-kit] 尾卡入口：对商家保持关闭，只有矩阵账号名单里的账号放开（名单为空 = 全关）", () => {
  assert.equal(BRAND_END_CARD_ENTRY_ENABLED, false);
  assert.equal(brandEndCardEntryEnabledFor({ matrixAccount: false }), false);
  assert.equal(brandEndCardEntryEnabledFor({ matrixAccount: true }), true);

  assert.deepEqual(douyinMatrixAccounts({}), []);
  assert.deepEqual(douyinMatrixAccounts({ DOUYIN_MATRIX_ACCOUNTS: " u_1 , Ops@Aivora.app ,," }), ["u_1", "ops@aivora.app"]);
  assert.equal(decideDouyinMatrixAccount({ userId: "u_1", allowed: [] }), false);
  assert.equal(decideDouyinMatrixAccount({ userId: "u_1", email: "ops@aivora.app", allowed: [] }), false);
  assert.equal(decideDouyinMatrixAccount({ userId: "u_1", allowed: ["u_1"] }), true);
  assert.equal(decideDouyinMatrixAccount({ userId: "u_2", email: " OPS@aivora.app ", allowed: ["ops@aivora.app"] }), true);
  assert.equal(decideDouyinMatrixAccount({ userId: "u_2", email: "merchant@example.com", allowed: ["u_1", "ops@aivora.app"] }), false);
});

test("[douyin-kit] 片子自己带没带角标：写的是中文才算带了「AI生成」；别的语言的交给导出让开，字幕在顶上时不让", () => {
  const film = (language: string | null, aiLabel = true, position = "bottom") => ({ aiLabel, captions: { enabled: true, language, position } });
  const labelled = (...args: Parameters<typeof filmAiLabel>) => filmAiLabel(...args).labelled;
  assert.equal(labelled(film("zh-CN"), null), true);
  assert.equal(labelled(film("zh-CN"), "douyin"), true);
  /// 英语、法语片写的是 AI-generated / Généré par IA：抖音要的中文还得补
  assert.equal(labelled(film("en-CA"), null), false);
  assert.equal(labelled(film("fr-CA"), null), false);
  /// 给抖音做的片固定写中文
  assert.equal(labelled(film("en-CA"), "douyin"), true);
  assert.equal(labelled(film("zh-CN", false), "douyin"), false, "没勾就不能当成有");
  for (const nothing of [null, "x", {}, { captions: null }]) assert.deepEqual(filmAiLabel(nothing, null), { labelled: false, ownLabel: null });

  /// 导出拿到的是片子自己那一行：补的「AI生成」排到它下面
  assert.deepEqual(filmAiLabel(film("en-CA"), null).ownLabel, { platform: null, text: "AI-generated" });
  assert.equal(filmAiLabel(film("fr-CA"), "tiktok").ownLabel?.platform, "tiktok");
  assert.equal(filmAiLabel(film("zh-CN"), null).ownLabel, null, "已经是「AI生成」，不补");
  assert.equal(filmAiLabel(film("en-CA", false), null).ownLabel, null, "没勾角标，没有要让开的");
  /// 字幕在顶上：字幕从那个角标下面排起，补的再往下放会盖住字幕，所以不让开（盖在原来的角标上）
  assert.equal(filmAiLabel(film("en-CA", true, "top"), null).ownLabel, null);
  assert.ok(filmAiLabel({ aiLabel: true, captions: { enabled: false, language: "en-CA", position: "top" } }, null).ownLabel, "字幕关着就没有字幕可盖");
});

test("[douyin-kit] 导出：片子里没有「AI生成」就补上；已经有的，片子和封面都不叠第二个", { timeout: 120_000 }, async (t) => {
  if (!useBundledCjkFont(t) || !(await ffmpegHasLibass())) return t.skip("bundled CJK font or libass not available");
  const dir = mkdtempSync(path.join(os.tmpdir(), "douyin-kit-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const film = await makeClip(path.join(dir, "film.mp4"), { durationSec: 1.5, color: "0x206040", audio: { kind: "none" } });
  const uploads = installMemoryStorage(t, dir);
  const filmUrl = "https://films.example/film.mp4";
  const realFetch = globalThis.fetch;
  t.after(() => void (globalThis.fetch = realFetch));
  globalThis.fetch = async (input) => {
    assert.equal(String(input), filmUrl, "除了成片本身，不该下载别的");
    return new Response(new Uint8Array(readFileSync(film)));
  };
  const context = (labelled: boolean): DouyinKitContext => ({
    orderId: "order_1", briefId: "brief_1", title: "保温杯", rawPrompt: null, voiceoverScript: null,
    cleanVideoUrl: filmUrl, labelled, thumbnailUrl: null, aspectRatio: "9:16", durationSec: 1.5,
  });
  const copy = douyinCopySchema.parse(goodCopy);
  const brightest = async (image: string) => {
    /// 左上角：片子上的角标（y 203–332）和封面上的标识（y 294–393）都落在这一块
    const corner = await sharp(image).extract({ left: 40, top: 200, width: 320, height: 200 }).greyscale().raw().toBuffer();
    return corner.reduce((max, value) => Math.max(max, value), 0);
  };
  const frameOf = async (video: string) => {
    const frame = path.join(dir, `${path.basename(video)}.png`);
    await runFfmpeg(["-y", "-loglevel", "error", "-ss", "0.5", "-i", video, "-frames:v", "1", frame], { timeoutMs: 30_000 });
    return frame;
  };

  const plain = await renderDouyinKitAssets({ context: context(false), copy, includeVideo: true, matrixAccount: false });
  assert.ok((await brightest(await frameOf(fileURLToPath(plain.videoUrl!)))) > 220, "发布版成片上没有角标");
  assert.ok((await brightest(fileURLToPath(plain.coverUrl))) > 220, "封面上没有标识");

  const before = uploads.length;
  const labelled = await renderDouyinKitAssets({ context: context(true), copy, includeVideo: true, matrixAccount: false });
  assert.equal(labelled.videoUrl, filmUrl, "自己带着角标的片子原样给出，不再编码一遍");
  assert.equal(uploads.length, before + 1, "只多传了一张封面");
  assert.ok((await brightest(fileURLToPath(labelled.coverUrl))) < 120, "封面上又叠了一个标识");

  /// 英语片自己带着「AI-generated」：补的「AI生成」排在它下面，那一行原来的地方不再有字压上去
  const ownLabel = { platform: null, text: "AI-generated" };
  const own = aiBadgeGeometry({ width: 1080, height: 1920, ...ownLabel });
  const added = aiBadgeGeometry({ width: 1080, height: 1920, platform: "douyin", clearOf: ownLabel });
  assert.ok(added.y - added.padding > aiBadgeBottom(own), "补的角标压在片子自己的角标上");
  assert.ok(aiBadgeGeometry({ width: 1080, height: 1920, platform: "douyin" }).y < aiBadgeBottom(own), "不让开的话两个是叠着的");
  const foreign = await renderDouyinKitAssets({ context: { ...context(false), ownLabel }, copy, includeVideo: true, matrixAccount: false });
  const rows = async (image: string, top: number, bottom: number) => {
    const strip = await sharp(image).extract({ left: 40, top, width: 500, height: bottom - top }).greyscale().raw().toBuffer();
    return strip.reduce((max, value) => Math.max(max, value), 0);
  };
  for (const image of [await frameOf(fileURLToPath(foreign.videoUrl!)), fileURLToPath(foreign.coverUrl)]) {
    assert.ok((await rows(image, own.y, aiBadgeBottom(own) - own.padding)) < 120, "片子自己那一行上被叠了字");
    assert.ok((await rows(image, aiBadgeBottom(own), aiBadgeBottom(own) + 260)) > 220, "下面没有补上「AI生成」");
  }

  const matrix = await renderDouyinKitAssets({ context: context(true), copy, includeVideo: true, matrixAccount: true });
  assert.equal(matrix.endCard, true);
  assert.notEqual(matrix.videoUrl, filmUrl, "矩阵账号要接尾卡，得重新编码");
  assert.ok((await brightest(await frameOf(fileURLToPath(matrix.videoUrl!)))) < 120, "接尾卡时又叠了一个角标");
});

test("[douyin-kit] 接线：导出素材挂在已打包 ffmpeg 的 /api/brand-packaging 上；面板不引服务端模块", () => {
  const brandRoute = readFileSync("src/app/api/brand-packaging/route.ts", "utf8");
  assert.match(brandRoute, /"douyinKit" in rawBody/);
  assert.match(brandRoute, /matrixAccount: await isDouyinMatrixAccount\(userId\)/);
  assert.match(brandRoute, /error\.code === "AD_LAW_TERMS" \? 422/);
  assert.match(brandRoute, /signal: request\.signal/);

  const service = readFileSync("src/lib/services/douyin-publish-kit-service.ts", "utf8");
  /// 极限词检查在产出任何素材之前
  assert.ok(service.indexOf("checkAdLawCopy(copy)") < service.indexOf("mkdtemp("));
  assert.match(service, /aiBadge: !context\.labelled/);
  /// 读出来的片子走的就是上面测过的那个函数
  assert.match(service, /\.\.\.filmAiLabel\(brief\.finalVideo\?\.postProduction \?\? null, order\.targetPlatform\),/);
  assert.match(service, /platform: DOUYIN_PLATFORM/);
  assert.match(service, /if \(args\.matrixAccount\) \{/);

  const kitRoute = readFileSync("src/app/api/library/[id]/douyin-kit/route.ts", "utf8");
  assert.match(kitRoute, /platform: DOUYIN_PLATFORM/);
  assert.match(kitRoute, /err instanceof PublishAccountConflictError/);
  assert.match(kitRoute, /status: 409/);

  const panel = readFileSync("src/components/library/douyin-publish-kit.tsx", "utf8");
  assert.ok(panel.startsWith('"use client";'));
  assert.doesNotMatch(panel, /@\/lib\/services\/|@\/lib\/db|douyin-matrix-access|@\/lib\/providers\//);
  assert.match(panel, /matrixAccount: boolean/);
  const copy = readFileSync("src/i18n/douyin-kit-copy.ts", "utf8");
  assert.match(copy, /发布时勾选「内容由 AI 生成」/);
});
