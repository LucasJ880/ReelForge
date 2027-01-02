import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { photoRoom, type PhotoSlot } from "../src/components/video-generation/use-product-photos";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { nextCreateStep } from "../src/lib/create/next-step";
import { customerVisibleFramePrompt } from "../src/lib/video-generation/storyboard-prompt-display";
import { count, openingFrame, renderCreatePage, renderMakeBar, renderScriptStep, renderWriteBar } from "./helpers/create-page";
import { oldStoryboardFrames } from "./helpers/old-storyboard-frames";

/**
 * 创作页对话框优先（2026-10-28 晚，上线审核 §3–§4，学 Runway / LibTV 工作台首屏）：
 * 一句轻标题 + 一张提示卡（素材 · 描述 · 帮我写 · 主按钮），规格芯片在卡下，口播 / 字幕 / 参考方式收进「更多设置」；
 * 故事板每帧可「查看提示词」，回应 CEO「同行把提示词给用户看」又不把写提示词的负担转给商家。
 *
 * 2027-01-01 创作页拆成一块一个组件：守的规矩没变，断言改成看渲染出来的页面，不再逐字比源码。
 * 2027-01-02 整页重做成三步：风格是表单上收着的一行，按钮在表单最后；「润色」之后的反悔写在描述框下面，不再是一条会消失的提示。
 */

const STUDIO = "src/components/video-generation/create-studio.tsx";
const DESCRIPTION = "src/components/video-generation/description-field.tsx";

function sliceFunction(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const end = source.indexOf("\n  }\n", start);
  return source.slice(start, end);
}

test("帮我写：只送素材 id 与商家已写的字；写好才替换描述，失败保留原字；照着商家的话改写之后能换回原来那段", async () => {
  const studio = await readFile(STUDIO, "utf8");
  const draft = sliceFunction(studio, "async function draftDescription()");
  assert.match(draft, /fetch\("\/api\/video-generation\/prompt-draft"/);
  assert.match(draft, /assetIds: content\.photos\.map\(\(photo\) => photo\.assetId \?\? photo\.id\)/);
  assert.match(draft, /hint: before\.trim\(\) \|\| null/);
  assert.doesNotMatch(draft, /url:|imageUrls/, "图片地址由服务端按属主解析，前端不送 URL");
  /// 描述只在写好了的时候被换，原来那段跟着记下；没写成只说一句，字不动
  assert.equal((draft.match(/form\.(?:write|rewrite)\(/g) ?? []).length, 1);
  assert.match(draft, /if \(payload\?\.description\) form\.rewrite\(payload\.description, before\);\s+else setFlash\(copy\.draftFailed\);/);
  /// 反悔留到商家再动一个字为止：不再是一条 20 秒就没、键盘走不到的提示
  const form = await readFile("src/components/video-generation/use-create-form.ts", "utf8");
  assert.match(form, /rewrite\(next: string, before: string\) \{\s+setPrompt\(next\);[\s\S]{0,80}?setOwnWords\(\(kept\) => kept \?\? \(before\.trim\(\) \? before : null\)\);/);
  assert.match(form, /function write\(next: string\) \{\s+setPrompt\(next\);\s+setOwnWords\(null\);/);
  assert.doesNotMatch(studio + form, /from "sonner"/);
  /// 写的过程中输入框锁住，「帮我写」留着焦点、再点没反应
  const field = await readFile(DESCRIPTION, "utf8");
  assert.match(field, /disabled=\{locked \|\| drafting\}/);
  assert.match(field, /busy=\{drafting\}/);
  assert.match(field, /data-testid="description-rewritten"[\s\S]*?onClick=\{onPutBack\}/);
  assert.deepEqual(
    nextCreateStep({
      busy: "description", photoCount: 1, uploading: false, description: "婴儿纱布口水巾，三条一包。", ownLines: "",
      signoff: { enabled: false, brandName: "", cta: "" }, lineBlocked: false, round: null,
    }),
    { kind: "wait", what: "description" },
  );
  assert.match(renderCreatePage("zh-CN"), /帮我写/);
  assert.match(renderCreatePage("zh-CN", { initial: { prompt: "口水巾", photos: [], options: DEFAULT_CREATE_OPTIONS } }), /帮我润色/);
});

test("主按钮只有一枚：没有脚本时在表单最后，有脚本时在最底下那一条里；哪一步都退得出去", async () => {
  const page = renderCreatePage("zh-CN");
  assert.equal(count(page, 'id="create-write-script"'), 1);
  const form = page.slice(page.indexOf('data-testid="create-form"'));
  assert.ok(form.indexOf('id="create-write-script"') > form.indexOf('data-testid="create-style"'), "按钮在表单最后");
  /// 有脚本时表单整个不在，下一步挪到最底下那一条
  const studio = await readFile(STUDIO, "utf8");
  assert.match(studio, /\{run\?\.director \? \(\s+<StepScript[\s\S]*?<MakeBar[\s\S]*?\) : opening \? \([\s\S]*?<StepForm/);
  assert.equal(count(renderMakeBar(), 'id="create-make-video"'), 1);
  /// 写脚本时进度旁边有「取消」；脚本出来之后有「改描述，重写脚本」，丢掉之前先问一句
  assert.match(renderWriteBar({ state: { kind: "writing", progress: "writing", since: 0, auto: false } }), /data-testid="cancel-writing"/);
  assert.equal(count(renderScriptStep(), 'data-testid="change-description"'), 1);
});

test("风格是表单上收着的一行，默认由 AI 导演定；收着的时候也保持挂载，选过的不丢", () => {
  const page = renderCreatePage("zh-CN");
  const row = page.slice(page.indexOf('data-testid="create-style"'));
  assert.match(row, /aria-expanded="false"/);
  assert.match(row, /data-testid="create-style-chosen">由 AI 导演定</);
  assert.match(row, /<div id="[^"]*-panel" hidden=""/);
  const first = row.match(/<input[^>]*type="radio"[^>]*>/u)?.[0] ?? "";
  assert.match(first, /value="auto"/);
  assert.match(first, /checked=""/);
  assert.doesNotMatch(page, /快速生成|高级生成/);
  /// 示例描述是真实商品的说法
  assert.match(page, /placeholder="婴儿纱布口水巾，三条一包。/);
  assert.doesNotMatch(page, /明亮浴室/);
});

test("拖进页面：只收文件、锁定时和脚本开着时不收；超过 6 张的不收，用不了的照片不占位子", async () => {
  const studio = await readFile(STUDIO, "utf8");
  /// 拖过来和放下都只管文件：把一段选中的字拖进描述框，照常落进去
  for (const handler of ["onDragOver", "onDrop"]) {
    const body = studio.slice(studio.indexOf(`${handler}={(event) => {`), studio.indexOf("event.preventDefault()", studio.indexOf(`${handler}={(event) => {`)));
    assert.match(body, /if \(!event\.dataTransfer\.types\.includes\("Files"\)\) return;/, handler);
  }
  assert.match(studio, /if \(!locked && run === null\) form\.photos\.add\(Array\.from\(event\.dataTransfer\.files\)\);/);
  assert.doesNotMatch(studio, /uploadReferenceAssets/);
  /// 2027-01-01：拖进来的和选的走同一条路——每张各自检查、各自上传，不是图片的在照片下面点名说（tests/product-photo.test.ts）
  const slot = (problem: PhotoSlot["problem"]): PhotoSlot => ({ key: "k", asset: null, previewUrl: null, fileName: "a.jpg", progress: 0, problem, slow: false, concern: null });
  assert.equal(photoRoom([]), 6);
  assert.equal(photoRoom(Array.from({ length: 6 }, () => slot(null))), 0);
  /// 网断了的那张等着重传，位子留着；HEIC 怎么传都用不了，位子腾给能用的
  assert.equal(photoRoom([...Array.from({ length: 5 }, () => slot(null)), slot("UPLOAD_FAILED")]), 0);
  assert.equal(photoRoom([...Array.from({ length: 5 }, () => slot(null)), slot("FILE_HEIC")]), 1);
});

test("查看提示词：原文照给，只去掉供应商模型名", async () => {
  assert.equal(
    customerVisibleFramePrompt("Create ONE photorealistic commercial storyboard keyframe with GPT Image 2: a single shot."),
    "Create ONE photorealistic commercial storyboard keyframe: a single shot.",
  );
  assert.equal(customerVisibleFramePrompt("Redraw it in GPT-Image-2.1 style"), "Redraw it in the image model style");
  const [frame] = oldStoryboardFrames({ prompt: "清晨地铁站，上班族拿出 NORDA 随行杯喝一口热咖啡。", productImageCount: 2 });
  assert.match(frame!.prompt, /Image 2/, "发给出图模型的原文本身带模型名（守住这条测试的前提）");
  const shown = customerVisibleFramePrompt(frame!.prompt);
  assert.doesNotMatch(shown, /Image 2|GPT/);
  assert.match(shown, /NORDA 随行杯/, "商家自己的话原样保留");

  const panel = renderScriptStep({ frames: [openingFrame({ prompt: frame!.prompt })] });
  assert.match(panel, /data-testid="frame-prompt"/);
  assert.match(panel, /NORDA 随行杯/);
  assert.doesNotMatch(panel, /Image 2/, "不直接渲染未清理的原文");
});

test("查看提示词：折叠的原文不带模型名；几帧用的是同一份就只列一遍，没有原文的不列", () => {
  const prompt = "Create ONE photorealistic commercial storyboard keyframe with GPT Image 2: a commuter sips from the NORDA tumbler.";
  const frames = [
    openingFrame({ id: "f1", ordinal: 0, prompt }),
    openingFrame({ id: "f2", ordinal: 1, prompt }),
  ];
  const zh = renderScriptStep({ frames });
  assert.equal(count(zh, 'data-testid="frame-prompt"'), 1);
  assert.match(zh, /看看发给 AI 的原文/);
  assert.match(zh, /只供参考。/);
  assert.equal(count(zh, "a commuter sips from the NORDA tumbler"), 1);
  assert.doesNotMatch(zh, /Image 2/);
  /// 英文原来写「View prompt」：prompt 是行话，三语上线时英法两版都改说「发给 AI 的那段文字」
  const en = renderScriptStep({ frames }, { locale: "en-US" });
  assert.match(en, /See the text sent to the AI/);
  assert.doesNotMatch(en, /发给 AI 的原文/);
  const fr = renderScriptStep({ frames }, { locale: "fr-CA" });
  assert.match(fr, /Voir le texte envoyé à l(?:'|&#x27;)IA/);
  assert.doesNotMatch(fr, /发给 AI 的原文|See the text/);
  assert.equal(count(renderScriptStep({ frames: [openingFrame({ prompt: "" })] }), 'data-testid="frame-prompt"'), 0);
});
