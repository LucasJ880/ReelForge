import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { photoRoom, type PhotoSlot } from "../src/components/video-generation/use-product-photos";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { nextCreateStep } from "../src/lib/create/next-step";
import { buildStoryboardFramePlans } from "../src/lib/video-generation/storyboard-service";
import { customerVisibleFramePrompt } from "../src/lib/video-generation/storyboard-prompt-display";
import { count, openingFrame, renderActionBar, renderCreatePage, renderStoryboardPanel } from "./helpers/create-page";

/**
 * 创作页对话框优先（2026-10-28 晚，上线审核 §3–§4，学 Runway / LibTV 工作台首屏）：
 * 一句轻标题 + 一张提示卡（素材 · 描述 · 帮我写 · 主按钮），规格芯片在卡下，口播 / 字幕 / 参考方式收进「更多设置」；
 * 故事板每帧可「查看提示词」，回应 CEO「同行把提示词给用户看」又不把写提示词的负担转给商家。
 *
 * 2027-01-01 创作页拆成一块一个组件：守的规矩没变，断言改成看渲染出来的页面，不再逐字比源码。
 */

const STUDIO = "src/components/video-generation/streamlined-video-studio.tsx";
const DESCRIPTION = "src/components/video-generation/description-field.tsx";

function sliceFunction(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const end = source.indexOf("\n  }\n", start);
  return source.slice(start, end);
}

test("帮我写：只送素材 id 与商家已写的字；写好才替换描述，失败保留原字，润色能撤销", async () => {
  const studio = await readFile(STUDIO, "utf8");
  const draft = sliceFunction(studio, "async function draftDescription()");
  assert.match(draft, /fetch\("\/api\/video-generation\/prompt-draft"/);
  assert.match(draft, /assetIds: photoIds\(content\.photos\)\.slice\(0, 6\)/);
  assert.match(draft, /hint: hint \|\| null/);
  assert.doesNotMatch(draft, /url:|imageUrls/, "图片地址由服务端按属主解析，前端不送 URL");
  /// 描述只在两处被换：写好了换上新的；商家点「撤销」放回原来的（2027-01-01 加：以前润色坏了找不回自己的字）
  assert.equal((draft.match(/form\.write\(/g) ?? []).length, 2);
  assert.match(draft, /if \(payload\?\.description\) \{\s*form\.write\(payload\.description\);/);
  assert.match(draft, /undoable\(copy\.undo, \(\) => form\.write\(before\)\)/);
  /// 写的过程中输入框与主按钮都锁住
  const field = await readFile(DESCRIPTION, "utf8");
  assert.equal((field.match(/disabled=\{locked \|\| drafting\}/g) ?? []).length, 2, "输入框和「帮我写」");
  assert.deepEqual(
    nextCreateStep({
      busy: "description", photoCount: 1, uploading: false, description: "婴儿纱布口水巾，三条一包。",
      signoff: { enabled: false, brandName: "", cta: "" }, lineBlocked: false, round: null,
    }),
    { kind: "wait", what: "description" },
  );
  assert.match(renderCreatePage("zh-CN"), /帮我写/);
  assert.match(renderCreatePage("zh-CN", { initial: { prompt: "口水巾", photos: [], options: DEFAULT_CREATE_OPTIONS } }), /帮我润色/);
});

test("主按钮只有一枚：没有故事板时在提示卡里，有故事板时在故事板下的贴底操作条里", async () => {
  const page = renderCreatePage("zh-CN");
  assert.equal(count(page, 'id="platform-primary-generate"'), 1);
  const card = page.slice(page.indexOf('data-testid="streamlined-video-prompt"'), page.indexOf('aria-controls="streamlined-more-settings"'));
  assert.match(card, /id="platform-primary-generate"/, "按钮在提示卡里，不在「更多设置」下面");
  /// 有故事板时那张卡整个不在，同一条按钮挪到故事板下面
  const studio = await readFile(STUDIO, "utf8");
  assert.equal((studio.match(/\{actionBar\}/g) ?? []).length, 2);
  const storyboardSection = studio.slice(studio.indexOf("<div id={ROUND_ID}"));
  assert.match(storyboardSection, /sticky bottom-20 z-10[\s\S]*?\{notices\}[\s\S]*?\{actionBar\}/);
  /// 每一轮都能退出：写脚本时按钮下面有「取消」，故事板出来之后面板下面有「放弃这份脚本」
  /// （原来同一件事有「取消这一轮」「修改创作方向」两枚按钮，2027-01-01 合成一枚，放弃前先问一句）
  assert.match(renderActionBar({ step: { kind: "wait", what: "storyboard" } }), /data-testid="cancel-storyboard-create"/);
  assert.equal(count(renderStoryboardPanel({}), 'data-testid="discard-round"'), 1);
});

test("模板在「更多设置」里、默认自动匹配；更多设置收起时也保持挂载，填过的不丢", () => {
  const page = renderCreatePage("zh-CN");
  assert.match(page, /aria-expanded="false"[^>]*aria-controls="streamlined-more-settings"|aria-controls="streamlined-more-settings"[^>]*aria-expanded="false"/);
  assert.match(page, /id="streamlined-more-settings" hidden=""/);
  /// 2027-01-01：模板从卡下的芯片挪进「更多设置」——默认的「自动匹配」就够好，不占手机首屏
  const more = page.slice(page.indexOf('id="streamlined-more-settings"'));
  assert.match(more, /data-testid="streamlined-generation-mode"/);
  assert.match(more, /<option value="auto" selected="">自动匹配（推荐）<\/option>/);
  assert.doesNotMatch(page, /快速生成|高级生成/);
  /// 示例描述换成真实商品的说法（原来是浴室 UGC 的长句）
  assert.match(page, /placeholder="例：婴儿纱布口水巾，三条一包。/);
  assert.doesNotMatch(page, /明亮浴室/);
});

test("拖进提示卡：只收文件、锁定时不收；超过 9 张的不收，用不了的照片不占位子", async () => {
  const studio = await readFile(STUDIO, "utf8");
  /// 拖过来和放下都只管文件：把一段选中的字拖进描述框，照常落进去
  for (const handler of ["onDragOver", "onDrop"]) {
    const body = studio.slice(studio.indexOf(`${handler}={(event) => {`), studio.indexOf("event.preventDefault()", studio.indexOf(`${handler}={(event) => {`)));
    assert.match(body, /if \(!event\.dataTransfer\.types\.includes\("Files"\)\) return;/, handler);
  }
  assert.match(studio, /if \(!locked\) form\.photos\.add\(Array\.from\(event\.dataTransfer\.files\)\);/);
  assert.doesNotMatch(studio, /uploadReferenceAssets/);
  /// 2027-01-01：拖进来的和选的走同一条路——每张各自检查、各自上传，不是图片的在照片下面点名说（tests/product-photo.test.ts）
  const slot = (problem: PhotoSlot["problem"]): PhotoSlot => ({ key: "k", asset: null, previewUrl: null, fileName: "a.jpg", progress: 0, problem });
  assert.equal(photoRoom([]), 9);
  assert.equal(photoRoom(Array.from({ length: 9 }, () => slot(null))), 0);
  /// 网断了的那张等着重传，位子留着；HEIC 怎么传都用不了，位子腾给能用的
  assert.equal(photoRoom([...Array.from({ length: 8 }, () => slot(null)), slot("UPLOAD_FAILED")]), 0);
  assert.equal(photoRoom([...Array.from({ length: 8 }, () => slot(null)), slot("FILE_HEIC")]), 1);
});

test("查看提示词：原文照给，只去掉供应商模型名", async () => {
  assert.equal(
    customerVisibleFramePrompt("Create ONE photorealistic commercial storyboard keyframe with GPT Image 2: a single shot."),
    "Create ONE photorealistic commercial storyboard keyframe: a single shot.",
  );
  assert.equal(customerVisibleFramePrompt("Redraw it in GPT-Image-2.1 style"), "Redraw it in the image model style");
  const [frame] = buildStoryboardFramePlans({
    prompt: "清晨地铁站，上班族拿出 NORDA 随行杯喝一口热咖啡。",
    durationSec: 15,
    aspectRatio: "9:16",
    productImageCount: 2,
  });
  assert.match(frame!.prompt, /Image 2/, "发给出图模型的原文本身带模型名（守住这条测试的前提）");
  const shown = customerVisibleFramePrompt(frame!.prompt);
  assert.doesNotMatch(shown, /Image 2|GPT/);
  assert.match(shown, /NORDA 随行杯/, "商家自己的话原样保留");

  const panel = renderStoryboardPanel({ frames: [openingFrame({ prompt: frame!.prompt })] });
  assert.match(panel, /data-testid="storyboard-frame-prompt"/);
  assert.match(panel, /NORDA 随行杯/);
  assert.doesNotMatch(panel, /Image 2/, "不直接渲染未清理的原文");
});

test("查看提示词：折叠的原文不带模型名；几帧用的是同一份就只列一遍，没有原文的不列", () => {
  const prompt = "Create ONE photorealistic commercial storyboard keyframe with GPT Image 2: a commuter sips from the NORDA tumbler.";
  const frames = [
    openingFrame({ id: "f1", ordinal: 0, prompt }),
    openingFrame({ id: "f2", ordinal: 1, prompt }),
    openingFrame({ id: "f3", ordinal: 2, prompt: "", status: "QUEUED", imageUrl: null }),
  ];
  const zh = renderStoryboardPanel({ director: null, openingCandidates: undefined, frames });
  assert.equal(count(zh, 'data-testid="storyboard-frame-prompt"'), 1);
  assert.match(zh, /查看提示词/);
  assert.match(zh, /只供参考，不用改/);
  assert.equal(count(zh, "a commuter sips from the NORDA tumbler"), 1);
  assert.doesNotMatch(zh, /Image 2/);
  /// 英文原来写「View prompt」：prompt 是行话，三语上线时英法两版都改说「发给 AI 的那段文字」
  const en = renderStoryboardPanel({ director: null, openingCandidates: undefined, frames }, { locale: "en-US" });
  assert.match(en, /See the text sent to the AI/);
  assert.doesNotMatch(en, /查看提示词/);
  const fr = renderStoryboardPanel({ director: null, openingCandidates: undefined, frames }, { locale: "fr-CA" });
  assert.match(fr, /Voir le texte envoyé à l(?:'|&#x27;)IA/);
  assert.doesNotMatch(fr, /查看提示词|See the text/);
  assert.equal(count(renderStoryboardPanel({ frames: [openingFrame({ prompt: "" })] }), 'data-testid="storyboard-frame-prompt"'), 0);
});
