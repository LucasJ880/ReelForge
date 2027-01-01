import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "../src/i18n/config";
import { getOnboardingCopy, TERMS_VERSION } from "../src/i18n/onboarding-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { onboardingStyles } from "../src/lib/services/onboarding-service";
import { LEGAL_EFFECTIVE_DATE, getPublicPageCopy, legalDate } from "../src/i18n/public-copy";
import { stateTone, stateWord } from "../src/lib/exchange/state-vocab";
import { LANDING_HERO_SCENES, LANDING_PROOF_VIDEOS, LANDING_SCRIPT_SAMPLE } from "../src/lib/config/landing-media";

/**
 * 1025 整合轮 C1：首页 → 注册 → /app/welcome 上手向导 → 创作。
 * 服务层要连库的部分用源码契约守（CAS、只提醒一次、内部角色不进向导），纯数据部分直接测。
 */

const read = (file: string) => readFileSync(file, "utf8");
const CJK = /[㐀-鿿]/;

function keyShape(value: unknown): unknown {
  if (Array.isArray(value)) return value.length > 0 ? ["array", typeof value[0]] : ["array"];
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [key, keyShape(inner)]));
  }
  return typeof value;
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(strings);
  return [];
}

test("onboarding-copy：三种语言结构一致，英文、法文界面不出现中文", () => {
  for (const locale of LOCALES) {
    const copy = getOnboardingCopy(locale);
    assert.deepEqual(keyShape(copy), keyShape(getOnboardingCopy("zh-CN")), locale);
    if (locale !== "zh-CN") for (const text of strings(copy)) assert.doesNotMatch(text, CJK, `${locale}: ${text}`);
  }
  assert.match(TERMS_VERSION, /^terms-\d{4}-\d{2}-\d{2}$/);
});

test("上手引导里给新人看的几种风格：名字和说明按界面语言来", () => {
  const names = (locale: (typeof LOCALES)[number]) => onboardingStyles(locale).map((style) => style.name);
  assert.ok(names("fr-CA").length > 3);
  for (const locale of LOCALES) {
    for (const style of onboardingStyles(locale)) {
      assert.ok(style.name.trim() && style.hint.trim(), `${locale} ${style.slug}`);
      if (locale !== "zh-CN") assert.doesNotMatch(style.name + style.hint, CJK, `${locale} ${style.slug}`);
    }
  }
  assert.equal(names("fr-CA").some((name) => names("en-US").includes(name)), false, "法文界面上没有一个英文名字");
});

test("注册记下的条款版本就是页面上正在生效的那一版：两份文本、每种语言都是同一天", () => {
  assert.equal(TERMS_VERSION, `terms-${LEGAL_EFFECTIVE_DATE}`);
  for (const locale of LOCALES) {
    for (const page of ["terms", "privacy"] as const) {
      const { versionLabel } = getPublicPageCopy(locale)[page];
      assert.ok(versionLabel.includes(legalDate(locale)), `${locale} ${page}: ${versionLabel} is not ${TERMS_VERSION}`);
    }
  }
});

test("每一步做没做完从真实数据推出来：档案、品牌包、成片、询盘页", () => {
  const service = read("src/lib/services/onboarding-service.ts");
  assert.match(service, /business: profile\.industry \? "done" : "todo"/);
  assert.match(service, /brand: ownPackages\.length > 0 \? "done" : "todo"/);
  assert.match(service, /recentVideos\.some\(\(row\) => row\.status === "ready"\)/);
  assert.match(service, /workspace\.leadPageEnabled \|\| workspace\.leadPageRequestedAt/);
});

test("申请开通询盘页：条件更新只记第一次、重复点不重复提醒；开通仍归超管", () => {
  const service = read("src/lib/services/onboarding-service.ts");
  assert.match(service, /where: \{ id: workspace\.id, leadPageRequestedAt: null \}/);
  assert.doesNotMatch(service, /data:\s*\{[^}]*leadPageEnabled/, "商家申请不能自己开通（只有 select，没有写入）");
  const route = read("src/app/api/leads/page/activation-request/route.ts");
  assert.match(route, /if \(!result\.alreadyRequested && !result\.alreadyEnabled\) \{/);
  assert.match(route, /runAfterResponse\(\(\) => notifyLeadPageActivationRequest\(userId\)\)/);
  assert.match(route, /requireAuth\(\)/);
});

test("/app 的去处：客户走完或跳过向导前先进 /app/welcome；内部角色不进向导；完成只记第一次", () => {
  const page = read("src/app/(platform)/app/page.tsx");
  assert.match(page, /!isInternalRole\(session\.user\.role\) && \(await needsOnboarding\(session\.user\.id\)\)/);
  assert.match(page, /redirect\("\/app\/welcome"\)/);
  assert.match(page, /redirect\("\/app\/create"\)/);
  const service = read("src/lib/services/onboarding-service.ts");
  assert.match(service, /where: \{ id: workspace\.id, onboardingCompletedAt: null \}/);
  /// 查库失败不把人挡在门外
  assert.match(service, /export async function needsOnboarding[\s\S]*?catch \{\s*return false;/);
});

test("上手向导：客户端小岛只做类型导入服务层；全页实心钮只给当前一步（都做完交给「完成上手」）", () => {
  const steps = read("src/components/onboarding/welcome-steps.tsx");
  assert.match(steps, /^"use client";/);
  assert.match(steps, /import type \{ OnboardingState \} from "@\/lib\/services\/onboarding-service";/);
  assert.doesNotMatch(steps, /from "@\/lib\/db"|from "@\/lib\/services\/(?!onboarding-service)/);
  assert.match(steps, /solid=\{active === null\}/);
  assert.match(steps, /<StatusTick entity="setupStep"/);
  const page = read("src/app/(platform)/app/welcome/page.tsx");
  assert.match(page, /primaryAction=\{null\}/);
  assert.match(page, /value: `\$\{state\.quota\.used\} \/ \$\{state\.quota\.limit\}`/);
});

test("状态词典：上手一步的三种状态（进行中是半圆金，等你接着做）", () => {
  assert.equal(stateWord("setupStep", "todo", "zh-CN"), "待完成");
  assert.equal(stateWord("setupStep", "started", "zh-CN"), "进行中");
  assert.equal(stateWord("setupStep", "done", "en-US"), "Done");
  assert.equal(stateTone("setupStep", "started"), "partial");
  assert.equal(stateTone("setupStep", "done"), "filled");
});

test("首页「怎么做」的样例是导演线路的真实产物：商品图 + 一张开场画面 + 逐镜头脚本 + 成片，文件随仓库带、不走 /brand/*", () => {
  /// 2027-01-01：商品图也摆了出来；英文、法文页各放一份换了字幕的成片，所以成片按语言取
  const { productImages, openingFrame, film } = LANDING_SCRIPT_SAMPLE;
  for (const url of [...productImages, openingFrame, ...LOCALES.flatMap((locale) => [film[locale].video, film[locale].poster])]) {
    assert.match(url, /^\/landing\/blanket-/, url);
    assert.ok(existsSync(join(process.cwd(), "public", url)), url);
  }
  for (const locale of LOCALES) {
    const sample = getGrowthCopy(locale).landing.showroom.scriptSample;
    assert.equal(sample.shots.length, 6);
    assert.equal(sample.shots.filter((shot) => shot.line === null).length, 1, "有一个镜头不说话");
    assert.ok(statSync(join(process.cwd(), "public", film[locale].video)).size < 1_200_000, `${locale}：手机流量看得起`);
  }
  const landing = readFileSync(join(process.cwd(), "src/components/landing/showroom-landing.tsx"), "utf8");
  assert.doesNotMatch(landing, /show-frames|LANDING_STORYBOARD_FRAMES/, "四帧故事板不再出现在首页");
});

test("首页媒体：大文件在生产 Blob（不走 /brand/*），英雄墙标 AI 生成，样片写明关联方", () => {
  const all = [
    ...LANDING_HERO_SCENES.flatMap((item) => [item.video, item.poster]),
    ...LANDING_PROOF_VIDEOS.flatMap((item) => [item.film.video, item.film.poster]),
  ];
  for (const url of all) {
    /// 1025 的证明片与分镜 + 2026-10-28 晚换上的英雄墙（landing-1028，Veo 3.1 商品广告镜头）
    assert.match(url, /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/renders\/marketing\/landing-10(?:25|28)\//, url);
    assert.doesNotMatch(url, /\/brand\//, url);
  }
  for (const item of LANDING_HERO_SCENES) {
    assert.match(item.video, /\/landing-1028\/hero-[a-z]+\.mp4$/, item.video);
    assert.match(item.poster, /\/landing-1028\/hero-[a-z]+\.jpg$/, item.poster);
    /// 手机版是裁好的小文件，随仓库带
    assert.ok(statSync(join(process.cwd(), "public", item.phoneVideo)).size < 800_000, item.phoneVideo);
  }
  /// 英雄墙的场景名每种语言都齐，且不再写上门服务（原来查的 heroWallLabel 没有地方显示，已删，改查首屏真正显示的两句）
  for (const locale of LOCALES) {
    const { heroScenes, showroom } = getGrowthCopy(locale).landing;
    for (const item of LANDING_HERO_SCENES) assert.ok(heroScenes[item.scene]?.trim(), `${locale} ${item.scene}`);
    assert.doesNotMatch(showroom.heroTitle + showroom.heroLead, /上门服务|local service|service à domicile/i);
  }
  /// 首屏视频与每张图、每条成片都标 AI 生成。首屏的标注 2027-01-01 起是右下角暂停钮旁边的一句话，不再是标题上面的小标签
  assert.match(read("src/components/landing/hero-reel.tsx"), /<span>\{sceneLabel\}<\/span>/);
  for (const locale of LOCALES) assert.match(getGrowthCopy(locale).landing.showroom.sceneLabel, /AI[- ]generated|générée par IA|AI 生成/, locale);
  const landing = read("src/components/landing/showroom-landing.tsx");
  assert.ok((landing.match(/<AiGeneratedLabel compact \/>/g) ?? []).length >= 4, "每张成片卡都有 AI 标注");
  /// 关联方写明关系，也写明不算第三方评价（原来分两处写，现在合成样片标题下面的一段）
  const samples = (locale: (typeof LOCALES)[number]) => getGrowthCopy(locale).landing.showroom.samplesBody;
  assert.match(samples("zh-CN"), /关联方 SunnyShutter[\s\S]*不算第三方评价/);
  assert.match(samples("en-US"), /affiliate SunnyShutter[\s\S]*isn't an independent review/);
  assert.match(samples("fr-CA"), /SunnyShutter[\s\S]*nous est affiliée[\s\S]*pas un avis indépendant/);
});

test("迁移只加可空列（铁律：只加不删）", () => {
  const sql = read("prisma/migrations/20261025150000_onboarding_profile/migration.sql");
  assert.doesNotMatch(sql, /\bDROP\b|ALTER COLUMN|NOT NULL|RENAME/i);
  for (const column of ["businessProfile", "onboardingCompletedAt", "leadPageRequestedAt", "termsAcceptedAt", "termsVersion"]) {
    assert.ok(sql.includes(`ADD COLUMN "${column}"`), column);
  }
});

test("询盘页设置：没开通时给「申请开通」，申请过显示已申请（不再只说联系对接人）", () => {
  const settings = read("src/components/leads/lead-page-settings.tsx");
  assert.match(settings, /sendJson\("\/api\/leads\/page\/activation-request", "POST", \{\}\)/);
  assert.match(settings, /requestedAt \? \(/);
  for (const locale of LOCALES) {
    const leads = getGrowthCopy(locale).leads;
    assert.doesNotMatch(leads.pageNotEnabledHint, /对接人|Aivora contact/);
    assert.ok(leads.pageRequest && leads.pageRequested);
  }
});

