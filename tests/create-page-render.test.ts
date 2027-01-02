import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { DescriptionField } from "../src/components/video-generation/description-field";
import { optionsInUse } from "../src/components/video-generation/more-options";
import { LibraryNote } from "../src/components/video-generation/resume-notes";
import { LOCALES, type Locale } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { plural } from "../src/i18n/format";
import { DEFAULT_CREATE_OPTIONS, type CreateOptions } from "../src/lib/create/create-draft";
import { noticeFromError, noticeFromPayload } from "../src/lib/create/create-notice";
import { HOOK_ANGLES } from "../src/lib/create/hook-angles";
import { RequestRefused } from "../src/lib/create/round-request";
import { spokenLineProblem, typedSpokenLine } from "../src/lib/create/spoken-line";
import { DIRECTOR_STYLES, directorStyleText } from "../src/lib/video-generation/director-line-policy";
import {
  count,
  createPageSource,
  openingFrame,
  PHOTO,
  renderActionBar,
  renderApp,
  renderCreatePage,
  renderStoryboardPanel,
  SCRIPT,
  tagOf,
  textOf,
} from "./helpers/create-page";

/**
 * 2027-01-01 创作页整页的规矩：照着「手机上一只拇指、英文是第二语言」的店主来。
 * 都看渲染出来的页面；点下去会发生什么，由 src/lib/create/ 的纯函数测试守。
 */

const DESCRIPTION = "Muslin baby bibs, three in a pack.";
const filled = (options: Partial<CreateOptions> = {}, prompt = DESCRIPTION) => ({
  initial: { prompt, photos: [PHOTO], options: { ...DEFAULT_CREATE_OPTIONS, ...options } },
});
const READINGS = { generating: 1, filled24h: 2, quotaUsed: 1, quotaLimit: 3, filmingUsedUp: false, successRate7d: 90 };
const SOURCE = { id: "order:1", href: "/app/create?retry=1", title: "Bibs", thumbnailUrl: PHOTO.url, imageCount: 1 };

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

test("手机上的顺序：照片 → 描述 → 一行选择 → 大按钮 → 更多设置；介绍和读数都排在大按钮后面", () => {
  for (const locale of LOCALES) {
    const form = [
      'data-testid="streamlined-product-assets"',
      'id="create-description"',
      'data-testid="streamlined-video-specs"',
      'id="platform-primary-generate"',
      'aria-controls="streamlined-more-settings"',
    ];
    assertInOrder(
      renderCreatePage(locale, { recentSources: [SOURCE] }),
      [...form, 'data-testid="recent-sources"', 'data-testid="streamlined-first-use-guide"'],
      `${locale} 新人`,
    );
    assertInOrder(
      renderCreatePage(locale, { recentSources: [SOURCE], returningUser: true, readings: READINGS }),
      [...form, 'data-testid="recent-sources"', 'data-testid="create-readings"'],
      `${locale} 出过片的`,
    );
  }
});

test("一行选择：台词语言、时长、画幅、发到哪里都带着现成的值；发到哪里只在竖屏时问", () => {
  const specs = (html: string) => {
    const from = html.indexOf('data-testid="streamlined-video-specs"');
    return html.slice(from, html.indexOf('id="platform-primary-generate"', from));
  };
  const english = specs(renderCreatePage("en-US"));
  assert.deepEqual(
    [...english.matchAll(/<label[^>]*>([^<]+)<\/label>/gu)].map((match) => match[1]),
    ["Spoken language", "Length", "Shape", "Where you'll post it"],
  );
  const chosen = (html: string) => [...specs(html).matchAll(/<option[^>]* selected="">([^<]+)</gu)].map((match) => match[1]);
  assert.deepEqual(chosen(renderCreatePage("en-US")), ["English (Canada)", "15 seconds", "9:16 vertical", "TikTok, Reels or Shorts"]);
  /// 没选过就按描述猜，猜的是哪种一直亮着；选过的不跟着描述变
  /// 2027-01-01：这里选的是片子里说哪种话，用界面自己的语言写（以前写成 English / Français / 中文，看着像在换界面语言）
  assert.equal(chosen(renderCreatePage("en-US", filled({}, "婴儿纱布口水巾，三条一包。")))[0], "Chinese (Mandarin)");
  assert.equal(chosen(renderCreatePage("zh-CN", filled({}, "Bavoirs en mousseline de coton pour bébé, vendus par trois")))[0], "法语（魁北克）");
  assert.equal(chosen(renderCreatePage("en-US", filled({ spokenLanguage: "fr-CA" }, "婴儿纱布口水巾，三条一包。")))[0], "French (Québec)");
  assert.equal(count(specs(renderCreatePage("en-US", filled({ aspectRatio: "16:9" }))), 'data-testid="post-target"'), 0);
});

test("「AI 生成」标注：默认不带、说明为什么有用；发抖音的恒带，开关亮着但关不掉", () => {
  const label = (html: string) => {
    const from = html.indexOf('data-testid="ai-label"');
    return html.slice(from, html.indexOf('data-testid="streamlined-signoff"', from));
  };
  const off = label(renderCreatePage("en-US"));
  assert.doesNotMatch(off, / checked=""| disabled=""/);
  assert.match(textOf(off), /TikTok, Instagram and YouTube want AI videos labelled/);
  const douyin = label(renderCreatePage("en-US", filled({ platform: "douyin" })));
  assert.match(douyin, / checked=""/);
  assert.match(douyin, / disabled=""/);
  assert.match(textOf(douyin), /Douyin requires this label/);
});

/// 实心主按钮的底色只有 Button 的 default 样式用
const PRIMARY = "border-primary bg-primary";

test("一屏只有一枚实心主按钮：空表单、填好的、有故事板的都一样", () => {
  assert.equal(count(renderCreatePage("zh-CN"), PRIMARY), 1);
  assert.equal(count(renderCreatePage("zh-CN", filled({ signoffEnabled: true })), PRIMARY), 1);
  const edit = { shot: 1, line: 0, text: "摸一下就回不去！" };
  assert.equal(count(renderStoryboardPanel({}, { lineEdit: edit }), PRIMARY), 0, "面板里的都是次要按钮，主按钮在贴底那一条");
  assert.equal(count(renderActionBar(), PRIMARY), 1);
});

/** 页面上没有名字的控件、指不到东西的标签和说明、重复的 id。 */
function accessibilityFaults(html: string): string[] {
  const faults: string[] = [];
  const attribute = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`, "u"))?.[1];
  const ids = [...html.matchAll(/ id="([^"]+)"/gu)].map((match) => match[1]!);
  for (const id of new Set(ids)) if (ids.filter((entry) => entry === id).length > 1) faults.push(`重复的 id ${id}`);
  const labelled = new Set<string | undefined>([...html.matchAll(/<label[^>]* for="([^"]+)"/gu)].map((match) => match[1]));
  for (const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/gu)) {
    if (attribute(tag, "aria-hidden") === "true") continue;
    if (!labelled.has(attribute(tag, "id")) && !attribute(tag, "aria-label")) faults.push(`没有名字 ${tag.slice(0, 120)}`);
  }
  for (const [button, attributes, inner] of html.matchAll(/<(?:button|a)\b([^>]*)>([\s\S]*?)<\/(?:button|a)>/gu)) {
    if (!textOf(inner!) && !attribute(attributes!, "aria-label")) faults.push(`没有名字 ${button.slice(0, 120)}`);
  }
  for (const [, name, value] of html.matchAll(/ (for|aria-describedby|aria-labelledby|aria-controls)="([^"]+)"/gu)) {
    for (const id of value!.split(" ")) if (!ids.includes(id)) faults.push(`${name} 指到不存在的 ${id}`);
  }
  return faults;
}

test("读屏和键盘：每个控件都有名字，标签和说明都指得到东西，id 不重复", () => {
  assert.equal(accessibilityFaults('<label for="gone">x</label><input id="a" type="text"><button id="a"><svg></svg></button>').length, 4, "查得出毛病");
  for (const locale of LOCALES) {
    const pages = {
      空表单: renderCreatePage(locale, { recentSources: [SOURCE], returningUser: true, readings: READINGS }),
      填好的: renderCreatePage(locale, { ...filled({ signoffEnabled: true, signoffBrand: "N".repeat(60) }), logoUrl: PHOTO.url }),
      挑画面: renderStoryboardPanel({}, { locale }),
      改台词: renderStoryboardPanel({}, { locale, lineEdit: { shot: 1, line: 0, text: "" }, lineError: "没存上" }),
      写脚本: renderActionBar({ locale, step: { kind: "wait", what: "storyboard" } }),
    };
    for (const [name, html] of Object.entries(pages)) assert.deepEqual(accessibilityFaults(html), [], `${locale} ${name}`);
  }
});

/// 从首页的模板、「换个开头」点进来，收起来的那一行以前只写着「字幕」，看着像没选上；自己写的稿子藏着不提，会整篇带进下一条片
test("收起来的那行设置：写出选了什么风格、哪种开头、用没用自己的口播稿；脚本写好之后这三样不再提", () => {
  const [style, angle] = [DIRECTOR_STYLES[0]!, HOOK_ANGLES[0]!];
  const chosen = { ...DEFAULT_CREATE_OPTIONS, styleTemplateId: style.id, openingAngle: angle.id, voiceoverScript: "Try it once.", cornerLogo: true };
  for (const locale of LOCALES) {
    const fixed = [directorStyleText(style, locale).name, angle[locale].label];
    const before = optionsInUse(chosen, { hasLogo: true, scriptWritten: false }, locale);
    const after = optionsInUse(chosen, { hasLogo: true, scriptWritten: true }, locale);
    for (const name of fixed) assert.ok(before.includes(name) && !after.includes(name), `${locale} ${name}: ${before} / ${after}`);
    assert.ok(before.endsWith(after) && after.length > 0, "开着的几样前后一样");
    assert.ok(before.length > optionsInUse({ ...chosen, voiceoverScript: " " }, { hasLogo: true, scriptWritten: false }, locale).length, "自己写的稿子也写出来");
    /// 品牌里没有 Logo：开关开着也不算
    assert.ok(after.length > optionsInUse(chosen, { hasLogo: false, scriptWritten: true }, locale).length, locale);
    const page = renderCreatePage(locale, filled(chosen));
    for (const name of fixed) assert.ok(textOf(page).includes(name), `${locale} 页面上少了 ${name}`);
  }
  /// 一样都没开：不留一行空话
  assert.equal(optionsInUse({ ...DEFAULT_CREATE_OPTIONS, captionsEnabled: false }, { hasLogo: false, scriptWritten: false }, "en-US"), "");
});

/// 2027-01-01 真浏览器里按键盘走出来的：取消写脚本、重新开始、去掉一张照片之后，焦点都掉回了页面最上面
test("按完自己就没了的按钮：焦点交给接下来用得着的地方；正在润色的那枚点不动，但焦点还在它身上", () => {
  const studio = readFileSync("src/components/video-generation/streamlined-video-studio.tsx", "utf8");
  const between = (from: string, to: string) => studio.slice(studio.indexOf(from), studio.indexOf(to, studio.indexOf(from)));
  assert.match(between("function cancelWriting()", "async function makeFilm("), /reveal\(CREATE_BUTTON_ID, \{ focus: true/);
  assert.match(between("function startOver()", "async function draftDescription()"), /reveal\(FORM_ID, \{ focus: true/);
  assert.match(between("<ResumeOffer", "/>\n            ) : form.restored"), /reveal\(ROUND_ID, \{ focus: true[\s\S]*reveal\(FORM_ID, \{ focus: true/);
  const photos = readFileSync("src/components/video-generation/product-photo-field.tsx", "utf8");
  assert.match(photos, /reveal\(ADD_PHOTOS_ID, \{ focus: true/);
  assert.equal(count(photos, "photos.remove("), 1, "每一枚「去掉」都走同一个出口");
  assert.equal(count(photos, "photos.retry("), 1);

  const nothing = () => undefined;
  const field = { value: "Bibs", locale: "en-US" as const, locked: false, missing: false, onChange: nothing, onDraft: nothing };
  const polishing = tagOf(renderApp("en-US", React.createElement(DescriptionField, { ...field, drafting: true })), 'data-testid="prompt-draft"');
  assert.match(polishing, /aria-disabled="true"/);
  assert.doesNotMatch(polishing, / disabled=""/);
});

test("能打字的格子都跟着全站的尺寸规矩走（手机上 16px、44px 高），键盘走到哪一格都看得见", () => {
  const html = renderCreatePage("en-US", filled({ signoffEnabled: true }));
  const fields = [...html.matchAll(/<(?:input type="text"|input id="[^"]*" type="text"|select|textarea)\b[^>]*>/gu)].map(([tag]) => tag);
  assert.ok(fields.length >= 9, `只找到 ${fields.length} 个`);
  const panel = renderStoryboardPanel({}, { lineEdit: { shot: 1, line: 0, text: "x" } });
  for (const field of [...fields, tagOf(panel, 'id="create-line-edit"')]) {
    assert.match(field, /(?:^|[" ])text-body[" ]/, field.slice(0, 120));
    /// 2027-01-01 真浏览器里量到描述框只换了 1px 边框色
    assert.match(field, /focus-visible:outline-2 [^"]*focus-visible:outline-ring/, field.slice(0, 120));
  }
});

test("英文界面里没有中文：只剩「中文」「抖音」这两个名字，和商家自己的内容", () => {
  const names = (html: string) => html.replaceAll("中文", "").replaceAll("抖音", "");
  const english = { ...SCRIPT, spokenLanguage: "en-CA" as const, shots: SCRIPT.shots.map((shot) => ({ ...shot, note: shot.action, line: null, lines: shot.lines.map((line) => ({ ...line, text: "One touch and you're hooked!" })) })) };
  const screens = [
    renderCreatePage("en-US", { recentSources: [SOURCE], returningUser: true, readings: READINGS }),
    renderCreatePage("en-US", { ...filled({ signoffEnabled: true }), logoUrl: PHOTO.url, readings: { ...READINGS, quotaUsed: 3 } }),
    ...(["GENERATING", "FAILED", "AWAITING_APPROVAL", "APPROVED"] as const).map((status) =>
      renderStoryboardPanel(
        { status, director: english, frames: [openingFrame(), openingFrame({ id: "f1", ordinal: 1, status: "FAILED", imageUrl: null, errorCode: "FRAME_FAILED" })] },
        { locale: "en-US", lineEdit: { shot: 1, line: 0, text: "One touch" } },
      )),
    ...(["filmed", "closed"] as const).map((kind) => renderApp("en-US", React.createElement(LibraryNote, { kind, locale: "en-US" }))),
  ];
  for (const html of screens) assert.deepEqual(names(html).match(/\p{Script=Han}+/gu), null);
});

test("没成的事：一句人话加一个用得上的去处，绝不把接口里给人看的那句原样摆出来", () => {
  const refused = (status: number, payload: Record<string, unknown>) => noticeFromError(new RequestRefused(status, payload), "en-US", "Not done.");
  assert.deepEqual(refused(503, { code: "DIRECTOR_SCRIPT_FAILED", error: "AI 这次没能写出镜头脚本" }), {
    text: CUSTOMER_ERROR_COPY["en-US"].DIRECTOR_SCRIPT_FAILED,
    help: null,
  });
  assert.equal(refused(401, { code: "AUTH_REQUIRED" }).help, "sign_in");
  assert.equal(refused(429, { code: "STORYBOARD_LIMIT_REACHED" }).help, "plan");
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

test("改台词：打字时就说这一镜里说不说得完；换行和直双引号当场换掉；定了画面就不能再改", () => {
  assert.equal(typedSpokenLine('One touch\n and "you\'re" hooked'), "One touch and 'you're' hooked");
  assert.equal(spokenLineProblem("。！", "zh-CN", 3), "empty");
  assert.equal(spokenLineProblem("One touch and you're hooked", "en-CA", 3), null);
  assert.equal(spokenLineProblem("One touch and you will never want to let go of this blanket again", "en-CA", 2), "too_long");

  const script = { ...SCRIPT, spokenLanguage: "en-CA" as const };
  const editor = (text: string) =>
    renderStoryboardPanel({ director: script }, { locale: "en-US", lineEdit: { shot: 1, line: 0, text } });
  const hint = (html: string) => {
    const from = html.indexOf('data-testid="line-fit-hint"');
    return textOf(html.slice(html.lastIndexOf("<", from), html.indexOf("</p>", from)));
  };
  const save = (html: string) => html.match(/<button[^>]*type="submit"[^>]*>/u)![0];
  assert.equal(hint(editor("Just touch it")), "This fits.");
  assert.doesNotMatch(save(editor("Just touch it")), / disabled=""/);
  assert.match(hint(editor("One touch and you will never want to let go of this blanket again")), /^Too long for this shot: 14 words\. Keep it to about \d+ words\.$/);
  assert.equal(hint(editor(" ")), "A line can't be empty.");
  for (const bad of ["One touch and you will never want to let go of this blanket again", " "]) assert.match(save(editor(bad)), / disabled=""/);
  /// 提示是边打边变的：读屏等人停下来再念，不抢话
  assert.match(tagOf(editor("x"), 'data-testid="line-fit-hint"'), /aria-live="polite"/);

  assert.match(renderStoryboardPanel({}, { locale: "en-US" }), /aria-label="Edit line in shot 1"/);
  for (const locale of LOCALES) {
    assert.doesNotMatch(renderStoryboardPanel({ status: "APPROVED", canEditLines: false }, { locale }), /create-line-edit-1-0/, locale);
  }
});

test("大按钮和它旁边那句话：每一步写的都是按下去真会发生的事", () => {
  const bar = (over: Parameters<typeof renderActionBar>[0]) => textOf(renderActionBar({ locale: "en-US", ...over }));
  assert.match(bar({ step: { kind: "missing", item: "photos" } }), /Write the script$/);
  assert.match(bar({ step: { kind: "film", frameId: "f0" }, round: "open" }), /Use this frame and make the video$/);
  /// 画面选定之后提交没成：按钮只剩提交这一步
  assert.match(bar({ step: { kind: "submit" }, round: "approved" }), /Generate video$/);
  assert.equal(bar({ step: { kind: "redraw", frameId: "f0" }, round: "open" }), "Redrawing doesn't count toward your monthly videos. Redraw this frame");
  assert.equal(bar({ step: { kind: "restart" }, round: "open" }), "Starting again doesn't count toward your monthly videos. Your photos and description stay. Start a new script");
  /// 正在写：写明要多久、别关页面、能取消；断线了换一句，不叫人再点
  const writing = bar({ step: { kind: "wait", what: "storyboard" } });
  assert.match(writing, /usually takes 1 to 3 minutes\. Please keep this page open\. Cancel$/);
  assert.match(bar({ step: { kind: "wait", what: "storyboard" }, writing: "lost" }), /The connection dropped\. .*No need to tap again\./);
  /// 提交出片时网断了：页面自己会接着交，说清楚只做一条；别的时候不说
  for (const locale of LOCALES) {
    const waiting = renderActionBar({ locale, step: { kind: "wait", what: "dispatch" }, orderLost: true });
    assert.ok(waiting.includes('data-testid="order-lost"') && !waiting.includes('data-testid="cost-line"'), locale);
    assert.ok(!renderActionBar({ locale, step: { kind: "submit" }, round: "approved", orderLost: true }).includes("order-lost"), locale);
  }
  assert.match(bar({ step: { kind: "wait", what: "dispatch" }, orderLost: true }), /The connection dropped\. .*only one video will be made\. No need to tap again\./);
  /// 忙的时候点不动，但焦点还留在它身上，读屏听得到正在做什么
  const busy = tagOf(renderActionBar({ step: { kind: "wait", what: "dispatch" } }), 'id="platform-primary-generate"');
  assert.match(busy, /aria-disabled="true"/);
  assert.doesNotMatch(busy, / disabled=""/);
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
