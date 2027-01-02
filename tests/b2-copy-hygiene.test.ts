import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { getAuthCopy } from "../src/i18n/auth-copy";
import { LOCALES, type Locale } from "../src/i18n/config";
import { getDictionary } from "../src/i18n/dictionaries";
import { getFilmPageCopy } from "../src/i18n/film-page-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { getOnboardingCopy } from "../src/i18n/onboarding-copy";
import { getPasswordResetCopy } from "../src/i18n/password-reset-copy";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { getPublicPageCopy } from "../src/i18n/public-copy";
import { CAPABILITY_COPY, FEATURES } from "../src/lib/capabilities/registry";
import { READINGS } from "../src/lib/exchange/readings-registry";
import { STATE_VOCAB } from "../src/lib/exchange/state-vocab";

/**
 * 1025 · B2.5 文案门禁：客户看得见的文案不许出现内部术语，英文、法文界面不许出现中文。
 *
 * 禁词来自 UI 审计 P1-12：英文混排的 workspace / 套餐 id、旧 TTS、
 * （2026-11-17 用户定：客户文案写明实际用的模型——出片 Seedance、出图 GPT Image 2，所以 Image 2 不再是禁词；
 *  供应商名和「合作方 / 通道」这类说法改成禁词，隐私政策里披露数据处理方的那一段除外。）
 * 青砚（内部发布系统）、提示词原文标题（NEGATIVE PROMPT）、环境变量名（NEXT_PUBLIC_）。
 */

type Entry = { path: string; value: string };

function strings(value: unknown, path: string, out: Entry[] = []): Entry[] {
  if (typeof value === "string") out.push({ path, value });
  else if (Array.isArray(value)) value.forEach((item, index) => strings(item, `${path}[${index}]`, out));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) strings(child, `${path}.${key}`, out);
  }
  return out;
}

/** 每种语言都禁。 */
const BANNED_ANY: RegExp[] = [
  /Shuyu|合作方|视频通道|our partner/i,
  /NEGATIVE PROMPT/i,
  /NEXT_PUBLIC_/,
  /旧 TTS|legacy TTS/i,
  /青砚|Qingyan/i,
  /// 熔断 / circuit breaker 是工程词：暂停横幅只说「生成服务暂时拥堵、恢复后自动续跑」
  /熔断|circuit breaker/i,
];
/** 中文界面里不许夹英文内部词：workspace（工作区）、套餐原始 id（starter / studio）。 */
const BANNED_ZH: RegExp[] = [/\bworkspace\b/i, /\bstarter\b/, /\bstudio\b/];

const CJK = /[㐀-鿿！-｠　-〿]/;

function customerCopy(locale: Locale): Record<string, unknown> {
  return {
    platform: getPlatformCopy(locale),
    film: getFilmPageCopy(locale),
    readings: Object.values(READINGS).map((reading) => [reading.name[locale], reading.formula[locale]]),
    states: Object.values(STATE_VOCAB).flatMap((states) => Object.values(states).map((state) => state[locale])),
    public: getPublicPageCopy(locale),
    growth: getGrowthCopy(locale),
    auth: getAuthCopy(locale),
    passwordReset: getPasswordResetCopy(locale),
    onboarding: getOnboardingCopy(locale),
    dictionary: getDictionary(locale),
    capabilities: [...Object.values(CAPABILITY_COPY), ...Object.values(FEATURES)].map((entry) =>
      "messages" in entry
        ? [entry.label[locale], ...Object.values(entry.messages).map((message) => message[locale])]
        : entry.label[locale],
    ),
  };
}

test("客户可见文案过禁词表（每种语言一套）", () => {
  const offenders: string[] = [];
  for (const locale of LOCALES) {
    for (const { path, value } of strings(customerCopy(locale), "")) {
      /// 隐私政策必须如实写出谁会收到数据（接口服务商的名字在这一段出现是披露，不是把供应商当卖点）
      if (/\.public\.privacy\.processors\./.test(path)) continue;
      const rules = locale === "zh-CN" ? [...BANNED_ANY, ...BANNED_ZH] : BANNED_ANY;
      for (const rule of rules) {
        if (rule.test(value)) offenders.push(`${locale}${path}: ${value.slice(0, 60)}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("英文、法文界面的文案里没有中文", () => {
  const offenders = LOCALES.filter((locale) => locale !== "zh-CN").flatMap((locale) =>
    strings(customerCopy(locale), "")
      .filter(({ value }) => CJK.test(value))
      .map(({ path, value }) => `${locale}${path}: ${value.slice(0, 40)}`),
  );
  assert.deepEqual(offenders, []);
});

/** 组件里内联的中英文案（studio 的 ZH/EN_COPY、品牌页、批次详情等）也过同一张禁词表。 */
const CUSTOMER_SOURCES = [
  ...["src/components/video-generation", "src/components/finishing"].flatMap((folder) => readdirSync(folder).map((file) => `${folder}/${file}`)),
  "src/components/brand/brand-copy.ts",
  "src/components/brand/your-brand.tsx",
  "src/components/products/products-copy.ts",
  "src/components/products/product-shelf.tsx",
  "src/components/products/product-form.tsx",
  "src/lib/guide/guide-articles.ts",
  "src/app/(platform)/app/library/[id]/page.tsx",
  "src/app/(public)/privacy/page.tsx",
  "src/app/(public)/terms/page.tsx",
  "src/app/not-found.tsx",
];

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

test("客户面组件源码（去掉注释后）不含内部术语", () => {
  const offenders: string[] = [];
  for (const file of CUSTOMER_SOURCES) {
    /// 读环境变量本身是代码，不是文案：只查剩下的部分有没有把变量名写给客户看
    const code = stripComments(readFileSync(file, "utf8")).replace(/process\.env\.NEXT_PUBLIC_\w+/g, "");
    for (const rule of [...BANNED_ANY, /当前 workspace/, /项目后即可使用/, /Negative Prompt/]) {
      if (rule.test(code)) offenders.push(`${file}: ${rule}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("创作台的英文文案块不含中文", () => {
  const studio = readFileSync("src/components/video-generation/create-copy.ts", "utf8");
  const start = studio.indexOf('  "en-US": {');
  const end = studio.indexOf('  "fr-CA": {', start);
  assert.ok(start > 0 && end > start);
  assert.doesNotMatch(stripComments(studio.slice(start, end)), CJK);
});
