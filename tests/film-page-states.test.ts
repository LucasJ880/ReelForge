/**
 * 成片页的每一种状态（2026-12-31）：在做、没做成、取消了、做好了发出去。
 * 守的是三件事：说的话对得上系统真做了的事；服务端会拒绝的动作不摆出来；每种界面语言各说各的话。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { I18nProvider } from "@/i18n/I18nProvider";
import { LOCALES, type Locale } from "@/i18n/config";
import { plural, sentenceGap } from "@/i18n/format";
import { filmContactHref, filmCreditText, filmProblemText, getFilmPageCopy } from "@/i18n/film-page-copy";
import { getLibraryCopy } from "@/i18n/library-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { FINISHING_COPY } from "@/components/finishing/finishing-copy";
import { FilmFold } from "@/components/library/film-fold";
import { FilmPlayer } from "@/components/library/film-player";
import { FilmCancelled, FilmProblem } from "@/components/library/film-problem";
import { FilmWaiting } from "@/components/library/film-waiting";
import { MakingProcessTimeline } from "@/components/library/making-process-timeline";
import { MakeAnotherForm } from "@/components/library/make-another-form";
import { AiLabelNote, PostVideoPanel } from "@/components/library/post-video-panel";
import { ChangeForm } from "@/components/library/change-form";
import { SegmentRedoPanel } from "@/components/library/segment-redo-panel";
import { ShareVideoButton } from "@/components/library/share-video-button";
import { FILM_FAILURE_CAUSES, FILM_RETRY_BLOCKS } from "@/lib/library/film-failure";
import { buildFilmPost } from "@/lib/library/post-text";
import { deriveMakingProcess } from "@/lib/services/unified-library-service";

const ID = "cmfilm0001";
const EMAIL = "hello@example.com";
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

function render(locale: Locale, element: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router as never },
      React.createElement(I18nProvider, { initialLocale: locale } as React.ComponentProps<typeof I18nProvider>, element),
    ),
  )
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
}

const problem = (locale: Locale, over: Partial<React.ComponentProps<typeof FilmProblem>> = {}) =>
  render(
    locale,
    React.createElement(FilmProblem, {
      videoId: ID,
      briefId: "brief-1",
      cause: "video_model",
      retryBlocked: null,
      creditReturned: true,
      at: new Date(),
      contactEmail: EMAIL,
      locale,
      ...over,
    }),
  );

const waiting = (locale: Locale, over: Partial<React.ComponentProps<typeof FilmWaiting>> = {}) =>
  render(
    locale,
    React.createElement(FilmWaiting, {
      stage: "generating",
      title: "Soy candle",
      frameUrl: "https://blob.example/opening.jpg",
      aspectRatio: "9:16",
      lines: ["Long day?", "Light this."],
      linesLanguage: "en-CA",
      cancel: React.createElement("button", { "data-testid": "cancel-slot" }, "cancel"),
      check: null,
      progress: 42,
      elapsedMinutes: 6,
      waitingMinutes: null,
      concurrent: null,
      followState: null,
      emailed: false,
      locale,
      ...over,
    }),
  );

const buttonOf = (html: string, testId: string) =>
  html.match(new RegExp(`<(?:a|button)[^>]*data-testid="${testId}"[^>]*>`, "u"))?.[0] ?? null;
const isPrimary = (tag: string | null) => /\bbg-primary\b/u.test(tag ?? "");

test("没做成：一句发生了什么、额度退回、主按钮是照原脚本再试，旁边是改描述重来，编号已经写进联系邮件", () => {
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).problem;
    const html = problem(locale);
    for (const text of [copy.happened.video_model, copy.creditReturned, copy.retry, copy.retryCost, copy.change, copy.contact, ID]) {
      assert.ok(html.includes(text), `${locale} 少了「${text}」`);
    }
    assert.ok(isPrimary(buttonOf(html, "film-retry")), "主按钮是再试一次");
    assert.ok(!isPrimary(buttonOf(html, "film-start-over")), "一屏一个主按钮");
    assert.match(buttonOf(html, "film-start-over") ?? "", new RegExp(`href="/app/create\\?retry=${ID}"`, "u"));
    const mail = html.match(/href="(mailto:[^"]+)"/u)?.[1] ?? "";
    assert.ok(mail.startsWith(`mailto:${EMAIL}?subject=`));
    assert.equal(mail.split(ID).length - 1, 2, "标题和正文里都有编号");
    assert.equal(mail, filmContactHref(locale, EMAIL, ID));
  }
});

/// 2027-01-02：这一页每 15 秒重读一次，页面上带预取的链接跟着每次再取一遍那个页面；等一条片十五分钟就是六十遍
test("等片的那一页：「先去做别的」和「返回成品库」不预取，页面自己重读时不连带着反复取", () => {
  for (const file of ["film-waiting.tsx", "back-to-library.tsx"]) {
    const source = readFileSync(`src/components/library/${file}`, "utf8");
    const links = source.match(/<Link\b[^>]*?(?:prefetch=\{false\}|\/>|>)/gu) ?? [];
    assert.ok(links.length > 0, file);
    for (const link of links) assert.match(link, /prefetch=\{false\}/u, `${file}: ${link}`);
  }
});

/// 额度退过一次，再试时又算上：以前哪一页都没写，商家月底才发现少了一条
test("再试一次要算额度：没做成那一页写在按钮底下，成品库写在那一栏的说明里，一栏只说一遍", () => {
  const counts = { "zh-CN": /算 1 条.*没做成就不算/u, "en-US": /counts (?:as one of|toward) your videos/u, "fr-CA": /compte dans vos vidéos du mois/u };
  for (const locale of LOCALES) {
    assert.match(getFilmPageCopy(locale).problem.retryCost, counts[locale]);
  }
  /// 2027-01-02：成品库那一栏说的就是这同一句（传进去，不另写一份），一栏只说一遍（画出来的样子见 library-wall.test.ts）
  const library = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.equal(library.split("retryCost").length, 3, "只在交给那一栏的那一处");
  assert.match(library, /<FailedList [^>]*retryCost=\{film\.retryCost\}/u);
});

test("没过安全检查、照片读不出来：原样再试多半还是一样，主按钮换成改描述重来", () => {
  for (const [cause, label] of [["content_check", "change"], ["photo_missing", "changePhotos"]] as const) {
    const html = problem("en-US", { cause });
    assert.ok(html.includes(getFilmPageCopy("en-US").problem[label]), "说的是要改的那一样");
    assert.ok(isPrimary(buttonOf(html, "film-start-over")), cause);
    assert.ok(buttonOf(html, "film-retry"), "还想原样再试的，按钮仍在");
    assert.ok(!isPrimary(buttonOf(html, "film-retry")), cause);
  }
});

test("服务端会拒绝再试的：不摆「再试一次」，改成用同样的照片再做一条", () => {
  for (const locale of LOCALES) {
    for (const retryBlocked of FILM_RETRY_BLOCKS) {
      const html = problem(locale, { retryBlocked });
      assert.equal(buttonOf(html, "film-retry"), null, `${locale} ${retryBlocked}`);
      assert.ok(!html.includes(getFilmPageCopy(locale).problem.retryCost), "没有那颗按钮，就不说它算不算额度");
      assert.ok(html.includes(getFilmPageCopy(locale).cancelled.restart), "按钮叫「用同样的照片重新开始」");
      assert.ok(isPrimary(buttonOf(html, "film-start-over")));
      assert.ok(html.includes(getFilmPageCopy(locale).problem.contact), "还能联系我们");
    }
    /// 样片、没有成片记录的：没有重试的对象
    assert.equal(buttonOf(problem(locale, { briefId: null }), "film-retry"), null);
  }
});

test("额度只说真话：退了说退了；刚没成说几分钟内退；一小时还没退就说还没退、找我们；隔了一天没有标记的老片不提", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).problem;
    assert.equal(filmCreditText(locale, { creditReturned: true, at: ago(60 * 24 * 30) }, now), copy.creditReturned);
    assert.equal(filmCreditText(locale, { creditReturned: false, at: ago(3) }, now), copy.creditOnItsWay);
    assert.equal(filmCreditText(locale, { creditReturned: false, at: ago(61) }, now), copy.creditLate);
    assert.equal(filmCreditText(locale, { creditReturned: false, at: ago(60 * 24 + 1) }, now), null);
    const html = problem(locale, { creditReturned: false, at: new Date("2026-01-01T00:00:00Z") });
    assert.ok(!html.includes(copy.creditReturned) && !html.includes(copy.creditOnItsWay));
  }
});

test("写了「请联系我们」的地方，旁边就有联系的入口：成品库那一行、取消了的片也一样", () => {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000);
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).problem;
    const row = (over: Partial<Parameters<typeof filmProblemText>[1]>) =>
      filmProblemText(locale, { cause: "finishing", retryBlocked: null, creditReturned: false, at: hoursAgo(2), ...over });
    assert.deepEqual([row({}).credit, row({}).contactUs], [copy.creditLate, true]);
    assert.equal(row({ creditReturned: true }).contactUs, false, "退了、也能再试：不用找我们");
    assert.equal(row({ creditReturned: true, retryBlocked: "retired_route" }).contactUs, true);

    const cancelled = (creditReturned: boolean) =>
      render(locale, React.createElement(FilmCancelled, { videoId: ID, creditReturned, at: hoursAgo(2), contactEmail: EMAIL, locale }));
    assert.ok(cancelled(false).includes(copy.creditLate) && cancelled(false).includes(`mailto:${EMAIL}`));
    assert.ok(!cancelled(true).includes("mailto:"), "额度退了就不用摆");
  }
});

test("从头再来的按钮说清要改什么：照片读不出来是换照片，服务端不让再试是再做一条，其余是改描述；两页同一份", () => {
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).problem;
    const label = (over: Partial<Parameters<typeof filmProblemText>[1]>) =>
      filmProblemText(locale, { cause: "video_model", retryBlocked: null, creditReturned: true, at: new Date(), ...over }).startOver;
    assert.equal(label({}), copy.change);
    assert.equal(label({ cause: "photo_missing" }), copy.changePhotos);
    assert.equal(label({ cause: "photo_missing", retryBlocked: "retired_route" }), copy.changePhotos, "照片的问题，再做一条也得先换");
    assert.equal(label({ retryBlocked: "retired_route" }), getFilmPageCopy(locale).cancelled.restart);
  }
});

test("取消了：额度、照片描述都还在、重新开始的入口；不摆「再试一次」", () => {
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale);
    const html = render(
      locale,
      React.createElement(FilmCancelled, { videoId: ID, creditReturned: true, at: new Date(), contactEmail: EMAIL, locale }),
    );
    for (const text of [copy.cancelled.title, copy.cancelled.kept, copy.cancelled.restart, copy.problem.creditReturned]) {
      assert.ok(html.includes(text), `${locale} 少了「${text}」`);
    }
    assert.match(html, new RegExp(`href="/app/create\\?retry=${ID}"`, "u"));
    assert.equal(buttonOf(html, "film-retry"), null);
  }
});

/// 那条做好的视频就在这句话上面放着：说「这条视频没做成」会叫人以为手里这条坏了
test("重拍没成，说的是新的一版，不说「这条视频」；每一种原因三种语言都有", () => {
  const thisVideo: Record<Locale, RegExp> = { "en-US": /this video|this one/iu, "fr-CA": /cette vidéo/iu, "zh-CN": /这条/u };
  for (const locale of LOCALES) {
    const { remakeHappened } = getFilmPageCopy(locale).problem;
    assert.deepEqual(Object.keys(remakeHappened).sort(), [...FILM_FAILURE_CAUSES].sort(), locale);
    for (const [cause, text] of Object.entries(remakeHappened)) assert.doesNotMatch(text, thisVideo[locale], `${locale} ${cause}`);
  }
  for (const file of ["src/app/(platform)/app/library/[id]/page.tsx", "src/components/library/segment-redo-panel.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /problem\.remakeHappened/u, file);
  }
});

test("在做：现在哪一步、已等多久和一般多久、能不能离开；邮件真会发才说会发邮件", () => {
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).waiting;
    const library = getPlatformCopy(locale).library;
    const html = waiting(locale);
    for (const text of [copy.making, library.waitingGenerating, plural(locale, 6, library.waitingElapsed), copy.leave, "42%"]) {
      assert.ok(html.includes(text), `${locale} 少了「${text}」`);
    }
    assert.ok(!html.includes(copy.leaveWithEmail));
    assert.ok(waiting(locale, { emailed: true }).includes(copy.leaveWithEmail));
    /// 魁北克法语里电子邮件叫 courriel
    assert.match(copy.leaveWithEmail, /邮件|email|courriel/u);
    assert.doesNotMatch(copy.leave, /邮件|email|courriel/iu);

    /// 现在这一步标出来：在拍 = 第 2 步，在收尾 = 第 3 步
    const currentStep = (markup: string) => markup.match(/<li aria-current="step"[\s\S]*?<\/li>/u)?.[0] ?? "";
    assert.ok(currentStep(html).includes(copy.steps.filming));
    assert.ok(currentStep(waiting(locale, { stage: "assembling", progress: 90 })).includes(copy.steps.finishing));

    /// 还在排队：没有进度可言，不画一根假的进度条
    const queued = waiting(locale, { stage: "planning", progress: 0, elapsedMinutes: null });
    assert.ok(queued.includes(copy.queued) && !queued.includes('role="progressbar"') && !/>0\s?%</u.test(queued));

    /// 2027-01-02：选好的那张开场画面摆在片子将来的位置；片里会说的话折着；唯一的描边按钮是「趁这会儿再做一条」；没有举报
    const more = getLibraryCopy(locale).video.waiting;
    assert.match(html, /data-testid="waiting-frame"[^>]*>\s*<img [^>]*opening\.jpg/u);
    assert.doesNotMatch(waiting(locale, { frameUrl: null }), /waiting-frame|<img /u, "老片没有画面：不摆一块空底");
    assert.match(html, new RegExp(`<details[^>]*data-testid="waiting-lines"[^>]*><summary[\\s\\S]*?${more.lines}[\\s\\S]*?<svg`, "u"), "折着的那一行有箭头");
    assert.ok(html.includes("<li class=\"text-pretty\">Long day?</li>"));
    assert.match(html, new RegExp(`<a[^>]*href="/app/create"[^>]*>${more.meanwhile}</a>`, "u"));
    assert.ok(html.indexOf(more.meanwhile) < html.indexOf('data-testid="cancel-slot"'), "取消排在后面");
    assert.ok(html.indexOf(copy.leave) < html.indexOf(copy.steps.script), "「这页可以关掉」紧跟着进度");
  }
});

test("在做但有事：查不到进度、在确认、自动重来过，都照实说；等久了说等了多久、可以怎么办", () => {
  for (const locale of LOCALES) {
    for (const followState of ["progress_unreachable", "failure_unconfirmed", "restarted"] as const) {
      const html = waiting(locale, { followState, waitingMinutes: 70 });
      assert.match(html, /data-testid="library-waiting-follow"/u);
      assert.doesNotMatch(html, /data-testid="library-waiting-long"/u, "一次只说一件事");
    }
    const long = waiting(locale, { waitingMinutes: 70, elapsedMinutes: 70 });
    assert.match(long, /data-testid="library-waiting-long"[^>]*><span[^>]*>[^<]*70/u);
    assert.doesNotMatch(long, /data-testid="library-waiting-elapsed"/u, "已等多久不说两遍");
  }
});

test("发布这条片：文案和话题可整段复制，各平台的 AI 标识各一行、都带官方页面；没有文案时只剩 AI 标识", () => {
  const post = buildFilmPost({
    language: "en-CA",
    lines: ["Tired of candles that smell like nothing?", "Poured by hand in small batches.", "Light one tonight."],
    brandName: "Maple & Clay",
    cta: "Shop online",
    productName: "Lavender soy candle",
    description: "",
  });
  const text = [post!.caption, post!.hashtags.join(" ")].join("\n\n");
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).post;
    const title = getLibraryCopy(locale).video.postTitle;
    const html = render(locale, React.createElement(PostVideoPanel, { text, language: "en-CA", title, copy }));
    assert.match(html, /<p lang="en-CA"[^>]*data-testid="post-text"/u, "文案标着自己的语言，读屏和输入法才对");
    assert.match(html, new RegExp(`<h2[^>]*>${title}</h2>`, "u"), "这一块有自己的标题");
    assert.ok(html.includes("Maple & Clay · Shop online"));
    assert.ok(html.includes("#MapleClay"));
    assert.ok(html.includes(copy.copy));
    assert.deepEqual(copy.labels.map((label) => label.platform.replace(/、| and | et /u, "+")), ["TikTok", "Instagram+Facebook", "YouTube Shorts"]);
    for (const label of copy.labels) assert.match(label.source, /^https:\/\/(?:ads\.tiktok|transparency\.meta|support\.google)\.com\//u);

    /// 2027-01-02：AI 标签收成一行，各平台怎么开折在里面；官方页面的链接一直有下划线（不只靠颜色）
    const note = render(locale, React.createElement(AiLabelNote, { copy, how: getLibraryCopy(locale).video.labelHow }));
    assert.match(note, /^<details(?![^>]* open)/u);
    assert.ok(note.includes(copy.labelTitle));
    assert.equal(note.match(/<a [^>]*class="[^"]*\bunderline\b[^"]*"/gu)?.length, copy.labels.length);
    assert.doesNotMatch(note, /hover:underline/u);
  }
});

test("英文、法文页面上没有中文；哪种语言都不提供应商的名字", () => {
  const post = buildFilmPost({ language: "en-CA", lines: ["Hello there."], brandName: null, cta: null, productName: null, description: "" });
  const pages = (locale: Locale) => [
    ...FILM_FAILURE_CAUSES.flatMap((cause) => [null, ...FILM_RETRY_BLOCKS].map((retryBlocked) => problem(locale, { cause, retryBlocked }))),
    ...(["planning", "generating", "assembling"] as const).flatMap((stage) => [waiting(locale, { stage, concurrent: 3 }), waiting(locale, { stage, emailed: true, waitingMinutes: 50 })]),
    render(locale, React.createElement(FilmCancelled, { videoId: ID, creditReturned: false, at: new Date(), contactEmail: EMAIL, locale })),
    render(locale, React.createElement(PostVideoPanel, { text: post!.caption, language: "en-CA", title: getLibraryCopy(locale).video.postTitle, copy: getFilmPageCopy(locale).post })),
    render(locale, React.createElement(AiLabelNote, { copy: getFilmPageCopy(locale).post, how: getLibraryCopy(locale).video.labelHow })),
  ];
  const western = LOCALES.filter((locale) => locale !== "zh-CN");
  for (const locale of western) for (const html of pages(locale)) assert.doesNotMatch(html, /\p{Script=Han}/u);
  for (const locale of LOCALES) for (const html of pages(locale)) assert.doesNotMatch(html, /shuyu|runway|byteplus|volcengine|resend/iu);
  /// 整本文案也过一遍：组件里没画出来的那几句同样不许
  for (const locale of western) assert.doesNotMatch(JSON.stringify(getFilmPageCopy(locale)), /\p{Script=Han}/u);
  /// 成品库和成片页新添的那一份：只有语言的名字可以是中文（「中文」这两个字本身）
  for (const locale of western) assert.doesNotMatch(JSON.stringify({ ...getLibraryCopy(locale), languages: null }), /\p{Script=Han}/u);
  for (const locale of LOCALES) assert.doesNotMatch(JSON.stringify(getLibraryCopy(locale)), /shuyu|storyboard|dispatch|pipeline|provider|故事板|派发|额度/iu);
});

test("再做一条：换语言、换开头并成一张小表单；写明这是新的一条、先看新脚本；台词重新写，不说成翻译", () => {
  const counted = { "en-US": /makes a new video.*new script first.*uses one of your videos this month/u, "fr-CA": /crée une nouvelle vidéo.*nouveau scénario.*compte ensuite dans vos vidéos du mois/u, "zh-CN": /新做一条.*先给你看新脚本.*算 1 条/u };
  for (const locale of LOCALES) {
    const copy = getLibraryCopy(locale);
    assert.match(copy.video.ways.anotherIntro, counted[locale], locale);
    assert.doesNotMatch(JSON.stringify(copy.video.ways), /translat|tradui|traduc|翻译/iu, locale);
    const form = (videosLeft: boolean) => render(locale, React.createElement(MakeAnotherForm, { videoId: "order 1", language: "fr-CA", videosLeft, locale, copy: copy.video.ways, languages: copy.languages }));
    const html = form(true);
    /// 这个月的条数用完了：照样带着语言去创作页，但不自己开始写（写完、画完才看到「用完了」，白用一份脚本）
    assert.match(form(false), new RegExp(`<a[^>]*href="/app/create\\?retry=order\\+1&lang=fr-CA"[^>]*>${copy.video.ways.write}</a>`, "u"));
    /// 三种语言都能选，先照这条片自己的语言；开头先是「AI 导演来定」
    const [language, opening] = [...html.matchAll(/<select[\s\S]*?<\/select>/gu)].map((match) => match[0]);
    assert.equal(language.match(/<option/gu)?.length, 3);
    assert.match(language, /<option value="fr-CA" selected="">/u);
    assert.match(opening, new RegExp(`<option value="" selected="">${copy.video.ways.openingAny}</option>`, "u"));
    assert.equal(opening.match(/<option/gu)?.length, 5);
    assert.match(html, new RegExp(`<a[^>]*href="/app/create\\?retry=order\\+1&lang=fr-CA&go=1"[^>]*>${copy.video.ways.write}</a>`, "u"), "一到就开始写脚本");
    const second = html.match(new RegExp(`<a[^>]*>${copy.video.ways.changeFirst}</a>`, "u"))?.[0] ?? "";
    assert.ok(second.includes('href="/app/create?retry=order+1"') && /class="[^"]*\bunderline\b/u.test(second), "想先改东西的那条路：不自己开始；字里的链接有下划线");
  }
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 能再做一条的片才有（样片、别人的片没有）
  assert.match(page, /\{canMakeAnother \? \(\s*<FilmFold id="another" title=\{text\.ways\.another\} note=\{text\.ways\.anotherCost\}>\s*<MakeAnotherForm videoId=\{item\.id\} language=\{item\.speech\.language\}/u);
  /// 「用完了」和创作页是同一个判断
  assert.match(page, /loadVideoQuota\(userId\)\.then\(\(quota\) => \(quota\.limit > 0 && quota\.used >= quota\.limit\) \|\| quota\.filmingUsedUp\)/u);
  assert.match(page, /<MakeAnotherForm[^>]*videosLeft=\{!videosUsedUp\}/u);
});

test("制作过程：系统记得下的每一种情况，三种语言都有话说，不把内部代号露出来", () => {
  const at = new Date("2026-12-31T15:44:00.000Z");
  const seen = new Set<string>();
  for (const briefStatus of ["RENDERING", "QA_REJECTED"] as const) {
    for (const storyboardStatus of ["APPROVED", "FAILED", "GENERATING", "AWAITING_APPROVAL", undefined] as const) {
      for (const jobs of [[], ["SUCCEEDED"], ["RUNNING"], ["FAILED"], ["CANCELLED"], ["SUCCEEDED", "FAILED"]] as const) {
        for (const finalVideoStatus of ["PENDING", "STITCHING", "READY", "FAILED", undefined] as const) {
          for (const hasPlayableVideo of [true, false]) {
            const steps = deriveMakingProcess({
              orderCreatedAt: at,
              briefCreatedAt: at,
              briefStatus,
              storyboardStatus,
              storyboardCreatedAt: at,
              videoJobs: jobs.map((status) => ({ status, submittedAt: at, finishedAt: at })),
              finalVideoStatus,
              hasPlayableVideo,
            });
            /// 每种说法只画一遍就够
            if (steps.every((step) => seen.has(step.summary))) continue;
            for (const step of steps) seen.add(step.summary);
            for (const locale of LOCALES) {
              const html = render(locale, React.createElement(MakingProcessTimeline, { steps, locale }));
              const said = [...html.matchAll(/<p class="text-meta text-muted-foreground">([^<]*)/gu)].map((match) => match[1]!.replace(/ · $/u, ""));
              assert.equal(said.length, steps.length);
              for (const [index, text] of said.entries()) {
                assert.ok(text.trim(), `${locale} 没有「${steps[index]!.summary}」的说法`);
                assert.doesNotMatch(text, /_/u);
                if (locale !== "zh-CN") assert.doesNotMatch(text, /\p{Script=Han}/u);
              }
            }
          }
        }
      }
    }
  }
  assert.equal(seen.size, 17, `见到的说法：${[...seen].sort().join("、")}`);
});

test("进度条：百分号跟着界面语言写，读屏听到的和页面上的一样（服务端画的和浏览器里的也一样）", () => {
  const shown = { "en-US": "42%", "fr-CA": "42\u00a0%", "zh-CN": "42%" };
  for (const locale of LOCALES) {
    const html = waiting(locale);
    assert.ok(html.includes(`aria-valuetext="${shown[locale]}"`), locale);
    assert.ok(html.replace(/aria-valuetext="[^"]*"/gu, "").includes(shown[locale]), locale);
  }
  assert.match(readFileSync("src/components/library/in-progress.tsx", "utf8"), /<Progress value=\{item\.progress\} locale=\{locale\}/u);
});

test("接线：成片页按状态分块、动作按 retryBlocked / 语言来；手机上就地播放，分享和下载跟在成片后面", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(page, /\{ cause: item\.failureCause, retryBlocked: item\.retryBlocked, creditReturned: item\.creditReturned, at: item\.endedAt \}/u);
  assert.match(page, /making !== null && filmEmailsEnabledFor\(/u, "邮件开没开由发邮件的那一份说了算");
  assert.match(readFileSync("src/components/library/film-player.tsx", "utf8"), /<video[\s\S]{0,160}playsInline/u);
  assert.ok(page.indexOf('data-testid="library-player"') < page.indexOf("<ShareVideoButton"));
  /// 重拍在途和重新合成一样：说明在标题下面那一处（播放器外面），页面自己跟上，做好了自己换片
  assert.match(page, /<PageFollower watching=\{making !== null \|\| item\.restitchInFlight \|\| item\.redoInFlight\}/u);
  for (const notice of ["reassembling-notice", "refilming-notice", "change-failed-notice", "redo-failed-notice"]) {
    assert.ok(page.indexOf(`data-testid="${notice}"`) > 0 && page.indexOf(`data-testid="${notice}"`) < page.indexOf('data-testid="library-player"'), notice);
  }
  /// 抖音发布包只给中文片、或者当初就是给抖音做的片。
  /// 2027-01-01：而且只在中文界面里出现——抖音在加拿大用不上，英法界面一律给「发布这条片」（以前给抖音做的片那里什么都没有）
  assert.match(page, /const madeForDouyin = locale === "zh-CN" && item\.targetPlatform === "douyin";/u);
  assert.match(page, /canPost && locale === "zh-CN" && \(madeForDouyin \|\| item\.speech\.language === "zh-CN"\)/u);
  assert.match(page, /const post = canPost && !madeForDouyin\s*\? buildFilmPost\(/u);
  assert.match(page, /\{post \? <PostVideoPanel /u);
  /// 收藏过发布包的地址、换成英法界面再打开：回到这条片，不留在一页中文里
  assert.match(
    readFileSync("src/app/(platform)/app/library/[id]/douyin/page.tsx", "utf8"),
    /if \([^)]*locale !== "zh-CN"[^)]*\) redirect\(/u,
  );

  const srt = readFileSync("src/components/library/subtitle-download-link.tsx", "utf8");
  assert.match(srt, /href=\{getDownloadUrl\(subtitleFileUrl\)\}/u, "字幕按附件下载，手机上不会打开一整页文字");
  const share = readFileSync("src/components/library/share-video-button.tsx", "utf8");
  assert.match(share, /navigator\.canShare\(\{ files:/u, "支持分享文件才摆出来");
  assert.match(share, /if \(!supported\) return downloadInstead;/u, "不支持就是原来的下载");
});

test("换了一条成片，分享按钮手里的旧文件就作废（手机上先取文件、第二下才分享）", () => {
  const button = (videoUrl: string) =>
    ShareVideoButton({ videoUrl, fileStem: "clay-mug-en-15s", madeAt: "2027-01-01T15:00:00Z", copy: {} as never, download: null, downloadInstead: null });
  assert.notEqual(button("https://blob.example/old.mp4").key, button("https://blob.example/new.mp4").key);
});

test("换字幕、Logo、落款的表单：和创作页同一套开关；有 Logo 才摆右上角那一格，没有就说去哪儿存；做的时候锁住、说正在做", () => {
  const form = (locale: Locale, over: { cornerLogo?: boolean; logoUrl?: string; brandName?: string; updating?: boolean; changeFailed?: boolean; aiLabelInFile?: boolean } = {}) => {
    const copy = getPlatformCopy(locale).library;
    return render(
      locale,
      React.createElement(ChangeForm, {
        briefId: "brief-1",
        locale,
        defaults: {
          captions: { enabled: true, style: "plain", language: "en-CA", position: "bottom", exportSrt: true },
          bgm: { trackId: "none", volume: 0 },
          nativeMusic: true,
          signoff: { enabled: true, brandName: over.brandName ?? "Maple & Clay", cta: "Shop online 🎁" },
          cornerLogo: over.cornerLogo,
        },
        spokenLanguage: "en-CA",
        brands: [{ id: "b1", name: "Maple & Clay", brandName: "Maple & Clay", cta: "", logoUrl: over.logoUrl ?? "https://blob.example/logo.png", logoAssetId: "logo-1", isDefault: true }],
        shopName: "Maple & Clay Studio",
        aiLabelInFile: over.aiLabelInFile ?? false,
        picture: "https://blob.example/opening.jpg",
        aspectRatio: "9:16",
        firstLine: "Long day?",
        videoUrl: "https://blob.example/old.mp4",
        updating: over.updating ?? false,
        changeFailed: over.changeFailed ?? false,
        copy: {
          submit: copy.restitchSubmit,
          submitting: copy.restitchSubmitting,
          updating: copy.restitchUpdating,
          started: copy.restitchStarted,
          done: copy.restitchDone,
          watch: copy.restitchWatch,
          failed: copy.restitchFailed,
          changeFailed: copy.changeFailed,
          nothingChanged: getLibraryCopy(locale).video.ways.nothingChanged,
        },
      }),
    );
  };
  /// 右上角 Logo 的那颗开关
  const corner = (html: string) => /<input\b[^>]*data-testid="finishing-corner-logo"[^>]*>/u.exec(html)?.[0] ?? "";
  for (const locale of LOCALES) {
    const finishing = FINISHING_COPY[locale];
    const html = form(locale);
    assert.ok(corner(html) && html.includes(finishing.cornerLogo.name), locale);
    assert.ok(html.includes(">🎁</bdi>"), `${locale}：落款里上不了画面的字先说出来`);
    /// 没存过 Logo：不摆那一格，说去「品牌」页存（标题里写着 Logo，不能让人找不到）
    const bare = form(locale, { logoUrl: "" });
    assert.equal(corner(bare), "");
    assert.match(bare, /data-testid="finishing-no-logo"[\s\S]*?href="\/app\/brands"/u);
    /// 文件里带没带「AI 生成」小字：做好之后改不了，只说带没带
    const plain = (markup: string) => markup.replaceAll("&quot;", '"');
    assert.ok(plain(html).includes(finishing.aiLabel.absent) && plain(form(locale, { aiLabelInFile: true })).includes(finishing.aiLabel.carried), locale);
    assert.doesNotMatch(html, /data-testid="post-target"/u, "「发到哪里」是开拍前定的");
  }
  assert.doesNotMatch(corner(form("en-US")), /checked/u);
  assert.match(corner(form("en-US", { cornerLogo: true })), /checked/u);

  /// 2027-01-01：按下「更新」之后表单整块消失，页面往上跳，商家不知道交出去没有。现在留在原处、锁住，说正在做
  for (const locale of LOCALES) {
    const { restitchUpdating, restitchStarted, restitchSubmit, changeFailed } = getPlatformCopy(locale).library;
    const working = form(locale, { updating: true });
    const controls = working.match(/<(?:input|select)\b[^>]*>/gu) ?? [];
    assert.ok(controls.length >= 5 && controls.every((control) => / disabled=""/u.test(control)), `${locale}：做的时候改不了`);
    const button = /<button\b[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/u.exec(working)?.[0] ?? "";
    assert.ok(button.includes(restitchUpdating) && button.includes('aria-disabled="true"') && !button.includes(' disabled=""'), `${locale}：焦点留在按钮上`);
    assert.ok(working.includes(restitchStarted), locale);
    /// 打开页面时就没在做：不说「已开始」，也不在这里重复标题下面那句「没改成」
    const idle = form(locale, { changeFailed: true });
    const idleButton = /<button\b[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/u.exec(idle)?.[0] ?? "";
    assert.ok(idle.includes(restitchSubmit) && !idle.includes(restitchStarted) && !idle.includes(changeFailed), locale);
    /// 2027-01-02：什么都没改时按钮也不发灰（以前一直灰着、不说为什么）：按下去说差什么
    assert.ok(idleButton && !/\s(?:aria-)?disabled=/u.test(idleButton), `${locale}：「更新成片」不发灰`);
  }
});

test("重拍之前：只有这份上限比这个月还能做的新片更紧时才说还剩几次；一次都没有了就不摆按钮；内部账号不说", () => {
  const panel = (locale: Locale, over: Partial<React.ComponentProps<typeof SegmentRedoPanel>> = {}) =>
    render(
      locale,
      React.createElement(SegmentRedoPanel, {
        videoId: ID,
        briefId: "brief-1",
        segments: [{ segmentIndex: 0, durationSec: 30, redo: "none", redoJobId: null, redoCause: null, canRedo: true }],
        redoInFlight: false,
        left: null,
        exhausted: false,
        noteMax: 200,
        contactEmail: EMAIL,
        /// 这里只看那几句，别的文案都当空的
        copy: new Proxy({} as React.ComponentProps<typeof SegmentRedoPanel>["copy"], { get: (_, key) => (key === "pick" ? "PICK" : "") }),
        ...over,
      }),
    );
  /// 改之前写的是「这个月还能做 6 条」，旁边的侧栏写着「还剩 3 条」：她永远做不了 6 条
  const said: Record<Locale, string> = {
    "zh-CN": "这个月新做和重拍加起来，还能做 2 次。",
    "en-US": "You can start 2 more new videos or remakes this month.",
    "fr-CA": "Vous pouvez encore faire 2\u00a0vidéos ce mois-ci, nouvelles ou refaites.",
  };
  for (const locale of LOCALES) {
    const { redoLeft } = getPlatformCopy(locale).library;
    assert.equal(plural(locale, 2, redoLeft), said[locale]);
    assert.doesNotMatch(plural(locale, 1, redoLeft), /\{n\}/u);
    assert.ok(panel(locale, { left: said[locale] }).includes(`data-testid="redo-left">${said[locale]}</p>`), locale);
    const roomy = panel(locale);
    assert.ok(!roomy.includes("redo-left") && roomy.includes(">PICK</button>"), locale);
    /// 一次都没有了：只剩那句话和怎么才能再多做，不摆一颗按下去必定被拒的按钮
    const none = panel(locale, { left: "NONE LEFT", exhausted: true });
    assert.ok(none.includes("NONE LEFT") && !none.includes("PICK") && none.includes(`mailto:${EMAIL}`), locale);
  }
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(page, /showsRedo && !isQuotaExemptSession\(session\) \? loadTightFilmingAllowance\(userId\)\.catch\(\(\) => null\) : null,/u);
  assert.match(page, /CUSTOMER_ERROR_COPY\[locale\]\.FILMING_LIMIT_REACHED/u, "一条都做不了时说用完了，不说「还能做 0 条」");
  assert.match(page, /left=\{redoLeft\}\s*exhausted=\{filmingLeft === 0\}/u);
});

test("重拍没做成之后，不再留着「已经开始」那句话", () => {
  const panel = readFileSync("src/components/library/segment-redo-panel.tsx", "utf8");
  /// 改之前：没做成的说明底下还写着「已经开始，做好后这里会自动换成新的」
  assert.match(panel, /\{feedback && \(feedback\.tone === "fault" \|\| redoInFlight \|\| disabled\) \? \(/u);
});

test("等久了：第一句用提醒的颜色、后面照常写；取消紧跟在这段话下面；不写百分之几，进度条留着", () => {
  for (const locale of LOCALES) {
    const long = waiting(locale, { waitingMinutes: 77, elapsedMinutes: 77, progress: 77, check: React.createElement("button", { "data-testid": "check-slot" }, "check") });
    const paragraph = /<p[^>]*data-testid="library-waiting-long"[^>]*>([\s\S]*?)<\/p>/u.exec(long)?.[1] ?? "";
    const [, first = "", rest = ""] = /^<span class="font-medium text-gold">([^<]*)<\/span>([\s\S]*)$/u.exec(paragraph) ?? [];
    assert.ok(first.includes("77") && rest.trim().length > 20, `${locale}：${paragraph}`);
    assert.equal(/^\s/u.test(rest.replace(/^<!-- -->/u, "")), locale !== "zh-CN", `${locale}：中文的句号后面不再空一格`);
    assert.ok(long.indexOf("</p>", long.indexOf("library-waiting-long")) < long.indexOf('data-testid="cancel-slot"'));
    assert.ok(long.indexOf('data-testid="cancel-slot"') < long.indexOf('role="progressbar"'), "取消就在那段话下面，不在最底下");
    assert.equal(long.split('data-testid="cancel-slot"').length, 2);
    assert.ok(long.includes('role="progressbar"') && !/>77\s?%</u.test(long), "进度条留着，数字不写");
    /// 「趁这会儿再做一条」和「现在查一次进度」在同一行里
    assert.match(long, /<div class="flex flex-wrap items-center gap-x-2 gap-y-1"><a [^>]*href="\/app\/create"[\s\S]*?<\/a><button data-testid="check-slot"/u);
    /// 平常的等待：取消在最下面，百分之几照写
    const usual = waiting(locale);
    assert.ok(usual.indexOf('data-testid="cancel-slot"') > usual.indexOf("/app/create") && />42\s?%</u.test(usual.replaceAll("\u00a0", " ")));
  }
});

test("取消、重拍、更新、重试之后页面一定跟上：都走同一份重读；React 漏掉的那一次重画由根布局里的小组件补上", () => {
  assert.match(readFileSync("src/app/layout.tsx", "utf8"), /<StuckPageNudge \/>/u);
  const nudge = readFileSync("src/components/providers/stuck-page-nudge.tsx", "utf8");
  assert.match(nudge, /const EVERY_MS = 1_000;/u);
  assert.match(nudge, /if \(!document\.hidden\) nudge\(\);/u, "页面没在看就不推");
  assert.match(nudge, /return \(\) => window\.clearInterval\(timer\);/u);
  /// 成品库和询盘页的动作都走这一份
  const users = ["src/components/library", "src/components/leads"].flatMap((dir) =>
    readdirSync(dir).filter((name) => readFileSync(`${dir}/${name}`, "utf8").includes("router.refresh(")),
  );
  assert.deepEqual(users, [], "连定时跟上的那个组件（page-follower）也走同一份");
  assert.match(readFileSync("src/components/library/page-follower.tsx", "utf8"), /const \{ refreshPage \} = usePageRefresh\(\);/u);
});

test("成品库的组件不把接口原文直接显示出来：那是中文的，也可能带内部说法", () => {
  const files = ["src/components/library", "src/components/products", "src/components/exchange"].flatMap((dir) =>
    readdirSync(dir).filter((name) => name.endsWith(".tsx") || name.endsWith(".ts")).map((name) => `${dir}/${name}`),
  );
  assert.ok(files.length > 20);
  for (const file of files) {
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /\b(?:payload|body|json|result|data|response)\??\.(?:error|message)\b|\berror\.message\b|\breason\.message\b/u,
      file,
    );
  }
});

test("折着的一栏只会自己打开，不会自己合上；只跟着在它里面订的事走", () => {
  /// 改之前：`open` 直接交给 <details>，免费的改动一做完它变回 false，商家正看着的那一栏合上，页面跳了六百像素
  const fold = readFileSync("src/components/library/film-fold.tsx", "utf8");
  assert.match(fold, /useEffect\(\(\) => \{\s*if \(open && fold\.current\) fold\.current\.open = true;\s*\}, \[open\]\);/u);
  /// 属性只跟着第一次画出来时的值：之后 `open` 变回 false，React 不碰它
  assert.match(fold, /const \[openAtFirst\] = useState\(open\);/u);
  assert.match(fold, /<details ref=\{fold\} id=\{id\} open=\{openAtFirst \|\| undefined\}/u);
  /// 里面有事正在发生的那一栏，服务端画出来就是开着的：不等脚本跑完再弹开，把下面的内容顶下去
  const drawn = (open: boolean) => renderToStaticMarkup(React.createElement(FilmFold, { id: "again", title: "Film it again", open } as React.ComponentProps<typeof FilmFold>, "body"));
  assert.match(drawn(true), /<details id="again" open=""/u);
  assert.doesNotMatch(drawn(false), /<details[^>]*\sopen/u);
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 重拍出来的新画面最后也要合成一遍：那是另一栏订的，「换字幕」那一栏不跟着打开，也不说「已开始」
  assert.match(page, /const changing = item\.restitchInFlight && !item\.redoInFlight;/u);
  assert.match(page, /<FilmFold id="change"[^>]*open=\{changing\}>/u);
  assert.match(page, /updating=\{changing\}\s*remakingNote=\{item\.redoInFlight \? copy\.redoInFlightHint : null\}/u);
  assert.match(page, /<FilmFold id="again"[^>]*open=\{item\.redoInFlight \|\| redoFailed !== null\}>/u);
  /// 做完了，按钮旁边一句看得见的话和回到片子的链接；三种语言都有
  const form = readFileSync("src/components/library/change-form.tsx", "utf8");
  assert.match(form, /\{replaced \? \(\s*<>\s*\{copy\.done\}\{sentenceGap\(locale\)\}\s*<a href="#film"/u);
  const ready = { "en-US": "The new version is ready.", "fr-CA": "La nouvelle version est prête.", "zh-CN": "新的一版做好了。" };
  for (const locale of LOCALES) assert.equal(getPlatformCopy(locale).library.restitchDone, ready[locale]);
  /// 服务端说这条片和页面上看到的不一样了（409）：替她重读，不叫她自己刷新
  assert.match(form, /if \(response\.status === 409\) refreshPage\(\);/u);
});

test("片子做好的那一下：播放器淡进来、播放钮最后到；平常打开页面不这样；开着「减少动态」只把片子滚到眼前", () => {
  const status = readFileSync("src/components/library/film-status.tsx", "utf8");
  assert.match(status, /if \(previous\.current\.startsWith\("making:"\) && state\.startsWith\("video:"\)\) arrive\(\);/u);
  const arrive = status.slice(status.indexOf("function arrive()"), status.indexOf("/**", status.indexOf("function arrive()")));
  assert.ok(arrive.indexOf("scrollIntoView") < arrive.indexOf("prefers-reduced-motion") && arrive.indexOf("prefers-reduced-motion") < arrive.indexOf(".animate("));
  assert.match(arrive, /\[\{ opacity: 0 \}, \{ opacity: 1 \}\], \{ duration: 300, easing \}/u);
  assert.match(arrive, /transform: "scale\(\.92\)"[\s\S]*?\{ duration: 200, delay: 200, easing, fill: "backwards" \}/u);
  assert.doesNotMatch(status, /\.play\(\)|autoplay/iu, "不自己开始放");
});

test("标题两行以内，片子和播放钮整个在第一屏里；13px 的说明不拉得太宽；中文的两句话之间不多一个空格", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(page, /<h1 id=\{FILM_TITLE_ID\} tabIndex=\{-1\} className="line-clamp-2 max-w-\[44rem\] text-balance text-title font-semibold[^"]*" title=\{heading\}>/u);
  assert.doesNotMatch(page, /100svh-13rem/u);
  assert.equal(page.match(/\(100svh-15rem\)/gu)?.length, 3);
  for (const id of ["ai-label-in-file", "bgm-attribution"]) assert.match(page, new RegExp(`max-w-\\[64ch\\][^"]*" data-testid="${id}"`, "u"));
  assert.doesNotMatch(page, /\{" "\}|\.join\(" "\)(?!\]\.filter)/u, "句子和句子、句子和链接之间照语言接（sentences / sentenceGap）");
  assert.equal(sentenceGap("zh-CN"), "");
  assert.equal(sentenceGap("en-US"), " ");
  assert.equal(sentenceGap("fr-CA"), " ");
  /// 「再试一次」算不算条数：那句话自己说清主语
  assert.equal(getFilmPageCopy("en-US").problem.retryCost, "Trying again counts toward your videos this month only if it works.");
});

test("评价：满意 / 不满意和几个原因用全站同一个「选中」的样子，不自己配颜色", () => {
  const panel = readFileSync("src/components/library/video-feedback-panel.tsx", "utf8");
  assert.equal(panel.match(/variant="outline"\s*aria-pressed=/gu)?.length, 3);
  assert.doesNotMatch(panel, /border-success|border-danger|variant=\{[^}]*"secondary"/u);
  assert.match(panel, /\{selected \? <Check aria-hidden \/> : null\}/u);
  assert.match(panel, /<ThumbsUp fill=\{choice === "up" \? "currentColor" : "none"\}/u);
});

test("「去看看」落在片子上；播放器叫这条片的名字；做于哪一刻的标签配一个光秃秃的钟点也读得通", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 改之前 #film 收不了焦点：点了链接，焦点掉到 <body>，Safari 和读屏从页面最上面重来
  assert.match(page, /id="film"\s*tabIndex=\{-1\}/u);
  /// 改之前按了播放，焦点在一个没有名字的 video 上
  assert.match(page, /<FilmPlayer key=\{item\.videoUrl\}[^>]*title=\{heading\}/u);
  const player = renderToStaticMarkup(React.createElement(FilmPlayer, { src: "https://blob.example/a.mp4", title: "Stoneware mug", playLabel: "Play", fallback: "" }));
  assert.match(player, /<video[^>]*aria-label="Stoneware mug"/u);
  /// 当天做的片只写钟点：« Créée le 3 h 07 » 不是法语
  assert.equal(getLibraryCopy("fr-CA").video.details.made, "Création");
  for (const locale of LOCALES) assert.doesNotMatch(getLibraryCopy(locale).video.details.made, /\b(?:le|on|at)$/u, locale);
});
