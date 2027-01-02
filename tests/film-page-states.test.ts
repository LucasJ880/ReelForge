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
import { plural } from "@/i18n/format";
import { filmContactHref, filmCreditText, filmProblemText, getFilmPageCopy } from "@/i18n/film-page-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { FilmCancelled, FilmProblem } from "@/components/library/film-problem";
import { FilmWaiting } from "@/components/library/film-waiting";
import { MakingProcessTimeline } from "@/components/library/making-process-timeline";
import { PostVideoPanel } from "@/components/library/post-video-panel";
import { RestitchForm } from "@/components/library/restitch-form";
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

/// 额度退过一次，再试时又算上：以前哪一页都没写，商家月底才发现少了一条
test("再试一次要算额度：没做成那一页写在按钮底下，成品库写在那一栏的说明里，一栏只说一遍", () => {
  const counts = { "zh-CN": /算 1 条.*没做成就不算/u, "en-US": /counts (?:as one of|toward) your videos/u, "fr-CA": /compte dans vos vidéos du mois/u };
  for (const locale of LOCALES) {
    assert.match(getFilmPageCopy(locale).problem.retryCost, counts[locale]);
    assert.match(getPlatformCopy(locale).library.sectionFailedHint, counts[locale]);
  }
  const library = readFileSync("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.doesNotMatch(library, /retryCost/u);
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
      assert.ok(html.includes(getPlatformCopy(locale).library.makeAnother));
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
    assert.equal(label({ retryBlocked: "retired_route" }), getPlatformCopy(locale).library.makeAnother);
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

test("在做：现在哪一步、已等多久和一般多久、能不能离开；邮件真会发才说会发邮件", () => {
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).waiting;
    const library = getPlatformCopy(locale).library;
    const html = waiting(locale);
    for (const text of [copy.making, library.waitingGenerating, library.waitingElapsed.replace("{n}", "6"), copy.leave, "42%"]) {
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
    assert.ok(queued.includes(copy.queued) && !queued.includes("0%"));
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
    assert.match(long, /data-testid="library-waiting-long"[^>]*>[^<]*70/u);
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
  for (const locale of LOCALES) {
    const copy = getFilmPageCopy(locale).post;
    const html = render(locale, React.createElement(PostVideoPanel, { post, language: "en-CA", copy }));
    assert.match(html, /<p lang="en-CA"[^>]*data-testid="post-text"/u, "文案标着自己的语言，读屏和输入法才对");
    assert.ok(html.includes("Maple & Clay · Shop online"));
    assert.ok(html.includes("#MapleClay"));
    assert.ok(html.includes(copy.copy));
    assert.deepEqual(copy.labels.map((label) => label.platform.replace(/、| and | et /u, "+")), ["TikTok", "Instagram+Facebook", "YouTube Shorts"]);
    for (const label of copy.labels) assert.match(label.source, /^https:\/\/(?:ads\.tiktok|transparency\.meta|support\.google)\.com\//u);

    const empty = render(locale, React.createElement(PostVideoPanel, { post: null, language: "en-CA", copy }));
    assert.doesNotMatch(empty, /data-testid="post-text"/u);
    assert.ok(!empty.includes(copy.copy));
    assert.ok(empty.includes(copy.labelTitle));
  }
});

test("英文、法文页面上没有中文；哪种语言都不提供应商的名字", () => {
  const post = buildFilmPost({ language: "en-CA", lines: ["Hello there."], brandName: null, cta: null, productName: null, description: "" });
  const pages = (locale: Locale) => [
    ...FILM_FAILURE_CAUSES.flatMap((cause) => [null, ...FILM_RETRY_BLOCKS].map((retryBlocked) => problem(locale, { cause, retryBlocked }))),
    ...(["planning", "generating", "assembling"] as const).flatMap((stage) => [waiting(locale, { stage, concurrent: 3 }), waiting(locale, { stage, emailed: true, waitingMinutes: 50 })]),
    render(locale, React.createElement(FilmCancelled, { videoId: ID, creditReturned: false, at: new Date(), contactEmail: EMAIL, locale })),
    render(locale, React.createElement(PostVideoPanel, { post, language: "en-CA", copy: getFilmPageCopy(locale).post })),
  ];
  const western = LOCALES.filter((locale) => locale !== "zh-CN");
  for (const locale of western) for (const html of pages(locale)) assert.doesNotMatch(html, /\p{Script=Han}/u);
  for (const locale of LOCALES) for (const html of pages(locale)) assert.doesNotMatch(html, /shuyu|runway|byteplus|volcengine|resend/iu);
  /// 整本文案也过一遍：组件里没画出来的那几句同样不许
  for (const locale of western) assert.doesNotMatch(JSON.stringify(getFilmPageCopy(locale)), /\p{Script=Han}/u);
});

test("换成另一种官方语言再做一条：每种界面语言都写明再做哪一种、多算一条；台词重新写，不说成翻译", () => {
  const counted = { "en-US": /uses one more of your videos this month/u, "fr-CA": /compte comme une vidéo de plus ce mois-ci/u, "zh-CN": /多用掉本月的 1 条/u };
  const named = {
    "en-US": { "en-CA": /English/u, "fr-CA": /French/u },
    "fr-CA": { "en-CA": /anglaise/u, "fr-CA": /française/u },
    "zh-CN": { "en-CA": /英语/u, "fr-CA": /法语/u },
  };
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).library;
    assert.match(copy.otherLanguageHint, counted[locale], locale);
    assert.doesNotMatch(copy.otherLanguageHint, /translat|tradui|traduc|翻译/iu, locale);
    for (const language of ["en-CA", "fr-CA"] as const) assert.match(copy.otherLanguage[language], named[locale][language]);
  }
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 能再做一条的片才有（样片、别人的片没有）；两种都给还是只给一种，由片子自己的台词语言定，和界面语言无关
  assert.match(page, /\{canMakeAnother \? \([\s\S]{0,1200}data-testid="other-language"/u);
  assert.match(page, /otherOfficialLanguages\(item\.speech\.language\)\.map/u);
  assert.match(page, /href=\{otherLanguageHref\(item\.id, language\)\}/u);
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
              const said = [...html.matchAll(/<p class="text-meta leading-relaxed text-muted-foreground">([^<]*)<\/p>/gu)].map((match) => match[1]!);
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
  assert.match(readFileSync("src/app/(platform)/app/library/page.tsx", "utf8"), /<Progress value=\{row\.progress\} locale=\{locale\}/u);
});

test("接线：成片页按状态分块、动作按 retryBlocked / 语言来；手机上就地播放，分享和下载跟在成片后面", () => {
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(page, /retryBlocked=\{item\.retryBlocked\}/u);
  assert.match(page, /await filmEmailsEnabledFor\(/u, "邮件开没开由发邮件的那一份说了算");
  assert.match(page, /<video[\s\S]{0,120}playsInline/u);
  assert.ok(page.indexOf('data-testid="library-player"') < page.indexOf("<ShareVideoButton"));
  /// 重拍在途和重新合成一样：说明放在播放器外面，页面自己刷新，做好了自己换片
  assert.match(page, /\) : canAct && item\.redoInFlight \? \(\s*<div className="w-full max-w-sm" data-testid="refilming-notice">\s*<ProcessingRefresher \/>/u);
  assert.ok(page.indexOf('data-testid="refilming-notice"') < page.indexOf('data-testid="library-player"'));
  /// 抖音发布包只给中文片、或者当初就是给抖音做的片。
  /// 2027-01-01：而且只在中文界面里出现——抖音在加拿大用不上，英法界面一律给「发布这条片」（以前给抖音做的片那里什么都没有）
  assert.match(page, /const madeForDouyin = locale === "zh-CN" && item\.targetPlatform === "douyin";/u);
  assert.match(page, /canPost && locale === "zh-CN" && \(madeForDouyin \|\| item\.speech\.language === "zh-CN"\)/u);
  assert.match(page, /canPost && !madeForDouyin \? <PostVideoPanel/u);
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
    ShareVideoButton({ videoUrl, filename: "Clay mug.mp4", copy: {} as never, download: null, downloadInstead: null });
  assert.notEqual(button("https://blob.example/old.mp4").key, button("https://blob.example/new.mp4").key);
});

test("只重新合成的表单：品牌里有 Logo 才摆右上角那一格，勾没勾照这条片的来；落款里上不了画面的字先说出来", () => {
  const form = (locale: Locale, over: { cornerLogo?: boolean; logoUrl?: string | null; brandName?: string; updating?: boolean; changeFailed?: boolean } = {}) => {
    const copy = getPlatformCopy(locale).library;
    return render(
      locale,
      React.createElement(RestitchForm, {
        briefId: "brief-1",
        locale,
        defaults: {
          captions: { enabled: true, style: "plain", language: "en-CA", position: "bottom", exportSrt: true },
          bgm: { trackId: "none", volume: 0 },
          nativeMusic: true,
          signoff: { enabled: true, brandName: over.brandName ?? "Maple & Clay", cta: "Shop online 🎁" },
          cornerLogo: over.cornerLogo,
        },
        signoffSuggestion: { brandName: "Maple & Clay", cta: null, logoUrl: over.logoUrl === undefined ? "https://blob.example/logo.png" : over.logoUrl },
        signoffCopy: copy.signoff,
        videoUrl: "https://blob.example/old.mp4",
        updating: over.updating ?? false,
        changeFailed: over.changeFailed ?? false,
        copy: {
          title: copy.restitchTitle,
          hint: copy.restitchHint,
          submit: copy.restitchSubmit,
          submitting: copy.restitchSubmitting,
          updating: copy.restitchUpdating,
          started: copy.restitchStarted,
          done: copy.restitchDone,
          watch: copy.restitchWatch,
          failed: copy.restitchFailed,
          changeFailed: copy.changeFailed,
          repackageHint: copy.restitchRepackageHint,
        },
      }),
    );
  };
  const corner = (html: string) => /data-testid="restitch-corner-logo"[\s\S]*?<\/label>/u.exec(html)?.[0] ?? "";
  for (const [locale, toggle, left] of [
    ["en-US", "Logo in the top-right corner", "Can't be shown in the video, so it is left out:"],
    ["fr-CA", "Logo dans le coin supérieur droit", "Ne peut pas s'afficher dans la vidéo et sera retiré\u00a0:"],
    ["zh-CN", "右上角挂 Logo", "片子里显示不出来，会去掉："],
  ] as const) {
    const html = form(locale);
    assert.ok(corner(html).includes(toggle), locale);
    assert.ok(html.includes(left) && html.includes(">🎁</bdi>"), locale);
    assert.equal(html.split(left).length, 2, "品牌名没有问题，只提醒一次");
  }
  assert.doesNotMatch(corner(form("en-US")), /checked/u);
  assert.match(corner(form("en-US", { cornerLogo: true })), /checked/u);
  assert.equal(corner(form("en-US", { logoUrl: null })), "", "没有 Logo 图，挂不了");
  /// 一个字都画不出来的品牌名：提醒去掉了什么，并且要求填一个
  const korean = form("en-US", { brandName: "서울마트" });
  assert.ok(korean.includes(">서울마트</bdi>") && korean.includes(getPlatformCopy("en-US").library.signoff.brandRequired));

  /// 2027-01-01：按下「更新」之后表单整块消失，页面往上跳，商家不知道交出去没有。现在留在原处、锁住，说正在做
  for (const locale of ["en-US", "fr-CA", "zh-CN"] as const) {
    const { restitchUpdating, restitchStarted, restitchSubmit, changeFailed } = getPlatformCopy(locale).library;
    const working = form(locale, { updating: true });
    const controls = working.match(/<(?:input|select)\b[^>]*>/gu) ?? [];
    assert.ok(controls.length >= 5 && controls.every((control) => / disabled=""/u.test(control)), `${locale}：做的时候改不了`);
    const button = /<button\b[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/u.exec(working)?.[0] ?? "";
    assert.ok(button.includes(restitchUpdating) && button.includes('aria-disabled="true"') && !button.includes(' disabled=""'), `${locale}：焦点留在按钮上`);
    assert.ok(working.includes(restitchStarted), locale);
    /// 打开页面时就没在做：不说「已开始」，也不在这里重复舞台上那句「没改成」
    const idle = form(locale, { changeFailed: true });
    assert.ok(idle.includes(restitchSubmit) && !idle.includes(restitchStarted) && !idle.includes(changeFailed), locale);
  }
});

test("重拍之前说清还能做几条：剩得不多时写在说明下面，宽裕时不摆数字；内部账号不说", () => {
  const panel = (locale: Locale, left: string | null) =>
    render(
      locale,
      React.createElement(SegmentRedoPanel, {
        videoId: ID,
        briefId: "brief-1",
        segments: [{ segmentIndex: 0, durationSec: 30, redo: "none", redoJobId: null, redoCause: null, canRedo: true }],
        redoInFlight: false,
        left,
        noteMax: 200,
        contactEmail: EMAIL,
        /// 这里只看那一句，别的文案都当空的
        copy: new Proxy({} as React.ComponentProps<typeof SegmentRedoPanel>["copy"], { get: () => "" }),
      }),
    );
  const said: Record<Locale, readonly [string, string]> = {
    "zh-CN": ["这个月还能拍 1 条，新拍和重拍都算。", "这个月还能拍 2 条，新拍和重拍都算。"],
    "en-US": ["You can make 1 more video this month, new ones and remakes together.", "You can make 2 more videos this month, new ones and remakes together."],
    "fr-CA": ["Vous pouvez encore créer 1\u00a0vidéo ce mois-ci, nouvelles et refaites confondues.", "Vous pouvez encore créer 2\u00a0vidéos ce mois-ci, nouvelles et refaites confondues."],
  };
  for (const locale of LOCALES) {
    const { redoLeft } = getPlatformCopy(locale).library;
    assert.deepEqual([1, 2].map((count) => plural(locale, count, redoLeft)), said[locale]);
    assert.ok(panel(locale, said[locale][1]).includes(`data-testid="redo-left">${said[locale][1]}</p>`), locale);
    assert.ok(!panel(locale, null).includes("redo-left"), locale);
  }
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  assert.match(page, /canRedoSegment && !isQuotaExemptSession\(session\)\s*\? await loadTightFilmingAllowance\(session\.user\.id\)\.catch\(\(\) => null\)/u);
  assert.match(page, /CUSTOMER_ERROR_COPY\[locale\]\.FILMING_LIMIT_REACHED/u, "一条都做不了时说用完了，不说「还能做 0 条」");
  assert.match(page, /left=\{redoLeft\}/u);
});

test("取消、重拍、更新、重试之后页面一定跟上：都走同一份重读；React 漏掉的那一次重画由根布局里的小组件补上", () => {
  assert.match(readFileSync("src/app/layout.tsx", "utf8"), /<StuckPageNudge \/>/u);
  const nudge = readFileSync("src/components/providers/stuck-page-nudge.tsx", "utf8");
  assert.match(nudge, /const EVERY_MS = 1_000;/u);
  assert.match(nudge, /if \(!document\.hidden\) nudge\(\);/u, "页面没在看就不推");
  assert.match(nudge, /return \(\) => window\.clearInterval\(timer\);/u);
  /// 成品库和询盘页的动作都走这一份；只有定时刷新的那个组件自己调
  const users = ["src/components/library", "src/components/leads"].flatMap((dir) =>
    readdirSync(dir).filter((name) => readFileSync(`${dir}/${name}`, "utf8").includes("router.refresh(")),
  );
  assert.deepEqual(users, ["processing-refresher.tsx"]);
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
