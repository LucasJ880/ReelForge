/**
 * 创作页的渲染夹具：整页、故事板面板、大按钮那一条，各给一份填好的缺省值，测试只写自己关心的那几项。
 * 只有静态渲染（不跑 effect、不点按钮）；点下去会发生什么，由 src/lib/create/ 里的纯函数测试守。
 */
import { readdirSync, readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { I18nProvider } from "../../src/i18n/I18nProvider";
import type { Locale } from "../../src/i18n/config";
import { CreateActionBar } from "../../src/components/video-generation/create-action-bar";
import {
  StoryboardWorkflowPanel,
  type StoryboardFrameView,
  type StoryboardRunView,
} from "../../src/components/video-generation/storyboard-workflow-panel";
import { StreamlinedVideoStudio } from "../../src/components/video-generation/streamlined-video-studio";
import { CAPABILITY_KEYS, resolveCapabilities, type CapabilityRecord } from "../../src/lib/capabilities/registry";
import { DEFAULT_CREATE_OPTIONS } from "../../src/lib/create/create-draft";
import { productPhotoAsset } from "../../src/lib/create/product-photo";
import type { DirectorScriptView } from "../../src/lib/video-generation/director-line-policy";

/** 创作页这一摊的全部源码（页面、各块界面、背后的纯函数）：查「哪里都不许出现」的东西用。 */
export function createPageSource(): string {
  const files = ["src/components/video-generation", "src/lib/create"].flatMap((folder) =>
    readdirSync(folder).filter((name) => /\.tsx?$/u.test(name)).map((name) => `${folder}/${name}`),
  );
  return ["src/app/(platform)/app/create/page.tsx", ...files].map((file) => readFileSync(file, "utf8")).join("\n");
}

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

/** 渲染成商家看到的字：把 React 转义过的引号换回来，方便直接比句子。 */
export function renderApp(locale: Locale, element: React.ReactElement, address = "/app/create"): string {
  const url = new URL(address, "https://aivora.example");
  const wrap = (Context: React.Context<never>, value: unknown, child: React.ReactElement) =>
    React.createElement(Context.Provider, { value: value as never }, child);
  const page = React.createElement(I18nProvider, { initialLocale: locale } as React.ComponentProps<typeof I18nProvider>, element);
  return renderToStaticMarkup(
    wrap(AppRouterContext as never, router,
      wrap(PathnameContext as never, url.pathname,
        wrap(SearchParamsContext as never, url.searchParams, page))),
  )
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}

export const PHOTO = productPhotoAsset(
  { id: "asset-1", url: "https://blob.example/mug.jpg", mimeType: "image/jpeg", width: 1200, height: 1600 },
  0,
);

type StudioProps = React.ComponentProps<typeof StreamlinedVideoStudio>;

/** 所有 AI 能力都配好了；`records` 里写这会儿哪几项不正常。 */
export function capabilities(records: CapabilityRecord[]): StudioProps["capabilities"] {
  return resolveCapabilities({
    records,
    configured: Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, true])) as Record<(typeof CAPABILITY_KEYS)[number], boolean>,
    now: new Date("2027-01-01T12:00:00.000Z"),
  });
}

export function renderCreatePage(locale: Locale, over: Partial<StudioProps> = {}): string {
  const props: StudioProps = {
    userId: "user-1",
    origin: "blank",
    initial: { prompt: "", photos: [], options: DEFAULT_CREATE_OPTIONS },
    loadedFrom: null,
    machineTaskId: null,
    resume: null,
    recentSources: [],
    brandPackages: [],
    logoUrl: null,
    forceOnboarding: false,
    returningUser: false,
    capabilities: capabilities([]),
    readings: { generating: 0, filled24h: 0, quotaUsed: 1, quotaLimit: 3, filmingUsedUp: false, successRate7d: null },
    contactEmail: "hello@example.com",
    ...over,
  };
  return renderApp(locale, React.createElement(StreamlinedVideoStudio, props));
}

export const SCRIPT: DirectorScriptView = {
  logline: "A hand sinks into a plush blanket.",
  genre: "fmcg",
  productType: "soft",
  scenario: null,
  spokenLanguage: "zh-CN",
  shots: [
    { index: 1, fromSec: 0, toSec: 2, action: "A hand presses in.", note: "手按进毯面", line: "摸一下就回不去！", lines: [{ line: 0, text: "摸一下就回不去！", seconds: 2 }] },
    { index: 2, fromSec: 2, toSec: 15, action: "The blanket is shaken open.", note: "把毯子抖开", line: null, lines: [] },
  ],
};

export function openingFrame(over: Partial<StoryboardFrameView> = {}): StoryboardFrameView {
  return {
    id: "f0",
    ordinal: 0,
    attempt: 1,
    beat: "opening frame · the moment before the action starts",
    prompt: "prompt",
    status: "SUCCEEDED",
    imageUrl: "https://blob.example/opening-0.png",
    errorCode: null,
    errorMessage: null,
    canRegenerate: true,
    waitedSec: null,
    ...over,
  };
}

export function storyboardRun(over: Partial<StoryboardRunView> = {}): StoryboardRunView {
  return {
    id: "run-1",
    status: "AWAITING_APPROVAL",
    approvalPolicy: "MANUAL",
    durationSec: 15,
    aspectRatio: "9:16",
    approvedAt: null,
    errorCode: null,
    errorMessage: null,
    canApprove: true,
    canEditLines: true,
    canCancel: true,
    director: SCRIPT,
    openingCandidates: 2,
    frames: [openingFrame(), openingFrame({ id: "f1", ordinal: 1, imageUrl: "https://blob.example/opening-1.png" })],
    ...over,
  } as StoryboardRunView;
}

type PanelProps = React.ComponentProps<typeof StoryboardWorkflowPanel>;

export function renderStoryboardPanel(run: Partial<StoryboardRunView>, over: Partial<PanelProps> = {}): string {
  const nothing = () => undefined;
  const props: PanelProps = {
    run: storyboardRun(run),
    locale: "zh-CN",
    locked: false,
    busyFrameId: null,
    pickedOrdinal: null,
    lineEdit: null,
    savingLine: false,
    lineError: null,
    onPick: nothing,
    onRegenerate: nothing,
    onLineEdit: nothing,
    onSaveLine: nothing,
    onDiscard: nothing,
    onSetAside: nothing,
    ...over,
  };
  return renderApp(props.locale, React.createElement(StoryboardWorkflowPanel, props));
}

type ActionBarProps = React.ComponentProps<typeof CreateActionBar>;

/** 大按钮那一条：缺省是「表单填齐了，可以写脚本」。 */
export function renderActionBar(over: Partial<ActionBarProps> = {}): string {
  const nothing = () => undefined;
  const props: ActionBarProps = {
    step: { kind: "write" },
    round: "none",
    usage: { used: 1, limit: 3 },
    writing: "writing",
    locale: "zh-CN",
    onAct: nothing,
    onCancelWriting: nothing,
    ...over,
  };
  return renderApp(props.locale, React.createElement(CreateActionBar, props));
}

/** 带某个 `data-testid`（或 id）的那一段开始标签 + 后面若干字。 */
export function tagOf(html: string, attribute: string): string {
  const at = html.indexOf(attribute);
  return at < 0 ? "" : html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

export const count = (html: string, needle: string | RegExp) =>
  typeof needle === "string" ? html.split(needle).length - 1 : (html.match(new RegExp(needle, "gu")) ?? []).length;

/** 页面上看得到的字（去掉标签）。 */
export const textOf = (html: string) => html.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim();
