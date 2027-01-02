import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CJK_FONT_FAMILY } from "@/lib/media/media-fonts";
import { DEFAULT_CREATE_OPTIONS, type CreateOptions } from "@/lib/create/create-draft";
import { filmRequest } from "@/lib/create/creation-request";
import { nextCreateStep } from "@/lib/create/next-step";
import { buildTimelineFilterGraph } from "@/lib/media/stitch-pipeline";
import { postProductionPlanSchema } from "@/lib/schemas/unified-input";
import {
  SIGNOFF_BRAND_MAX,
  SIGNOFF_CTA_MAX,
  SIGNOFF_DURATION_SEC,
  SIGNOFF_FONT_FAMILY,
  SIGNOFF_MIN_DURATION_SEC,
  renderSignoffAss,
  signoffActive,
  signoffAfterSpeech,
  signoffGeometry,
  signoffLogoGeometry,
  signoffLogoPlate,
  signoffSettingsSchema,
  signoffTextLimit,
  signoffTextProblem,
  signoffWindow,
  spokenCtaForSignoff,
} from "@/lib/video-generation/brand-signoff";
import { clearCaptionsForSignoff, type CaptionCue } from "@/lib/video-generation/audio-post-production";
import { FONT_LINE_HEIGHT_EM, textWidthEm } from "@/lib/video-generation/burned-text";
import {
  RestitchRejectedError,
  mergeRestitchPatch,
  parseRestitchPatch,
  restitchPatchIsNoop,
} from "@/lib/video-generation/restitch-patch";
import type { PostProductionPlan } from "@/types/video-generation";

/**
 * 片尾落款（2026-11-10）：最后约两秒在真实画面上压品牌名 + 行动指引。守住：
 * 默认不带、不和字幕同时出现、不压到尾卡上、商家写的字不能变成 ASS 指令、没勾时合成结果与之前逐字节一致、
 * 只取商家自己的品牌名预填（不取全局包）。
 * 2026-12-31 有意改：落款坐到字幕的位置上（出现时字幕收掉），不再压在画面中间的商品上；字数上限放宽。
 */
const BASE: PostProductionPlan = {
  audio: {
    voiceover: { enabled: true, voiceId: "default", language: "zh-CN", script: "卷口一扣，接着走。" },
    bgm: { trackId: "none", volume: 0 },
  },
  captions: { enabled: true, style: "plain", language: "zh-CN", position: "bottom", exportSrt: false },
};

test("设置校验：开着就要有品牌名；关着可以空；超长与多余字段拒绝", () => {
  assert.equal(signoffSettingsSchema.safeParse({ enabled: true, brandName: "  " }).success, false);
  assert.equal(signoffSettingsSchema.safeParse({ enabled: false, brandName: "" }).success, true);
  assert.deepEqual(signoffSettingsSchema.parse({ enabled: true, brandName: " NORDA ", cta: " 主页看更多 " }), {
    enabled: true,
    brandName: "NORDA",
    cta: "主页看更多",
  });
  assert.equal(signoffSettingsSchema.safeParse({ enabled: true, brandName: "牌".repeat(SIGNOFF_BRAND_MAX + 1) }).success, false);
  assert.equal(signoffSettingsSchema.safeParse({ enabled: true, brandName: "NORDA", phone: "123" }).success, false);
  assert.equal(signoffActive(null), false);
  assert.equal(signoffActive({ enabled: false, brandName: "NORDA" }), false);
  assert.equal(signoffActive({ enabled: true, brandName: "NORDA" }), true);
});

test("字数上限：外文 40 / 48 个字符，中文 24 / 28 个字；哪一行超了说得出来，和提交时同一条规则", () => {
  assert.equal(signoffTextLimit("brand", "Maple & Main"), SIGNOFF_BRAND_MAX);
  assert.equal(signoffTextLimit("cta", "Commandez en ligne"), SIGNOFF_CTA_MAX);
  assert.equal(signoffTextLimit("brand", "盟信家纺"), 24);
  assert.equal(signoffTextLimit("cta", "点主页下单"), 28);
  /// 以前 24 / 28 个字符就拒绝：这些都是真实会有的店名，25 到 40 个字符
  for (const brand of ["Boulangerie Saint-Laurent", "Maple & Main Home Goods Co.", "Établissements Québécois de Courtepointe"]) {
    assert.equal(signoffTextProblem(brand, "Livraison gratuite dès 49,99 $"), null, brand);
    assert.equal(signoffSettingsSchema.safeParse({ enabled: true, brandName: brand, cta: "Livraison gratuite dès 49,99 $" }).success, true, brand);
  }
  const cases: Array<[string, string | null, ReturnType<typeof signoffTextProblem>]> = [
    ["  ", null, "brand_missing"],
    ["x".repeat(SIGNOFF_BRAND_MAX), "y".repeat(SIGNOFF_CTA_MAX), null],
    ["x".repeat(SIGNOFF_BRAND_MAX + 1), null, "brand_too_long"],
    ["牌".repeat(25), null, "brand_too_long"],
    ["NORDA", "y".repeat(SIGNOFF_CTA_MAX + 1), "cta_too_long"],
    ["NORDA", "点".repeat(29), "cta_too_long"],
  ];
  for (const [brandName, cta, problem] of cases) {
    assert.equal(signoffTextProblem(brandName, cta), problem, `${brandName} / ${cta}`);
    const parsed = signoffSettingsSchema.safeParse({ enabled: true, brandName, cta });
    assert.equal(parsed.success, problem === null, `${brandName} / ${cta}`);
    if (parsed.success) continue;
    assert.deepEqual(parsed.error.issues[0].path, [problem === "cta_too_long" ? "cta" : "brandName"]);
  }
});

test("后期快照：旧快照没有落款照常解析；带落款的也认", () => {
  assert.equal(postProductionPlanSchema.parse(BASE).signoff, undefined);
  const withSignoff = postProductionPlanSchema.parse({ ...BASE, signoff: { enabled: true, brandName: "NORDA", cta: null } });
  assert.deepEqual(withSignoff.signoff, { enabled: true, brandName: "NORDA", cta: null });
});

test("时间窗：主片段最后两秒多；有尾卡类片段时不压到尾卡上；太短的片子不落款", () => {
  assert.deepEqual(signoffWindow(15), { startSec: 15 - SIGNOFF_DURATION_SEC, endSec: 15 });
  assert.deepEqual(signoffWindow(17, 15), { startSec: 15 - SIGNOFF_DURATION_SEC, endSec: 15 });
  assert.equal(signoffWindow(4), null);
  assert.equal(signoffWindow(20, 5), null);
});

const PORTRAIT = { width: 1080, height: 1920 };
/** 落款底板（连同 Logo）占的方框 */
function signoffBox(frame: { width: number; height: number }, text: ReturnType<typeof signoffGeometry>) {
  const line = ({ lines, fontSize }: { lines: string[]; fontSize: number }) =>
    Math.max(...lines.map(textWidthEm)) * (fontSize / FONT_LINE_HEIGHT_EM);
  const half = Math.max(line(text.brand), text.cta ? line(text.cta) : 0) / 2 + text.padding;
  const logo = signoffLogoGeometry({ ...frame, text });
  return { left: text.x - half, right: text.x + half, top: logo.bottomY - logo.maxHeight - logo.pad * 2, bottom: text.y + text.padding };
}

test("落点：坐在底部字幕的位置上，整块在安全区里；太长的名字先缩一点、再折成两行，不出界", () => {
  for (const brandName of ["NORDA", "盟信家纺", "Boulangerie Saint-Laurent", "Maple & Main Home Goods Co.", "The Great Canadian Woolen Blanket Works", "W".repeat(40), "牌".repeat(24)]) {
    for (const cta of [null, "Shop at mapleandmain.ca", "Livraison gratuite dès 49,99 $", "W".repeat(48), "点".repeat(28)]) {
      const box = signoffBox(PORTRAIT, signoffGeometry({ ...PORTRAIT, brandName, cta }));
      const label = `${brandName} / ${cta}: ${JSON.stringify(box)}`;
      assert.ok(box.left >= 1080 * 0.18 && box.right <= 1080 * 0.82, label);
      assert.ok(box.bottom <= 1920 * 0.65, label);
      assert.ok(box.top >= 1920 * 0.35, `没有压到画面上半截：${label}`);
    }
  }
  /// 和底部字幕同一条底线（字幕的下边距 687）；左右居中
  const text = signoffGeometry({ ...PORTRAIT, brandName: "NORDA", cta: null });
  assert.equal(text.y + text.padding, 1920 - 687);
  /// 字的四周留短边的 2.4%（原来 1.7%，字贴着底板的边）
  assert.equal(text.padding, 26);
  assert.equal(text.x, 540);
  const douyin = signoffGeometry({ ...PORTRAIT, platform: "douyin", brandName: "NORDA", cta: null });
  assert.equal(douyin.y + douyin.padding, 1920 - 399, "抖音用抖音自己的安全区");
  /// 横版、方版没有界面遮挡：居中、贴近下沿
  const square = signoffGeometry({ width: 1080, height: 1080, brandName: "NORDA", cta: null });
  assert.deepEqual([square.x, square.y + square.padding], [540, 1080 - 90]);

  const short = signoffGeometry({ ...PORTRAIT, brandName: "NORDA", cta: "Shop online" });
  assert.ok(short.cta && short.cta.fontSize < short.brand.fontSize);
  assert.deepEqual(signoffGeometry({ ...PORTRAIT, brandName: "Maple & Main Home Goods Co." }).brand.lines, ["Maple & Main", "Home Goods Co."]);
  const oneLine = signoffGeometry({ ...PORTRAIT, brandName: "Boulangerie Saint-Laurent" }).brand;
  assert.equal(oneLine.lines.length, 1);
  assert.ok(oneLine.fontSize < short.brand.fontSize, "缩一点就能排成一行");
});

test("渲染：一整块底板；商家写的花括号、反斜杠、换行不会变成 ASS 指令；与字幕同一套字", () => {
  const render = (brandName: string, cta: string | null) =>
    renderSignoffAss({ ...PORTRAIT, geometry: signoffGeometry({ ...PORTRAIT, brandName, cta }), startSec: 12.8, endSec: 15 });
  const ass = render("NORDA{\\fs200}\n户外", "主页\\N看更多");
  const event = ass.split("\n").find((line) => line.startsWith("Dialogue:"))!;
  assert.match(event, /^Dialogue: 8,0:00:12\.80,0:00:16\.00,Signoff,/);
  assert.match(event, /\{\\an2\\pos\(540,1207\)\\fad\(250,0\)\}\{\\b1\}NORDAfs200户外\{\\b0\}\\N\{\\fs\d+\}主页N看更多$/);
  assert.ok(render("NORDA", null).split("\n").find((line) => line.startsWith("Dialogue:"))!.endsWith("{\\b1}NORDA{\\b0}"));
  assert.equal(SIGNOFF_FONT_FAMILY, CJK_FONT_FAMILY);
  /// BorderStyle 4 = 整段文字一块底板；3 是每行一块，两行叠着的地方会多一条深色
  const style = ass.split("\n").find((line) => line.startsWith("Style: Signoff,"))!.split(",");
  assert.equal(style[1], CJK_FONT_FAMILY);
  assert.equal(style[15], "4");
});

test("落款等最后一句台词说完再出来，但至少留 1.2 秒；说得早就照常", () => {
  const window = signoffWindow(15)!;
  assert.deepEqual(signoffAfterSpeech(window, 11), window, "早就说完了");
  assert.deepEqual(signoffAfterSpeech(window, 13.4), { startSec: 13.4, endSec: 15 }, "等它说完");
  assert.deepEqual(signoffAfterSpeech(window, 14.9), { startSec: 15 - SIGNOFF_MIN_DURATION_SEC, endSec: 15 }, "说到片尾也要留出看清的时间");
});

test("落款出现时字幕收掉；最后一条来不及看的早一点出来，至少 1.5 秒，前面的跟着让", () => {
  const cue = (index: number, startMs: number, endMs: number): CaptionCue => ({ index, text: `第${index}句`, startMs, endMs });
  const spans = (cues: CaptionCue[]) => cues.map(({ startMs, endMs }) => [startMs, endMs]);
  const cues = [cue(1, 0, 6_000), cue(2, 6_000, 11_000), cue(3, 11_000, 15_000)];
  assert.deepEqual(spans(clearCaptionsForSignoff(cues, 12_800)), [[0, 6_000], [6_000, 11_000], [11_000, 12_800]]);
  /// 13 秒才说最后一句、13.8 秒落款就得出来：2026-12 只放 0.8 秒，一句价格都看不完
  const late = [cue(1, 0, 6_000), cue(2, 11_000, 13_000), cue(3, 13_000, 15_000)];
  assert.deepEqual(spans(clearCaptionsForSignoff(late, 13_800)), [[0, 6_000], [11_000, 12_300], [12_300, 13_800]]);
  /// 前一条本来就短：也往前挪，留够 0.7 秒
  const crowded = [cue(1, 0, 6_000), cue(2, 12_200, 13_000), cue(3, 13_000, 15_000)];
  assert.deepEqual(spans(clearCaptionsForSignoff(crowded, 13_800)), [[0, 6_000], [11_600, 12_300], [12_300, 13_800]]);
  /// 最后一句接着写在落款里：和声音对着放就好
  assert.deepEqual(spans(clearCaptionsForSignoff(late, 13_800, true)), [[0, 6_000], [11_000, 13_000], [13_000, 13_800]]);
  assert.deepEqual(clearCaptionsForSignoff(cues, 15_000), cues, "字幕本来就先结束的不动");
});

test("没写行动指引：最后一句台词的字幕让落款挤得来不及看，就接着放在落款的第二行", () => {
  const last = { text: "Order yours today\nat maplemain.ca.", startMs: 12_500, endMs: 14_600 };
  assert.equal(spokenCtaForSignoff(last, 13_200), "Order yours today at maplemain.ca.");
  assert.equal(spokenCtaForSignoff({ ...last, text: "今天下单\n明天就到。" }, 13_400), "今天下单明天就到。");
  assert.equal(spokenCtaForSignoff({ ...last, startMs: 10_000 }, 13_200), null, "已经放了三秒，看完了");
  assert.equal(spokenCtaForSignoff(last, 14_600), null, "说完才出落款，字幕没被截");
  assert.equal(spokenCtaForSignoff({ ...last, text: "Order yours today at maplemain.ca and get free shipping anywhere in Canada." }, 13_200), null, "落款放不下");
  assert.equal(spokenCtaForSignoff(undefined, 13_200), null);
});

test("品牌名里没有一个字画得出来：当作没填；老片的快照里有，就只出行动指引，不空一行", () => {
  assert.equal(signoffTextProblem("서울마트"), "brand_missing");
  assert.equal(signoffTextProblem("🎁 {}"), "brand_missing");
  assert.equal(signoffTextProblem("Seoul Mart 서울마트"), null);
  const stored = signoffSettingsSchema.parse({ enabled: true, brandName: "서울마트", cta: "Order at seoulmart.ca 🎁" });
  assert.equal(signoffActive({ ...stored, cta: "🎁" }), false);
  assert.ok(signoffActive(stored));
  const geometry = signoffGeometry({ ...PORTRAIT, brandName: stored.brandName, cta: stored.cta });
  const event = renderSignoffAss({ ...PORTRAIT, geometry, startSec: 12.8, endSec: 15 }).split("\n").find((line) => line.startsWith("Dialogue:"))!;
  assert.match(event, /\\fad\(250,0\)\}\{\\fs\d+\}Order at seoulmart\.ca$/);
  const withBrand = signoffGeometry({ ...PORTRAIT, brandName: "Seoul Mart", cta: stored.cta });
  assert.ok(geometry.y === withBrand.y && geometry.plateTop > withBrand.plateTop, "少一行，底板就矮一行");
});

test("合成滤镜串：没勾落款时与之前逐字节一致；勾了就在字幕与角标之后再叠一层", () => {
  const args = {
    clips: [{ videoInput: 0, audioInput: 0, frames: 375, samples: 720_000 }],
    width: 1080,
    height: 1920,
    fps: "25",
    ass: { path: "/tmp/w/captions.ass", fontsDir: "/fonts" },
    audioPlanFilter: null,
    audioPlanOutput: null,
  };
  const plain = buildTimelineFilterGraph(args);
  assert.deepEqual(buildTimelineFilterGraph({ ...args, signoffAss: null }), plain);
  const signed = buildTimelineFilterGraph({ ...args, signoffAss: { path: "/tmp/w/brand-signoff.ass", fontsDir: "/fonts" } });
  assert.equal(signed.videoLabel, "[vsign]");
  assert.ok(signed.filterComplex.startsWith(plain.filterComplex));
  assert.match(signed.filterComplex, /\[vout\]ass=filename='\/tmp\/w\/brand-signoff\.ass':fontsdir='\/fonts'\[vsign\]$/);
  const withBadge = buildTimelineFilterGraph({
    ...args,
    badgeAss: { path: "/tmp/w/ai-badge.ass", fontsDir: "/fonts" },
    signoffAss: { path: "/tmp/w/brand-signoff.ass", fontsDir: "/fonts" },
  });
  assert.match(withBadge.filterComplex, /\[vbadge\]ass=filename='\/tmp\/w\/brand-signoff\.ass'/);
});

test("只重拼：可以只改落款；口播仍然不能在这里改；落款关着的两份视为没有改动", () => {
  const patch = parseRestitchPatch({ signoff: { enabled: true, brandName: "NORDA", cta: "主页看更多" } });
  const merged = mergeRestitchPatch(BASE, patch);
  assert.deepEqual(merged.signoff, { enabled: true, brandName: "NORDA", cta: "主页看更多" });
  assert.deepEqual(merged.captions, BASE.captions);
  assert.equal(restitchPatchIsNoop(BASE, merged), false);

  /// 关掉落款：再重拼一次，回到没有落款
  const off = mergeRestitchPatch(merged, parseRestitchPatch({ signoff: { enabled: false, brandName: "NORDA" } }));
  assert.equal(restitchPatchIsNoop(merged, off), false);
  assert.equal(restitchPatchIsNoop(BASE, off), true, "关着的落款 = 没有落款");
  /// 没带落款的补丁沿用旧落款；旧快照没有落款就不多出这个键
  const captionsOnly = mergeRestitchPatch(merged, parseRestitchPatch({ captions: { ...BASE.captions, position: "top" } }));
  assert.deepEqual(captionsOnly.signoff, merged.signoff);
  assert.equal("signoff" in mergeRestitchPatch(BASE, parseRestitchPatch({ captions: BASE.captions })), false);

  assert.throws(() => parseRestitchPatch({ signoff: { enabled: true, brandName: "" } }), RestitchRejectedError);
  assert.throws(() => parseRestitchPatch({}), RestitchRejectedError);
  assert.throws(
    () => parseRestitchPatch({ signoff: { enabled: true, brandName: "NORDA" }, voiceover: { script: "x" } }),
    (error: unknown) => error instanceof RestitchRejectedError && error.code === "INVALID_STATE",
  );
});

test("界面：默认不带；落款有变化才提交；预填只取商家自己工作区的品牌包", async () => {
  /// 2027-01-02：成片页的表单换成和创作页同一套开关（Finishing），交出去的东西不变
  const form = await readFile("src/components/library/change-form.tsx", "utf8");
  assert.match(form, /signoffEnabled: Boolean\(signoff\?\.enabled\),/);
  assert.match(form, /\.\.\.\(signoffChanged\s*\? \{\s*signoff: \{\s*enabled: value\.signoffEnabled,\s*brandName: value\.signoffBrand\.trim\(\),\s*cta: value\.signoffCta\.trim\(\) \|\| null,/);
  assert.match(form, /\.\.\.\(value\.signoffLogo && logo \? \{ logo: true \} : \{\}\)/);
  /// 按钮不发灰：没改动、落款还差字，按下去说差什么、把焦点带过去；正在提交、正在更新时用 busy 等着（焦点不丢）
  assert.match(form, /const locked = submitting \|\| updating \|\| remakingNote !== null;/);
  assert.match(form, /<Button type="submit" busy=\{locked \|\| refreshing\}>/);
  assert.match(form, /reveal\(problem === "signoff_cta" \? FINISHING_CTA_ID : FINISHING_BRAND_NAME_ID, \{ focus: true \}\);/);
  assert.match(form, /if \(unchanged\) \{\s*setFault\(copy\.nothingChanged\);/);
  /// 预填只取商家自己存的品牌（listShopBrands 只读本人工作区），不取全局包
  const detail = await readFile("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(detail, /listShopBrands\(userId\)/);
  assert.doesNotMatch(detail, /listWorkspaceBrandPackagesForUser|scope === "global"/);
  const pipeline = await readFile("src/lib/media/stitch-pipeline.ts", "utf8");
  assert.match(pipeline, /signoffActive\(signoff\) \? signoffWindow\(totalSec, captionWindowSec\) : null/);
  assert.match(pipeline, /"SIGNOFF_FONT_MISSING"/);
});

test("创作时就勾落款：随请求进方案的后期快照；没勾时快照里不多这个键", async () => {
  const { normalizePostProductionSettings } = await import("@/lib/video-generation/generation-supervisor");
  const { unifiedVideoGenerationRequestSchema } = await import("@/lib/schemas/unified-input");
  const request = {
    userType: "platform" as const,
    rawPrompt: "橄榄色蜡帆布卷口背包，拍一个人在山路上停下来拿出外套穿上。",
    attachments: [],
    selectedDuration: 15 as const,
    selectedAspectRatio: "9:16" as const,
    selectedBrandEndingMode: "none" as const,
    language: "zh-CN",
  };
  const plain = normalizePostProductionSettings(request);
  assert.equal("signoff" in plain, false);

  const signed = normalizePostProductionSettings({ ...request, signoff: { enabled: true, brandName: " NORDA ", cta: " 主页看更多 " } });
  assert.deepEqual(signed.signoff, { enabled: true, brandName: "NORDA", cta: "主页看更多" });
  assert.deepEqual({ ...signed, signoff: undefined }, { ...plain, signoff: undefined }, "除了落款，其余后期设置不变");
  /// 关着的、没品牌名的都不进快照
  assert.equal("signoff" in normalizePostProductionSettings({ ...request, signoff: { enabled: false, brandName: "NORDA" } }), false);
  assert.equal("signoff" in normalizePostProductionSettings({ ...request, signoff: { enabled: true, brandName: "  " } }), false);
  /// 快照能被落库时用的校验原样解析回来
  assert.deepEqual(postProductionPlanSchema.parse(signed).signoff, signed.signoff);

  assert.equal(unifiedVideoGenerationRequestSchema.safeParse({ ...request, signoff: { enabled: true, brandName: "NORDA" } }).success, true);
  assert.equal(unifiedVideoGenerationRequestSchema.safeParse({ ...request, signoff: { enabled: true, brandName: "" } }).success, false);
  assert.equal(unifiedVideoGenerationRequestSchema.safeParse(request).success, true);
});

test("创作页：没存过品牌的店落款默认不带，存过的默认带上、只用自己存的品牌；没开时请求里没有这个键，开了没填名字不让提交", async () => {
  /// 请求体在 creation-request.ts 里拼、按钮在 next-step.ts 里判断，这里直接看它们给出的值
  assert.equal(DEFAULT_CREATE_OPTIONS.signoffEnabled, false);
  assert.equal(DEFAULT_CREATE_OPTIONS.signoffLogo, false);
  assert.equal(DEFAULT_CREATE_OPTIONS.cornerLogo, false, "右上角 Logo 一直等商家自己开");
  const page = await readFile("src/app/(platform)/app/create/page.tsx", "utf8");
  /// 2027-01-02：存过品牌的店，新片一开始就带落款（以前两个开关藏在收着的「更多设置」里，存了品牌也用不上）。
  /// 只认这家店自己存的（listShopBrands 不含 Aivora 备好的）：10-28「保温杯配窗帘厂 Logo」不能再来
  assert.match(page, /listShopBrands\(userId\)/);
  assert.doesNotMatch(page, /listWorkspaceBrandPackagesForUser/);
  assert.match(page, /signoffEnabled: ownBrand !== null,\s+signoffBrand: ownBrand\?\.brandName \?\? "",/);
  const signoff = { signoffEnabled: true, signoffBrand: " 梦馨家纺 ", signoffCta: " 源头工厂直供 " };
  const request = (options: Partial<CreateOptions>, hasLogo = false) =>
    filmRequest(
      { prompt: "婴儿纱布口水巾，三条一包。", photos: [], options: { ...DEFAULT_CREATE_OPTIONS, ...options }, spokenLanguage: "zh-CN" },
      { logoAssetId: hasLogo ? "logo-1" : null, endCardPackage: null },
    );
  assert.equal("signoff" in request({ ...signoff, signoffEnabled: false }), false);
  assert.deepEqual(request(signoff).signoff, { enabled: true, brandName: "梦馨家纺", cta: "源头工厂直供" });
  assert.deepEqual(request({ ...signoff, signoffCta: " ", signoffLogo: true }, true).signoff, { enabled: true, brandName: "梦馨家纺", cta: null, logo: true });
  assert.equal("logo" in request({ ...signoff, signoffLogo: true }).signoff!, false, "没有 Logo 就不带这个开关");
  const filled = { busy: null, photoCount: 1, uploading: false, description: "婴儿纱布口水巾，三条一包。", ownLines: "", lineBlocked: false, round: null };
  assert.deepEqual(nextCreateStep({ ...filled, signoff: { enabled: true, brandName: " ", cta: "" } }), { kind: "missing", item: "signoff_brand" });
  assert.match(await readFile("src/components/finishing/finishing.tsx", "utf8"), /data-testid="finishing-end-card"/);
  /// 派发时落库的是服务端按请求重建的方案（不是客户端传来的那份）
  const dispatch = await readFile("src/lib/services/video-dispatch-runner.ts", "utf8");
  assert.match(dispatch, /videoGenerationPlan: plan as unknown as object,/);
});

test("Logo 的底板：白色、浅色的透明底 Logo 垫深色（垫白色就是一块空白方块）；别的都垫白色", async () => {
  const clear = [0, 0, 0, 0];
  const image = (...areas: Array<[pixel: number[], count: number]>) => areas.flatMap(([pixel, count]) => Array<number[]>(count).fill(pixel).flat());
  const white = [255, 255, 255, 255];
  const orange = [255, 122, 0, 255];
  const ink = [17, 17, 17, 255];
  const green = [12, 92, 59, 255];
  assert.equal(signoffLogoPlate(image([clear, 80], [white, 20])), "dark");
  assert.equal(signoffLogoPlate(image([clear, 80], [[255, 212, 0, 255], 20])), "dark", "亮黄在白底上一样看不清");
  assert.equal(signoffLogoPlate(image([clear, 70], [orange, 15], [white, 15])), "dark", "彩色图标配白字：白字要看得见");
  assert.equal(signoffLogoPlate(image([clear, 80], [ink, 20])), "light");
  assert.equal(signoffLogoPlate(image([clear, 70], [orange, 15], [ink, 15])), "light");
  assert.equal(signoffLogoPlate(image([clear, 40], [green, 48], [white, 12])), "light", "深色徽章里的白字靠徽章自己托着");
  assert.equal(signoffLogoPlate(image([white, 80], [ink, 20])), "light", "自己带白底的图不换");
  assert.equal(signoffLogoPlate([]), "light");

  const { buildSignoffLogoFilter } = await import("@/lib/video-generation/brand-signoff");
  const text = signoffGeometry({ ...PORTRAIT, brandName: "NORDA" });
  const layer = { inputIndex: 2, sourceLabel: "[v]", outputLabel: "[o]", geometry: signoffLogoGeometry({ ...PORTRAIT, text }), startSec: 3 };
  assert.match(buildSignoffLogoFilter({ ...layer, plate: "dark" }), /drawbox=[^;]*color=black@0\.56:t=fill:replace=1/);
  assert.equal(buildSignoffLogoFilter({ ...layer, plate: "light" }), buildSignoffLogoFilter(layer));
});

test("落款带 Logo：只是一个开关，图片由服务端按成片主人取自己工作区的品牌包；取不到就不带", async () => {
  const { buildSignoffLogoFilter } = await import("@/lib/video-generation/brand-signoff");
  /// 开关进校验；客户端传不了图片地址
  assert.equal(signoffSettingsSchema.parse({ enabled: true, brandName: "NORDA", logo: true }).logo, true);
  assert.equal(signoffSettingsSchema.safeParse({ enabled: true, brandName: "NORDA", logoUrl: "https://evil.example.com/x.png" }).success, false);

  /// 落点：坐在文字底板正上方、和文字同一条中线；有行动指引时文字块更高，Logo 跟着上移
  const logoFor = (cta: string | null) => {
    const text = signoffGeometry({ ...PORTRAIT, brandName: "NORDA", cta });
    return { text, logo: signoffLogoGeometry({ ...PORTRAIT, text }) };
  };
  const { text, logo: withCta } = logoFor("主页看更多");
  assert.ok(withCta.bottomY < text.plateTop && withCta.bottomY < logoFor(null).logo.bottomY);
  assert.equal(withCta.centreX, text.x);
  assert.ok(withCta.maxWidth <= 1080 * 0.45 && withCta.maxHeight <= 1080 * 0.1);

  const filter = buildSignoffLogoFilter({ inputIndex: 2, sourceLabel: "[vsign]", outputLabel: "[vsignlogo]", geometry: withCta, startSec: 12.8 });
  assert.match(filter, /^\[2:v:0\]scale=w=\d+:h=\d+:force_original_aspect_ratio=decrease/);
  assert.match(filter, /drawbox=x=0:y=0:w=iw:h=ih:color=white@0\.94:t=fill:replace=1\[signplate\]/, "整块白底板，透明底的 Logo 也垫上");
  assert.match(filter, /fade=t=in:st=12\.800:d=0\.250:alpha=1\[signlogo\]/);
  assert.match(filter, /\[vsign\]\[signlogo\]overlay=x=540-w\/2:y=\d+-h:enable='gte\(t,12\.800\)':eof_action=repeat\[vsignlogo\]$/);

  /// 滤镜串：Logo 叠在落款文字之后；没有 Logo 时与只有文字落款的滤镜串一致
  const base = {
    clips: [{ videoInput: 0, audioInput: 0, frames: 375, samples: 720_000 }],
    width: 1080,
    height: 1920,
    fps: "25",
    ass: null,
    signoffAss: { path: "/tmp/w/brand-signoff.ass", fontsDir: "/fonts" },
    audioPlanFilter: null,
    audioPlanOutput: null,
  };
  const textOnly = buildTimelineFilterGraph(base);
  const withLogo = buildTimelineFilterGraph({ ...base, signoffLogo: { inputIndex: 1, geometry: withCta, startSec: 12.8 } });
  assert.deepEqual(buildTimelineFilterGraph({ ...base, signoffLogo: null }), textOnly);
  assert.equal(withLogo.videoLabel, "[vsignlogo]");
  assert.ok(withLogo.filterComplex.startsWith(textOnly.filterComplex));

  /// 快照：勾了才有 logo 键；有没有 Logo 算一处改动
  const plain = mergeRestitchPatch(BASE, parseRestitchPatch({ signoff: { enabled: true, brandName: "NORDA" } }));
  assert.equal("logo" in plain.signoff!, false);
  const logo = mergeRestitchPatch(plain, parseRestitchPatch({ signoff: { enabled: true, brandName: "NORDA", logo: true } }));
  assert.equal(logo.signoff?.logo, true);
  assert.equal(restitchPatchIsNoop(plain, logo), false);

  /// 服务端取图：没开落款 / 没勾 Logo / 不知道主人 → 不查库直接不带
  const { resolveSignoffLogoUrl } = await import("@/lib/services/stitch-composer");
  assert.equal(await resolveSignoffLogoUrl(BASE, "user-1"), null);
  assert.equal(await resolveSignoffLogoUrl(plain, "user-1"), null);
  assert.equal(await resolveSignoffLogoUrl(logo, null), null);
  const composer = await readFile("src/lib/services/stitch-composer.ts", "utf8");
  /// 只取这家店自己的品牌（loadShopBrand 只认自己的工作区，不取全局包，见 shop-brand.test.ts）
  assert.match(composer, /\(await loadShopBrand\(ownerUserId\)\)\?\.logo\?\.url \?\? null/);
  const pipeline = await readFile("src/lib/media/stitch-pipeline.ts", "utf8");
  /// Logo 输入必须排在 BGM 之前（BGM 约定是最后一个输入）
  assert.ok(pipeline.indexOf("input.signoffLogoPath);") < pipeline.indexOf("bgmInputIndex: effects.bgmPath ? nextInput : undefined"));
});
