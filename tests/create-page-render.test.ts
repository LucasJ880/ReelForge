import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scriptKeepsUntil, usedUpText } from "../src/components/video-generation/create-notices";
import { LOCALES, type Locale } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { plural } from "../src/i18n/format";
import { DEFAULT_CREATE_OPTIONS, type CreateOptions } from "../src/lib/create/create-draft";
import { noticeFromError, noticeFromPayload } from "../src/lib/create/create-notice";
import { RequestRefused } from "../src/lib/create/round-request";
import { spokenLineProblem, typedSpokenLine } from "../src/lib/create/spoken-line";
import { DIRECTOR_STYLE_GROUPS, DIRECTOR_STYLES, directorStyleText } from "../src/lib/video-generation/director-line-policy";
import {
  count,
  createPageSource,
  openingFrame,
  PHOTO,
  renderCreatePage,
  renderMakeBar,
  renderScriptStep,
  renderWriteBar,
  SCRIPT,
  tagOf,
  textOf,
} from "./helpers/create-page";

/**
 * 新建视频这一页的规矩（2027-01-02 重做）：照着「手机上一只拇指、第一次用」的店主来。
 * 三步一直看得见；一屏一颗实心按钮，永远写着按下去真会发生的事；不让人走到一颗会拒绝他的按钮跟前。
 * 都看渲染出来的页面；点下去会发生什么，由 src/lib/create/ 的纯函数测试守。
 */

const DESCRIPTION = "Muslin baby bibs, three in a pack.";
const filled = (options: Partial<CreateOptions> = {}, prompt = DESCRIPTION) => ({
  initial: { prompt, photos: [PHOTO], options: { ...DEFAULT_CREATE_OPTIONS, ...options } },
});
const PRODUCT = { id: "product:1", href: "/app/create?product=1", title: "Bibs", thumbnailUrl: PHOTO.url };
const USED_UP = { kind: "videos", limit: 3, newOn: "2027-02-01T00:00:00.000Z" } as const;

/** 按出现的先后排好，缺一个就报哪一个不在。 */
function assertInOrder(html: string, marks: readonly string[], message: string) {
  let last = -1;
  for (const mark of marks) {
    const at = html.indexOf(mark);
    assert.ok(at >= 0, `${message}：缺 ${mark}`);
    assert.ok(at > last, `${message}：${mark} 排早了`);
    last = at;
  }
}

test("三步从第一次打开就在标题下面，名字和按钮对得上；标题就是菜单上那个词", () => {
  const names: Record<Locale, string[]> = {
    "en-US": ["New video", "Photos and description", "Script and opening frame", "Make the video", "Write the script"],
    "fr-CA": ["Nouvelle vidéo", "Photos et description", "Scénario et image d’ouverture", "Créer la vidéo", "Écrire le scénario"],
    "zh-CN": ["新建视频", "照片和描述", "脚本和开场画面", "生成视频", "写脚本"],
  };
  for (const locale of LOCALES) {
    const html = renderCreatePage(locale);
    assertInOrder(html, names[locale].map((name) => `>${name}<`), locale);
    const steps = html.slice(html.indexOf('data-testid="create-steps"'), html.indexOf("</ol>"));
    assert.equal(count(steps, "<li"), 3);
    assert.equal(count(steps, 'aria-current="step"'), 1);
  }
  /// 五步流程条、新手弹窗、提示条、页面底下那排读数（成片率！）都不在了
  assert.doesNotMatch(createPageSource(), /flowSteps|FirstRunOnboarding|guide=open|successRate|CreateReadings|GuideStrip/);
});

test("第一步的顺序：（回头客）从一件商品开始 → 照片 → 描述 → 一行三个选择 → 风格 → 按钮；没有第四个下拉", () => {
  const html = renderCreatePage("en-US", { products: [PRODUCT] });
  assertInOrder(
    html,
    ['data-testid="create-product-row"', 'data-testid="create-photos"', 'id="create-description"', 'data-testid="create-choices"', 'data-testid="create-style"', 'id="create-write-script"'],
    "空表单",
  );
  const choices = html.slice(html.indexOf('data-testid="create-choices"'), html.indexOf('data-testid="create-style"'));
  assert.equal(count(choices, "<select"), 3, "口播语言、时长、画幅");
  assert.doesNotMatch(html, /post-target|Douyin/, "「发到哪里」不在这一步问，英语界面里根本不问");
  /// 表单里有东西了，商品那一行就让开
  assert.doesNotMatch(renderCreatePage("en-US", { ...filled(), products: [PRODUCT] }), /create-product-row/);
  assert.match(textOf(html), /Choose the language your customers speak\./);
  assert.match(textOf(renderCreatePage("zh-CN")), /选你客人说的语言。描述用中文写就行，片子照样能说英语或法语。/);
});

test("放照片的地方：空着时是一整块能点的纸，写着最多 6 张；下面一句照片拿去做什么，带隐私政策的链接", () => {
  const html = renderCreatePage("en-US");
  const add = tagOf(html, 'id="create-add-photos"');
  assert.match(add, /min-h-44/);
  assert.match(textOf(html), /Up to 6\. Front, side and a close-up work best\. One product per video\./);
  assert.match(html, /Your photos are only used to make your videos\.[^<]*<a[^>]*href="\/privacy"/);
  assert.match(tagOf(html, 'type="file"'), /accept="image\/png,image\/jpeg,image\/webp"/);
  /// 旧草稿、存了更多图的商品照样带进来，如实说只用前 6 张
  const many = renderCreatePage("en-US", { initial: { prompt: DESCRIPTION, photos: Array.from({ length: 8 }, (_, index) => ({ ...PHOTO, id: `p${index}` })), options: DEFAULT_CREATE_OPTIONS } });
  assert.equal(count(many, /alt="Product photo \d of 8"/), 8);
  assert.match(textOf(many), /The first 6 photos are used\./);
  assert.doesNotMatch(many, /id="create-add-photos"/, "满了就不摆「再加几张」");
});

test("风格：平时是收着的一行，写着现在用的是哪种；里面五组风格各带一句话，再加怎么开头", () => {
  for (const locale of LOCALES) {
    const html = renderCreatePage(locale, filled({ styleTemplateId: DIRECTOR_STYLES[0]!.id, openingAngle: "contrast" }));
    const row = html.slice(html.indexOf('data-testid="create-style"'));
    assert.match(row, new RegExp(`data-testid="create-style-chosen">${directorStyleText(DIRECTOR_STYLES[0]!, locale).name} · `));
    assert.match(tagOf(row, "aria-expanded"), /aria-expanded="false"/);
    for (const group of DIRECTOR_STYLE_GROUPS) assert.ok(row.includes(`>${group.name[locale]}</legend>`), `${locale} ${group.id}`);
    assert.equal(count(row, 'type="radio"'), DIRECTOR_STYLES.length + 1 + 5, "每种风格、自动，再加四种开头和自动");
    for (const style of DIRECTOR_STYLES) assert.ok(textOf(row).includes(textOf(directorStyleText(style, locale).hint)), `${locale} ${style.id}`);
  }
  /// 「先看前后对比」在页面上多说一句不比什么；交给写手的那句不动（旧描述靠它认）
  assert.match(textOf(renderCreatePage("en-US")), /For beauty and health products we never compare a face or body before and after\./);
  assert.match(textOf(renderCreatePage("zh-CN")), /美妆、健康类商品不拿脸和身体做用前用后的对比。/);
});

test("一屏只有一颗实心按钮：空表单、填好的、脚本打开的都一样", () => {
  const solid = (html: string) => count(html, /<button[^>]*class="[^"]*bg-primary text-primary-foreground/);
  for (const locale of LOCALES) {
    assert.equal(solid(renderCreatePage(locale, { products: [PRODUCT] })), 1, locale);
    assert.equal(solid(renderCreatePage(locale, filled({ signoffEnabled: true }))), 1, locale);
    assert.equal(solid(renderScriptStep({}, { locale, children: null }) + renderMakeBar({ locale })), 1, locale);
  }
  /// 画面还在画：没有可按的，底下那条只有一句话；画好了，同一个位置上是「挑一张开场画面」，带她到那两张画面上
  const drawing = renderMakeBar({ step: { kind: "look", what: "drawing" }, frames: { ready: 1, total: 2 }, chosenUrl: null });
  assert.equal(count(drawing, "<button"), 0);
  assert.match(textOf(drawing), /开场画面：画好了 1 \/ 2 张/);
  const choose = renderMakeBar({ step: { kind: "look", what: "choose" }, frames: { ready: 2, total: 2 }, chosenUrl: null });
  assert.equal(solid(choose), 1);
  assert.match(choose, /id="create-make-video"[^>]*>挑一张开场画面</);
  assert.match(readFileSync("src/components/video-generation/create-studio.tsx", "utf8"), /case "look":\s+return reveal\(framePickId\(run\?\.frames\.find\(frameDone\)\?\.ordinal \?\? 0\), \{ focus: true, block: "center" \}\);/);
});

/** 页面上没有名字的控件、指不到东西的标签和说明、重复的 id。 */
function accessibilityFaults(html: string): string[] {
  const faults: string[] = [];
  const attribute = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`, "u"))?.[1];
  const ids = [...html.matchAll(/ id="([^"]+)"/gu)].map((match) => match[1]!);
  for (const id of new Set(ids)) if (ids.filter((entry) => entry === id).length > 1) faults.push(`重复的 id ${id}`);
  const labelled = new Set<string | undefined>([...html.matchAll(/<label[^>]* for="([^"]+)"/gu)].map((match) => match[1]));
  /// 包在 <label> 里面的控件，名字就是那个 label 里的字
  const wrapped = new Set([...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gu)].flatMap(([, inner]) => (textOf(inner!) ? inner!.match(/<(?:input|select|textarea)\b[^>]*>/gu) ?? [] : [])));
  for (const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/gu)) {
    if (attribute(tag, "aria-hidden") === "true") continue;
    if (!labelled.has(attribute(tag, "id")) && !wrapped.has(tag) && !attribute(tag, "aria-label")) faults.push(`没有名字 ${tag.slice(0, 120)}`);
  }
  for (const [button, attributes, inner] of html.matchAll(/<(?:button|a)\b([^>]*)>([\s\S]*?)<\/(?:button|a)>/gu)) {
    if (!textOf(inner!) && !attribute(attributes!, "aria-label")) faults.push(`没有名字 ${button.slice(0, 120)}`);
  }
  for (const [, name, value] of html.matchAll(/ (for|aria-describedby|aria-labelledby|aria-controls)="([^"]+)"/gu)) {
    for (const id of value!.split(" ")) if (!ids.includes(id)) faults.push(`${name} 指到不存在的 ${id}`);
  }
  return faults;
}

test("读屏和键盘：每个控件都有名字，标签和说明都指得到东西，id 不重复；每一块都有标题", () => {
  assert.equal(accessibilityFaults('<label for="gone">x</label><input id="a" type="text"><button id="a"><svg></svg></button>').length, 4, "查得出毛病");
  for (const locale of LOCALES) {
    const pages = {
      空表单: renderCreatePage(locale, { products: [PRODUCT], usedUp: USED_UP }),
      填好的: renderCreatePage(locale, filled({ voiceoverScript: "x", signoffEnabled: true })),
      脚本: renderScriptStep({}, { locale, children: null, round: { lines: { drafts: { "1-0": "" }, notes: { "1-0": { error: "没存上" } }, type: () => undefined, commit: async () => true, revert: () => undefined } } })
        + renderMakeBar({ locale }),
      写脚本: renderWriteBar({ locale, state: { kind: "writing", progress: "writing", since: 0, auto: false } }),
      等照片: renderWriteBar({ locale, state: { kind: "photos", done: 1, total: 2, since: 0 } }),
    };
    for (const [name, html] of Object.entries(pages)) assert.deepEqual(accessibilityFaults(html), [], `${locale} ${name}`);
  }
  const script = renderScriptStep();
  assert.equal(count(script, "<h2"), 3, "脚本、开场画面、画面上加什么");
  assert.equal(count(renderCreatePage("en-US"), 'role="status"'), 1, "整页只有一处替读屏念进展");
});

test("能打字的格子都跟着全站的尺寸规矩走（手机上 16px、44px 高），键盘走到哪一格都看得见（高对比模式也是）", () => {
  const html = renderCreatePage("en-US", filled({ voiceoverScript: "x" })) + renderScriptStep({}, { content: { prompt: "x", photos: [], options: { ...DEFAULT_CREATE_OPTIONS, signoffEnabled: true }, spokenLanguage: "zh-CN" } });
  const fields = [...html.matchAll(/<(?:input[^>]*type="text"|select|textarea)\b[^>]*>/gu)].map(([tag]) => tag);
  assert.ok(fields.length >= 9, `只找到 ${fields.length} 个`);
  for (const field of fields) {
    /// 台词那一格是脚本上的大字，别的都是正文的字号
    assert.match(field, /(?:^|[" ])text-(?:body|subhead)[" ]/, field.slice(0, 120));
    /// 焦点用 outline 画：box-shadow 画的圈在 Windows 高对比模式下会消失
    assert.match(field, /focus-visible:outline-2 [^"]*focus-visible:outline-ring/, field.slice(0, 120));
    assert.doesNotMatch(field, /outline-none/, field.slice(0, 120));
  }
});

test("英文界面里没有中文：只剩商家自己的内容", () => {
  const english = { ...SCRIPT, spokenLanguage: "en-CA" as const, shots: SCRIPT.shots.map((shot) => ({ ...shot, note: shot.action, line: null, lines: shot.lines.map((line) => ({ ...line, text: "One touch and you're hooked!" })) })) };
  const content = { prompt: DESCRIPTION, photos: [PHOTO], options: { ...DEFAULT_CREATE_OPTIONS, signoffEnabled: true }, spokenLanguage: "en-CA" as const };
  const screens = [
    renderCreatePage("en-US", { products: [PRODUCT], usedUp: USED_UP, waitingScripts: [{ id: "run-9", title: "Alder shelf" }] }),
    renderCreatePage("en-US", filled({ signoffEnabled: true, voiceoverScript: "x" })),
    ...(["GENERATING", "FAILED", "AWAITING_APPROVAL", "APPROVED"] as const).map((status) =>
      renderScriptStep(
        { status, director: english, frames: [openingFrame(), openingFrame({ id: "f1", ordinal: 1, status: "FAILED", imageUrl: null, errorCode: "FRAME_FAILED" })] },
        { locale: "en-US", content, round: { lines: { drafts: { "1-0": "One touch" }, notes: {}, type: () => undefined, commit: async () => true, revert: () => undefined } } },
      )),
    renderMakeBar({ locale: "en-US", carries: "Captions" }),
    renderMakeBar({ locale: "en-US", carries: "Captions", usedUp: usedUpText(USED_UP, "en-US") }),
    renderWriteBar({ locale: "en-US", state: { kind: "writing", progress: "lost", since: 0, auto: true } }),
  ];
  for (const html of screens) assert.deepEqual(html.match(/\p{Script=Han}+/gu), null);
});

test("没成的事：一句人话加一个用得上的去处，绝不把接口里给人看的那句原样摆出来", () => {
  const refused = (status: number, payload: Record<string, unknown>) => noticeFromError(new RequestRefused(status, payload), "en-US", "Not done.");
  assert.deepEqual(refused(503, { code: "DIRECTOR_SCRIPT_FAILED", error: "AI 这次没能写出镜头脚本" }), {
    text: CUSTOMER_ERROR_COPY["en-US"].DIRECTOR_SCRIPT_FAILED,
    help: null,
  });
  assert.equal(refused(401, { code: "AUTH_REQUIRED" }).help, "sign_in");
  assert.equal(refused(429, { code: "STORYBOARD_LIMIT_REACHED" }).help, "plan");
  /// 试用账号合起来的当日上限和这家店用了多少无关：只给「联系我们」
  assert.equal(refused(429, { code: "TRIAL_DAILY_LIMIT" }).help, "contact");
  assert.equal(refused(429, { code: "TRIAL_ACCOUNT_DAILY_LIMIT" }).help, "contact");
  assert.equal(refused(409, { code: "INVALID_STATE", reason: "STORYBOARD_ALREADY_USED" }).help, "library");
  assert.equal(refused(500, { code: "INTERNAL_ERROR" }).help, "contact");
  /// 提交出片的失败还带着服务端给的下一步
  assert.equal(noticeFromPayload({ code: "PROVIDER_ERROR", action: "contact_support" }, "en-US", "x").help, "contact");
  /// 认不出的码用这一步自己的话；网断了不说 Failed to fetch
  assert.deepEqual(refused(418, { code: "TEAPOT", error: "茶壶" }), { text: "Not done.", help: null });
  assert.match(noticeFromError(new TypeError("Failed to fetch"), "en-US", "x").text, /connection dropped/);
  /// 整个创作页没有一处直接显示接口的原话
  assert.doesNotMatch(createPageSource(), /(?:payload|body|data|json)\??\.(?:error|message)\b/);
});

test("台词就是输入框：每一句一直能改，先写明放得下多少；换行和直双引号当场换掉；定了画面就不能再改", () => {
  const html = renderScriptStep();
  const line = tagOf(html, 'data-testid="script-line"');
  assert.match(line, /<textarea/);
  assert.match(line, /id="create-line-1-0"/);
  assert.match(html, /<label for="create-line-1-0"[^>]*>第 1 个镜头的台词<\/label>/);
  assert.match(textOf(html), /最多 \d+ 个字/, "没打字之前就看得到这一镜放得下多少");
  assert.doesNotMatch(html, /改台词<\/button>|data-testid="line-editor"/, "没有一句一颗的「改台词」");
  assert.match(textOf(html), /把毯子抖开/, "每个镜头拍什么用小字写着");
  assert.match(textOf(html), /这个镜头没有台词。/);

  /// 打着字：说不说得完当场说，字数写在旁边；只在结论变了的时候念
  const typing = (draft: string) => renderScriptStep({}, { round: { lines: { drafts: { "1-0": draft }, notes: {}, type: () => undefined, commit: async () => true, revert: () => undefined } } });
  assert.match(typing("摸一下"), /data-testid="line-verdict" data-fit="ok"/);
  const long = typing("字".repeat(40));
  assert.match(long, /data-testid="line-verdict" data-fit="too_long"[^>]*>这个镜头里说不完，还没存。</);
  assert.match(tagOf(long, 'data-testid="script-line"'), /aria-invalid="true"/);
  assert.match(long, /<p aria-live="polite" class="sr-only">这个镜头里说不完，还没存。<\/p>/);
  assert.doesNotMatch(long.slice(long.indexOf('aria-live="polite"')).slice(0, 120), /\d/, "念出来的那句不带一直在变的字数");
  assert.match(typing(""), /data-fit="empty"/);
  assert.match(textOf(typing("只要 199 元，今天下单再减 20 元，明天恢复 219 元")), /价钱按念出来的字数算。/);
  assert.match(renderScriptStep({}, { round: { lines: { drafts: {}, notes: { "1-0": "saved" }, type: () => undefined, commit: async () => true, revert: () => undefined } } }), /data-testid="line-saved"/);

  assert.equal(typedSpokenLine('第一行\n第二行 "引号"'), "第一行 第二行 '引号'");
  assert.equal(spokenLineProblem("。！", "zh-CN", 2), "empty");
  assert.equal(spokenLineProblem("字".repeat(40), "zh-CN", 2), "too_long");
  assert.equal(spokenLineProblem("摸一下", "zh-CN", 2), null);

  const approved = renderScriptStep({ status: "APPROVED", canEditLines: false, openingCandidates: 1, frames: [openingFrame()] });
  assert.doesNotMatch(approved, /data-testid="script-line"/);
  assert.match(textOf(approved), /摸一下就回不去！/);
  /// 法语的台词按魁北克的习惯排标点，和成片字幕上一样
  const french = { ...SCRIPT, spokenLanguage: "fr-CA" as const, shots: [{ ...SCRIPT.shots[0]!, lines: [{ line: 0, text: "Le prix: 9 $", seconds: 2 }] }] };
  assert.match(renderScriptStep({ director: french }), />Le prix\u00a0: 9\u00a0\$<\/textarea>/);
});

test("按钮和它旁边那句话：每一步写的都是按下去真会发生的事，最后那颗在哪条路上都叫同一个名字", () => {
  assert.match(textOf(renderWriteBar({ locale: "en-US" })), /^Write the script This step doesn’t use up a video\. It takes one to three minutes\.$/);
  /// 照片还在传时按了：记着，传完自己开始；旁边有「取消」
  const waiting = renderWriteBar({ locale: "en-US", state: { kind: "photos", done: 1, total: 2, since: 0 } });
  assert.match(textOf(waiting), /Starts when your photos are in \(1 of 2\) Cancel/);
  /// 写脚本时：一行进度、走着的钟、可以离开、取消。不再说「请别关这一页」
  for (const locale of LOCALES) {
    const writing = renderWriteBar({ locale, state: { kind: "writing", progress: "writing", since: 0, auto: false } });
    assert.match(writing, /data-testid="cancel-writing"/);
    assert.match(writing, /\d+:\d\d/);
  }
  assert.match(textOf(renderWriteBar({ locale: "en-US", state: { kind: "writing", progress: "writing", since: 0, auto: false } })), /You can leave\. Once it is written, the script will be here and in your library\./);
  assert.doesNotMatch(createPageSource(), /keep this page open|Gardez cette page ouverte|别关这一页/i);

  const make: Record<Locale, string> = { "en-US": "Make the video", "fr-CA": "Créer la vidéo", "zh-CN": "用这一张，生成视频" };
  for (const locale of LOCALES) {
    for (const step of [{ kind: "film", frameId: "f0" }, { kind: "submit" }, { kind: "missing", item: "signoff_brand" }] as const) {
      assert.match(renderMakeBar({ locale, step }), new RegExp(`id="create-make-video"[^>]*>${make[locale]}<`), `${locale} ${step.kind}`);
    }
  }
  const bar = textOf(renderMakeBar({ locale: "en-US", carries: "Captions · end card: Kiln & Clay", usage: { used: 1, limit: 3 } }));
  assert.match(bar, /Captions · end card: Kiln & Clay Uses 1 of your 3 videos this month; 1 left after this\. A failed or cancelled one doesn’t count\./);
  assert.match(tagOf(renderMakeBar(), 'data-testid="make-bar"'), /data-page-bar/, "壳层靠这个记号让出手机底部那排导航");
});

test("这个月的条数用完了：一进来就在最上面说哪天有新的、脚本还能备着；最后那颗按钮的位置上是同一句话，不是一颗会拒绝人的按钮", () => {
  const texts: Record<Locale, RegExp> = {
    "en-US": /You’ve used your 3 videos for this month\. On February 1 you get 3 more\. Your finished videos stay in your library\./,
    "fr-CA": /Vous avez utilisé vos 3\u00a0vidéos du mois\. Le 1 février, vous en aurez 3 de plus\./,
    "zh-CN": /这个月的 3 条用完了，2月1日会有新的 3 条。/,
  };
  for (const locale of LOCALES) {
    const sentence = usedUpText(USED_UP, locale);
    assert.match(sentence, texts[locale], locale);
    const page = renderCreatePage(locale, { ...filled(), usedUp: USED_UP });
    assertInOrder(page, ['data-testid="used-up-notice"', 'data-testid="create-photos"'], locale);
    assert.ok(textOf(page).includes(textOf(sentence)), locale);
    /// 写脚本照样能点：旁边那句话改成「现在可以先备好」
    assert.match(page, /id="create-write-script"/);
    const bar = renderMakeBar({ locale, usedUp: sentence });
    assert.doesNotMatch(bar, /id="create-make-video"/, locale);
    assert.ok(textOf(bar).includes(textOf(sentence)), locale);
    assert.doesNotMatch(bar, /data-testid="cost-line"/, "不再说「用掉 1 条」");
    /// 脚本开着时手机底部那排导航是收起来的：这一条上留一条去成品库的路
    assert.match(tagOf(bar, 'data-testid="make-bar-used-up"') + bar.slice(bar.indexOf('data-testid="make-bar-used-up"')), /<a [^>]*href="\/app\/library"/, locale);
  }
  assert.match(textOf(renderMakeBar({ locale: "en-US", usedUp: usedUpText(USED_UP, "en-US") })), /stay in your library\. Open your library$/);
  /// 还没挑画面时就说：不先叫她去挑一张，挑完才说这个月没有了
  const choosing = renderMakeBar({ locale: "en-US", usedUp: usedUpText(USED_UP, "en-US"), step: { kind: "look", what: "choose" }, chosenUrl: null });
  assert.doesNotMatch(choosing, /id="create-make-video"/);
  assert.match(textOf(choosing), /^Opening frames: 2 of 2 ready You’ve used your 3 videos for this month\..*Open your library$/);
  assert.doesNotMatch(renderMakeBar({ locale: "en-US" }), /href="\/app\/library"/);
});

test("劝她「现在先把脚本备好」只在备了留得到那天的时候：脚本留 14 天，新的条数两周以内来才说；脚本也用完了不说", () => {
  const day = 86_400_000;
  const newOn = (days: number) => new Date(Date.now() + days * day).toISOString();
  const prepare: Record<Locale, RegExp> = {
    "en-US": /You can get a script ready now\. It is kept for 14 days\./,
    "fr-CA": /Vous pouvez préparer un scénario dès maintenant\. Il est gardé 14[\u00a0 ]jours\./,
    "zh-CN": /现在可以先把脚本备好，它会留 14 天。/,
  };
  for (const locale of LOCALES) {
    assert.match(textOf(renderCreatePage(locale, { usedUp: { ...USED_UP, newOn: newOn(3) } })), prepare[locale], locale);
    /// 月初用完：备了也留不到下个月 1 日，还白用掉一份脚本
    assert.doesNotMatch(textOf(renderCreatePage(locale, { usedUp: { ...USED_UP, newOn: newOn(20) } })), prepare[locale], locale);
    assert.doesNotMatch(textOf(renderCreatePage(locale, { usedUp: { ...USED_UP, newOn: newOn(3) }, scripts: { left: 0, limit: 10 } })), prepare[locale], locale);
  }
  assert.equal(scriptKeepsUntil("2027-02-01T00:00:00.000Z", Date.parse("2027-01-18T00:00:00.000Z")), true);
  assert.equal(scriptKeepsUntil("2027-02-01T00:00:00.000Z", Date.parse("2027-01-17T23:59:59.000Z")), false);
});

test("脚本那张纸：台词不是界面这种语言时说一句；最后一句太长时指到片尾落款；法语不说「Touchez」", () => {
  const two = { ...SCRIPT, shots: [SCRIPT.shots[0]!, { ...SCRIPT.shots[1]!, line: "主页下单。", lines: [{ line: 0, text: "主页下单。", seconds: 2 }] }] };
  const lines = (drafts: Record<string, string>) => ({ drafts, notes: {}, type: () => undefined, commit: async () => true, revert: () => undefined });
  const long = "周六到市集来找我，或者随时上网下单，都可以的";
  const last = renderScriptStep({ director: two }, { locale: "en-US", round: { lines: lines({ "2-0": long }) } });
  assert.match(textOf(last), /Too long for this shot\. It isn’t saved yet\. Where to buy fits better on the end card below\./);
  assert.match(last, /<span data-testid="line-end-card">Where to buy fits better on the <a href="#finishing-end-card"[^>]*>end card<\/a> below\.<\/span>/);
  assert.match(last, /<div id="finishing-end-card"/, "链接指得到东西");
  /// 前面的镜头太长不说这一句；最后一句只是有点赶也不说
  assert.doesNotMatch(renderScriptStep({ director: two }, { round: { lines: lines({ "1-0": long }) } }), /line-end-card/);
  assert.doesNotMatch(renderScriptStep({ director: two }, { round: { lines: lines({ "2-0": "主页下单吧。" }) } }), /line-end-card/);
  assert.match(textOf(renderScriptStep({ director: two }, { locale: "fr-CA", round: { lines: lines({ "2-0": long }) } })), /L’endroit où acheter a mieux sa place sur la carte de fin ?, plus bas\./);
  assert.match(textOf(renderScriptStep({ director: two }, { locale: "zh-CN", round: { lines: lines({ "2-0": long }) } })), /去哪里买，写在下面的 ?片尾落款 ?上更合适。/);

  const said = (locale: Locale, spokenLanguage: "en-CA" | "fr-CA" | "zh-CN") =>
    /data-testid="script-language">([^<]*)</.exec(renderScriptStep({ director: { ...SCRIPT, spokenLanguage } }, { locale }))?.[1] ?? null;
  assert.equal(said("fr-CA", "en-CA"), "Les répliques sont en anglais, comme la narration.");
  assert.equal(said("en-US", "zh-CN"), "The lines are in Mandarin, like the voice-over.");
  assert.equal(said("zh-CN", "fr-CA"), "台词是法语的，念出来也是法语。");
  for (const [locale, spoken] of [["en-US", "en-CA"], ["fr-CA", "fr-CA"], ["zh-CN", "zh-CN"]] as const) assert.equal(said(locale, spoken), null, locale);

  const french = textOf(renderScriptStep({}, { locale: "fr-CA" }));
  assert.match(french, /Chaque réplique se modifie sur place\. Elle est dite à voix haute et affichée en sous-titre\./);
  assert.doesNotMatch(french, /Touchez une réplique/);
});

test("第一步的几处小事：中文例子标加元；法语那句在 1093 宽的窗口里排得成一行；写脚本时退后的字还读得清；放进第一张照片焦点不掉", () => {
  assert.match(renderCreatePage("zh-CN"), /placeholder="[^"]*衣服干干净净。18 加元。"/);
  assert.doesNotMatch(renderCreatePage("zh-CN"), /39 元/);
  /// 右边那颗按钮占掉一截，这一句超过 70 个字就折成两行，把描述框挤出第一屏
  const note = /data-testid="cost-line"[^>]*>([^<]*)</.exec(renderWriteBar({ locale: "fr-CA" }))?.[1] ?? "";
  assert.equal(note, "Ça ne compte pas dans vos vidéos du mois et prend de 1 à 3\u00a0minutes.");
  assert.ok(note.length <= 70, String(note.length));
  /// 六成的透明度下小字只有 2.96:1，那条隐私链接还点得动
  const form = readFileSync("src/components/video-generation/step-form.tsx", "utf8");
  assert.match(form, /locked && "opacity-80"/);
  const photos = readFileSync("src/components/video-generation/product-photo-field.tsx", "utf8");
  assert.match(photos, /addHadFocus\.current = event\.target\.id === ADD_PHOTOS_ID;/);
  assert.match(photos, /if \(addHadFocus\.current && document\.activeElement === document\.body\) \(document\.getElementById\(ADD_PHOTOS_ID\) \?\? listRef\.current\)\?\.focus\(\{ preventScroll: true \}\);\s+\}, \[empty\]\);/);
});

test("条数和脚本都用完了：「写脚本」的位置上是脚本用完的那句话，不让人填完表才被拒绝；描述框里的 Ctrl/⌘+回车也写不动", () => {
  for (const locale of LOCALES) {
    const page = renderCreatePage(locale, { ...filled(), usedUp: USED_UP, scripts: { left: 0, limit: 10 } });
    assert.doesNotMatch(page, /id="create-write-script"/, locale);
    assert.doesNotMatch(page, /data-testid="scripts-left"/, "不说「还剩 0 份」");
    const bar = textOf(page.slice(page.indexOf('data-testid="write-bar-no-scripts"') - 3).split("</p>")[0]!);
    assert.equal(bar, textOf(usedUpText({ kind: "scripts", limit: 10, newOn: USED_UP.newOn }, locale)), locale);
    assert.ok(textOf(page).includes(textOf(usedUpText(USED_UP, locale))), "最上面说的还是条数用完了");
  }
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /function act\(\) \{\s+\/\/\/[^\n]*\n\s+if \(run === null && noScripts\) return;/);
});

test("空白页上提一句有几份脚本在等，叫得出名字，点了接着做；带着照片进来的说一声带来了什么", () => {
  /// 一份：叫出名字，点了接着做。不止一份：一条带数目的链接去成品库，不摆一排小链接
  const one = renderCreatePage("en-US", { waitingScripts: [{ id: "run-9", title: "Alder shelf" }] });
  assert.match(textOf(one), /A script is waiting: Alder shelf/);
  assert.match(one, /href="\/app\/create\?resume=run-9"[^>]*aria-label="Continue · Alder shelf"|aria-label="Continue · Alder shelf"[^>]*href="\/app\/create\?resume=run-9"/);
  const page = renderCreatePage("en-US", { waitingScripts: [{ id: "run-9", title: "Alder shelf" }, { id: "run-8", title: "Zinnia planter" }] });
  /// 页面只带来一份的名字，数目是另外数的：等着 7 份就说 7 份
  assert.match(renderCreatePage("en-US", { waitingScripts: [{ id: "run-9", title: "Alder shelf" }], waitingCount: 7 }), />7 scripts are waiting<\/a>/);
  const many = page.slice(page.indexOf('data-testid="waiting-scripts"'), page.indexOf("</p>", page.indexOf('data-testid="waiting-scripts"')));
  assert.equal(count(many, "<a "), 1);
  assert.match(many, /<a [^>]*href="\/app\/library#library-scripts"[^>]*>2 scripts are waiting<\/a>/);
  assert.match(many, /min-h-11/, "手机上够得着");
  /// 中文的冒号后面不带半个空格
  assert.match(renderCreatePage("zh-CN", { waitingScripts: [{ id: "run-9", title: "陶杯" }] }), /有一份脚本在等你：<span [^>]*>陶杯<\/span><a [^>]*>接着做<\/a>/);
  /// 名字下面紧跟着一格同名的商品卡（那是另写一份）：接着做的是一颗真按钮，先被看见
  const go = one.match(/<a [^>]*aria-label="Continue · Alder shelf"[^>]*>Continue<\/a>/)?.[0] ?? "";
  assert.match(go, /rounded-\(--radius-pill\) border [^"]*border-border-strong bg-surface/, "全站那种描边按钮");
  assert.match(renderCreatePage("fr-CA", { waitingScripts: [{ id: "run-9", title: "Tasse" }] }), />Continuer<\/a>/);
  const loaded = renderCreatePage("en-US", { ...filled(), loadedFrom: { kind: "film", newLanguage: true }, initial: { prompt: DESCRIPTION, photos: [PHOTO], options: { ...DEFAULT_CREATE_OPTIONS, spokenLanguage: "fr-CA" } } });
  assert.match(textOf(loaded), /1 photo, the description and the settings of that video are here\. Change what you like\. The new video will be spoken in French\./);
  /// 点名接着做一份脚本：先说正在打开，不闪一下空表单
  assert.match(textOf(renderCreatePage("en-US", { resumeRunId: "run-9", origin: "resume:run-9" })), /Opening your script…/);
});

test("贴进来的描述太长：一个字不截，说多了多少，快写满之前不摆字数", () => {
  const long = renderCreatePage("en-US", filled({}, "a".repeat(4012)));
  assert.equal(count(long, "a".repeat(4012)), 1);
  assert.doesNotMatch(tagOf(long, 'id="create-description"'), /maxlength/i);
  assert.match(textOf(long), /That’s 12 characters too many: 4,000 characters at most\. Nothing was cut\./);
  assert.doesNotMatch(textOf(renderCreatePage("en-US", filled())), /\/ 4,000/);
  assert.match(textOf(renderCreatePage("en-US", filled({}, "a".repeat(3500)))), /3,500 \/ 4,000/);
});

test("带数量的话按语言分单复数", () => {
  const photos = { one: "{n} photo", other: "{n} photos" };
  assert.equal(plural("en-US", 1, photos), "1 photo");
  assert.equal(plural("en-US", 0, photos), "0 photos");
  assert.equal(plural("zh-CN", 1, { other: "{n} 张图" }), "1 张图");
  /// 法语 0 也是单数（法语界面紧接着加）
  assert.equal(plural("fr-CA" as Locale, 0, { one: "{n} photo", other: "{n} photos" }), "0 photo");
});

/// 以前按一个数字就跳到别的页面：在描述框外面多按一下键，没存的东西就没了（WCAG 2.1.4）
test("没有单键快捷键：壳层和创作页都不监听整页的按键", () => {
  const shell = readFileSync("src/components/platform/platform-shell.tsx", "utf8");
  assert.doesNotMatch(shell, /onKeyDown|keydown|keyup|keypress|accessKey/i);
  assert.doesNotMatch(createPageSource(), /addEventListener\("key|accessKey/i);
});

test("第二批的小处：用完时按钮旁边只说按钮做什么；那句话是正文大小；Ctrl/⌘+回车等于按「写脚本」；同一页换参数的链接不预取", () => {
  const usedUp = textOf(renderWriteBar({ locale: "en-US", usedUp: true }));
  assert.match(usedUp, /^Write the script This step doesn’t use up a video\.$/);
  assert.match(tagOf(renderWriteBar(), 'data-testid="cost-line"'), /text-body/);
  assert.match(tagOf(renderWriteBar(), 'id="create-write-script"'), /aria-keyshortcuts="Control\+Enter Meta\+Enter"/);
  const field = readFileSync("src/components/video-generation/description-field.tsx", "utf8");
  assert.match(field, /event\.key === "Enter" && \(event\.ctrlKey \|\| event\.metaKey\) && !event\.nativeEvent\.isComposing\) \{\s+event\.preventDefault\(\);\s+onSubmit\(\);/);
  assert.match(readFileSync("src/components/video-generation/step-form.tsx", "utf8"), /onSubmit=\{bar\.onWrite\}/);
  /// ?resume=、?product= 是同一页：一次访问不为它们在后台各取一遍
  for (const file of ["create-studio", "product-row"]) {
    const source = readFileSync(`src/components/video-generation/${file}.tsx`, "utf8");
    for (const [link] of source.matchAll(/<Link\b[^>]*>/gu)) {
      if (!link.includes("/app/library")) assert.match(link, /prefetch=\{false\}/, link.slice(0, 80));
    }
  }
  /// 读屏念步骤时，中文的括号前不带空格
  assert.match(renderScriptStep() && renderCreatePage("zh-CN"), /照片和描述/);
  assert.match(readFileSync("src/components/video-generation/steps-line.tsx", "utf8"), /done: "（已完成）"/);
});

test("粘贴和拖放：剪贴板上有图、没有字才当照片收（从 Word 复制的照常当字贴），只在第一步；拖着文件时放照片的地方亮起来", () => {
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /const canTakePhotos = run === null && !locked && !opening;/);
  assert.match(studio, /if \(!canTakePhotos \|\| images\.length === 0 \|\| event\.clipboardData\?\.getData\("text\/plain"\)\) return;\s+event\.preventDefault\(\);\s+form\.photos\.add\(images\);/);
  const idle = tagOf(renderCreatePage("en-US"), 'id="create-add-photos"');
  assert.doesNotMatch(idle, /border-accent/);
  const field = readFileSync("src/components/video-generation/product-photo-field.tsx", "utf8");
  assert.equal(field.split('dragOver ? "border-accent bg-accent-soft"').length - 1, 2, "空着的那一整块和「再加几张」都亮");
  assert.match(textOf(renderCreatePage("en-US")), /One product per video\. Drop them anywhere on this page, or paste\./);
  assert.match(textOf(renderCreatePage("zh-CN")), /只放一款商品。 ?拖到这一页的任何地方，或者直接粘贴。/);
});

test("第一步贴底的那一条：手机上放了照片才贴底，哪个宽度贴着都有顶上那条线；按钮旁边那句话在手机上不跟着贴", () => {
  const bar = (html: string) => tagOf(html, "bottom-(--shell-tabs)");
  const empty = bar(renderCreatePage("en-US"));
  assert.match(empty, /desk:sticky/);
  assert.doesNotMatch(empty, /(?:^|[" ])sticky[" ]/);
  const withPhoto = bar(renderCreatePage("en-US", filled()));
  assert.match(withPhoto, /(?:^|[" ])sticky[" ]/);
  assert.match(withPhoto, /border-t border-border/);
  assert.doesNotMatch(withPhoto, /border-t-0/);
  const page = renderCreatePage("en-US", filled());
  assert.equal(count(page, 'data-testid="cost-line"'), 2, "贴底的那一份只给电脑，手机上另有一份在它下面");
  assert.match(page, /<span id="create-write-cost" class="contents hand:hidden">/);
});

test("这个月的脚本：快用完了在按钮下面说一声；用完了在最上面说、按钮的位置上是那句话，不让人白填表；还够、不限量时什么都不说", () => {
  assert.doesNotMatch(renderWriteBar({ locale: "en-US" }), /scripts-left/);
  assert.match(textOf(renderWriteBar({ locale: "en-US", scripts: { left: 2, limit: 10 } })), /Scripts have their own limit: 10 a month\. You have 2 left\./);
  assert.match(textOf(renderWriteBar({ locale: "zh-CN", scripts: { left: 1, limit: 10 } })), /脚本另有上限：每月 10 份，还剩 1 份。/);
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /scripts && scripts\.left <= FEW_SCRIPTS_LEFT \? \{ \.\.\.scripts, none: noScripts \?\? undefined \} : null/);
  const none = { kind: "scripts", limit: 10, newOn: "2027-02-01T00:00:00.000Z" } as const;
  for (const locale of LOCALES) {
    const sentence = textOf(usedUpText(none, locale));
    const page = renderCreatePage(locale, { ...filled(), usedUp: none, scripts: { left: 0, limit: 10 } });
    assert.match(page, /data-testid="used-up-notice"/);
    assert.equal(count(textOf(page), sentence), 2, `${locale}：最上面一次，按钮的位置上一次`);
    assert.doesNotMatch(page, /id="create-write-script"/, locale);
    /// 脚本写不了，不碍着已经写好的那一份开拍
    assert.match(renderMakeBar({ locale }), /id="create-make-video"/);
  }
  assert.match(usedUpText(none, "en-US"), /You’ve used your 10 scripts for this month\. On February 1 you get 10 more\./);
  assert.match(studio, /usedUp && usedUp\.kind !== "scripts" \? usedUpText\(usedUp, locale\) : null/);
  /// 内部账号不限量：页面根本不去数
  assert.match(readFileSync("src/app/(platform)/app/create/page.tsx", "utf8"), /const scripts = isQuotaExemptSession\(session\) \? null : await readStoryboardRoundsLeft\(userId\);/);
});

test("连着润色两次，「换回我写的」拿回来的还是商家自己最早写的那段", () => {
  const form = readFileSync("src/components/video-generation/use-create-form.ts", "utf8");
  assert.match(form, /setOwnWords\(\(kept\) => kept \?\? \(before\.trim\(\) \? before : null\)\);/);
  assert.match(form, /function write\(next: string\) \{\s+setPrompt\(next\);\s+setOwnWords\(null\);/, "自己再动一个字就不留了");
});

test("台词里打的表情符号当场拿掉（交给出片模型会被「念」出来，字幕也画不出）；没写成脚本之后焦点不掉回页面最上面", () => {
  assert.equal(typedSpokenLine("Warm hands ☕️, slow mornings 🇨🇦👍🏽"), "Warm hands , slow mornings ");
  assert.equal(typedSpokenLine("手工皂 ✨ 9 元"), "手工皂  9 元");
  assert.equal(typedSpokenLine("$9 — 50% off, n°1!"), "$9 — 50% off, n°1!", "标点、货币、数字都不动");
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.equal(studio.split("keepFocus(WRITE_BUTTON_ID);").length - 1, 2, "没找到、没写成两种都接住");
  assert.match(studio, /if \(document\.activeElement === document\.body\) document\.getElementById\(id\)\?\.focus\(\{ preventScroll: true \}\);/);
  /// 同一份脚本开在两个标签页：回到这一页时先看一眼最新的
  const round = readFileSync("src/components/video-generation/use-storyboard-round.ts", "utf8");
  const lookAgain = round.slice(round.indexOf("const lookAgainId ="), round.indexOf("}, [lookAgainId]);"));
  assert.match(lookAgain, /void readRound<StoryboardRunView>\(lookAgainId\)\.then\(\(next\) => \{\s+if \(!stopped\) onPolled\(next\);/);
  /// 问的这会儿她存了一句：迟到的那份旧脚本不能盖上去
  assert.match(lookAgain, /return \(\) => \{\s+stopped = true;\s+document\.removeEventListener\("visibilitychange", onVisible\);/);
});

/// 电脑上按钮一按，换上来的那一行把「取消」放在鼠标停着的地方：连点两下 = 开始、又取消，白用掉这个月的一份脚本
test("连点两下「写脚本」不会把刚开始的那一份取消掉：开始后 0.6 秒以内的「取消」不算数，两处「取消」都一样", () => {
  const bar = readFileSync("src/components/video-generation/write-bar.tsx", "utf8");
  assert.match(bar, /const CANCEL_ARMS_AFTER_MS = 600;/);
  assert.match(bar, /const sureToCancel = \(since: number\) => Date\.now\(\) - since >= CANCEL_ARMS_AFTER_MS;/);
  assert.equal(bar.split("onClick={() => sureToCancel(state.since) && onCancel()}").length - 1, 2);
  assert.equal(bar.split("onClick={onCancel}").length - 1, 0, "没有不带这道闸的「取消」");
  assert.match(readFileSync("src/components/video-generation/create-studio.tsx", "utf8"), /setStartWhenIn\(\{ failed: failedPhotos, since: Date\.now\(\) \}\);/);
});
