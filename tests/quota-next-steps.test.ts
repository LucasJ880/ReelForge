import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UsageResource } from "@prisma/client";
import { QuotaNextSteps } from "../src/components/quota/quota-next-steps";
import { LOCALES } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { DEFAULT_CONTACT_EMAIL } from "../src/lib/config/contact";
import { noticeFromPayload } from "../src/lib/create/create-notice";
import { PILOT_APPLY_HREF, QUOTA_NEXT_STEPS, quotaContactHref } from "../src/lib/quota-next-steps";
import { QuotaExceededError, userMessageForQuota } from "../src/lib/services/quota-service";
import { usedUpText } from "../src/components/video-generation/create-notices";
import { renderCreatePage } from "./helpers/create-page";

/**
 * 2026-10-25 审计 A7：额度用完是死路——服务端叫人去已下线的「用量与账单」（重定向到创作页），
 * 试用账号只剩「下月再试」，结账接口没有界面。现在额度用完的每一处都给两条真能走的路：
 * 申请试点（首页那张申请表）与联系我们（contactEmail()，服务端取值、以 props 传给客户端）。
 * 2027-01-01：服务端那句只给日志和机器调用方看，界面按错误码说三种语言的话；试点的叫法和首页统一成「30 天试点」。
 */

const DEAD_ENDS = /用量与账单|下月再试|升级套餐|账户负责人|upgrade the plan|account owner/;
const NO_ENV = {} as NodeJS.ProcessEnv;

test("服务端那句：写事实 + 申请试点 + 联系邮箱，不再指向已下线的用量页", () => {
  const message = userMessageForQuota("VIDEO_DISPATCH", NO_ENV);
  assert.match(message, /^本月视频生成次数已用完。/);
  assert.match(message, /申请 30 天试点/);
  assert.doesNotMatch(message, /[/#]/, "一句话里不塞网址路径，入口是旁边的按钮");
  assert.ok(message.includes(DEFAULT_CONTACT_EMAIL), "默认写对外联系邮箱");
  assert.doesNotMatch(message, DEAD_ENDS);
});

test("联系邮箱跟着 contactEmail()：环境变量覆盖时写覆盖后的地址", () => {
  const message = userMessageForQuota("VIDEO_DISPATCH", { AIVORA_CONTACT_EMAIL: "pilot@aivora.test" } as unknown as NodeJS.ProcessEnv);
  assert.ok(message.includes("pilot@aivora.test"));
  assert.ok(!message.includes(DEFAULT_CONTACT_EMAIL));
});

/// 「方案预览」「数字人」两项随功能删了（2026-11-17），它们自己的那两句也删了：库里还有这两个枚举值，走「本月用量已达上限」
test("所有会卡死出片的额度都给下一步", () => {
  const resources: UsageResource[] = ["VIDEO_DISPATCH", "SEEDANCE_SEGMENT", "BLOB_UPLOAD_BYTES", "DIGITAL_HUMAN_AD"];
  for (const resource of resources) {
    const message = userMessageForQuota(resource, NO_ENV);
    assert.match(message, /申请 30 天试点/, resource);
    assert.doesNotMatch(message, DEAD_ENDS, resource);
  }
  /// 抛出去的错误就是这句（API 的 error 字段，机器调用方会原样转给人）
  const error = new QuotaExceededError({ resource: "VIDEO_DISPATCH", used: 3, limit: 3, periodKey: "2026-10" });
  assert.equal(error.message, userMessageForQuota("VIDEO_DISPATCH"));
});

/// 2026-12-31：按 action 拼的恢复提示没有了。提醒里一句话写事实，下一步是旁边那两个真链接（help: "plan" → QuotaNextSteps）
test("提交时额度用完：每种界面语言都写事实、给出下一步的入口，不再叫人找账户负责人 / 升级套餐", () => {
  for (const locale of LOCALES) {
    const notice = noticeFromPayload({ code: "QUOTA_EXCEEDED", action: "view_usage" }, locale, "");
    assert.deepEqual(notice, { text: CUSTOMER_ERROR_COPY[locale].QUOTA_EXCEEDED, help: "plan" });
    assert.doesNotMatch(notice.text, DEAD_ENDS);
  }
});

test("入口组件：申请试点链到首页的申请表，叫法和首页那个按钮对得上；有邮箱才出「联系我们」，不猜地址", () => {
  for (const locale of LOCALES) {
    const words = QUOTA_NEXT_STEPS[locale];
    /// 首页申请表的标题怎么叫这 30 天，这里就怎么叫
    const offer = { "en-US": "Work with our team for 30 days", "fr-CA": "projet pilote de 30\u00a0jours", "zh-CN": "一起试 30 天" }[locale];
    for (const text of [words.pilot, getGrowthCopy(locale).landing.applyTitle]) assert.ok(text.includes(offer), `${locale}: ${text}`);

    const withEmail = renderToStaticMarkup(React.createElement(QuotaNextSteps, { locale, contactEmail: " founder@aivora.test " })).replaceAll("&#x27;", "'");
    assert.ok(withEmail.includes(`href="${PILOT_APPLY_HREF}"`), locale);
    for (const text of [words.lead, words.pilot, words.contact]) assert.ok(withEmail.includes(text), `${locale}: ${text}`);
    assert.ok(withEmail.includes(`href="${quotaContactHref("founder@aivora.test", locale)}"`), locale);

    /// 手机上这两枚按钮的字比一行长（法语最长）：折行，不把页面顶出横向滚动
    assert.equal(withEmail.match(/(?<![:\w])whitespace-normal/gu)?.length, 2, locale);
    assert.doesNotMatch(withEmail, /whitespace-nowrap/u, locale);

    const withoutEmail = renderToStaticMarkup(React.createElement(QuotaNextSteps, { locale }));
    assert.ok(withoutEmail.includes(`href="${PILOT_APPLY_HREF}"`), locale);
    assert.doesNotMatch(withoutEmail, /mailto:/, locale);
  }
  assert.equal(
    quotaContactHref("founder@aivora.test", "zh-CN"),
    `mailto:founder@aivora.test?subject=${encodeURIComponent("Aivora · 本月条数用完了")}`,
  );
});

test("联系邮箱还挂在关联公司的域名上：地址旁边就说它是谁的，不让人以为信交给了卖窗帘的；换成自己的域名那句就没了", async () => {
  const steps = (email: string) => renderToStaticMarkup(React.createElement(QuotaNextSteps, { locale: "en-US", contactEmail: email }));
  assert.match(steps("lucas@sunnyshutter.ca"), /lucas@sunnyshutter\.ca<\/span>[\s\S]*<p [^>]*>SunnyShutter is our affiliate; your message reaches the Aivora team\.<\/p>/);
  assert.doesNotMatch(steps("hello@aivora.example"), /SunnyShutter/);
  /// 账号页：那句话跟着地址第一次出现的地方（邮箱那一行），不在最后一行才说
  const account = await readFile("src/app/(platform)/app/account/page.tsx", "utf8");
  const emailRow = account.slice(account.indexOf("<Row label={copy.email.label}>"), account.indexOf("<Row label={copy.videos.label}>"));
  assert.match(emailRow, /\{withContact\(copy\.email\.change\)\}<\/p>[\s\S]*\{affiliate \? <p [^>]*>\{affiliate\}<\/p> : null\}/);
  assert.equal(account.split("{affiliate}").length - 1, 1, "只说一次");
});

test("接线：邮箱只在服务端页面取、以 props 传下去；额度用完的每一处客户端界面都挂上入口", async () => {
  const read = (file: string) => readFile(file, "utf8");
  const [createPage, libraryDetail, notices, actions] = await Promise.all([
    read("src/app/(platform)/app/create/page.tsx"),
    read("src/app/(platform)/app/library/[id]/page.tsx"),
    /// 2027-01-01：创作页的提醒搬进自己的文件
    read("src/components/video-generation/create-notices.tsx"),
    read("src/components/library/video-actions.tsx"),
  ]);
  for (const page of [createPage, libraryDetail]) {
    assert.match(page, /import \{ contactEmail \} from "@\/lib\/config\/contact";/);
  }
  assert.match(createPage, /contactEmail=\{contactEmail\(\)\}/);
  /// 成片页有几处要用（再试一次、联系我们、重拍），取一次往下传
  assert.match(libraryDetail, /const supportEmail = contactEmail\(\);/);
  assert.match(libraryDetail, /contactEmail=\{supportEmail\}/);
  for (const client of [notices, actions]) {
    assert.match(client, /^"use client";/);
    assert.doesNotMatch(client, /@\/lib\/config\/contact/, "客户端组件不自己读联系邮箱");
    assert.match(client, /<QuotaNextSteps locale=\{[^}]+\} contactEmail=\{contactEmail\}/);
  }
  /// 额度已用完时提交前就给下一步：打开创作页就看得到，不等写完脚本、挑好画面才撞墙
  for (const locale of LOCALES) {
    const newOn = "2027-02-01T00:00:00.000Z";
    const page = (kind: "videos" | "filming" | null) => renderCreatePage(locale, { usedUp: kind && { kind, limit: 3, newOn } });
    const usedUp = page("videos");
    assert.match(usedUp, /data-testid="used-up-notice"/);
    assert.match(usedUp, /href="\/\?pilot=1#pilot-apply"/);
    assert.match(usedUp, /href="mailto:hello@example\.com/);
    assert.doesNotMatch(page(null), /data-testid="used-up-notice"/);
    /// 重拍把能拍的总量用完了、条数还有剩：也要提前说，说的是总量，不说「条数用完了」
    assert.match(page("filming"), /data-testid="used-up-notice"/);
    assert.notEqual(usedUpText({ kind: "filming", limit: 3, newOn }, locale), usedUpText({ kind: "videos", limit: 3, newOn }, locale), locale);
  }
  assert.match(actions, /body\?\.code === "QUOTA_EXCEEDED"/);
});

/// 2027-01-01：登录着的人打开首页会被送回工作台，「申请试点」点了等于没点。带 pilot 参数就不送走
test("登录着也看得到试点申请表：链接带的参数，首页认得", async () => {
  const target = new URL(PILOT_APPLY_HREF, "https://aivora.test");
  assert.equal(target.pathname, "/");
  assert.equal(target.hash, "#pilot-apply");
  const [page, landing] = await Promise.all([
    readFile("src/app/page.tsx", "utf8"),
    readFile("src/components/landing/showroom-landing.tsx", "utf8"),
  ]);
  assert.deepEqual([...target.searchParams.keys()], ["pilot"]);
  assert.match(page, /const pilot = \(await searchParams\)\.pilot !== undefined;\s+if \(session && !pilot\) redirect\(/);
  /// 带着参数来的人，申请表直接摊开，不用再点一次
  assert.match(page, /pilotOpen=\{pilot\}/);
  assert.match(landing, /id="pilot-apply"/);
  assert.match(landing, /<PilotInvite[\s\S]*?startOpen=\{pilotOpen\}/);
});
