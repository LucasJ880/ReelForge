/**
 * 运维告警通道（src/lib/services/ops-alert-service.ts）。
 * 口径算错的后果是两头：该响的不响（10 月质检失明没人知道），或同一件事每分钟响一次没人再看。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  OPS_ALERT_BUCKET_PREFIX,
  capabilityTransitionAlert,
  isOpsAlertEnabled,
  opsAlertEmailWindowKey,
  opsAlertRequestBody,
  opsAlertText,
  opsAlertWebhookUrl,
  opsAlertWindowKey,
  scrubAlertLine,
  sendOpsAlert,
  shuyuLowBalanceAlert,
  shuyuMinVideosThreshold,
  type OpsAlert,
  type OpsAlertDeps,
} from "../src/lib/services/ops-alert-service";
import { keptAliveOverdueMinutes, KEPT_ALIVE_ALERT_MIN } from "../src/lib/services/sweep-service";

const NOW = new Date("2026-11-09T21:45:35.000Z");
const ALERT: OpsAlert = {
  kind: "stitch_failed",
  dedupeKey: "stitch-failed",
  title: "成片合成失败",
  lines: ["成片 fv_1", "原因：ffmpeg exit 1"],
};

function harness(overrides: Partial<OpsAlertDeps> = {}) {
  const claims: Array<[string, string]> = [];
  const posts: Array<{ url: string; body: unknown }> = [];
  const logs: string[] = [];
  const seen = new Set<string>();
  const deps: OpsAlertDeps = {
    enabled: () => true,
    webhookUrl: () => "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
    claim: async (bucketKey, windowKey) => {
      claims.push([bucketKey, windowKey]);
      const key = `${bucketKey}|${windowKey}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    post: async (url, body) => {
      posts.push({ url, body });
      return { ok: true, status: 200 };
    },
    now: () => NOW,
    log: (message) => logs.push(message),
    ...overrides,
  };
  return { deps, claims, posts, logs };
}

test("webhook 地址：只认 https；没配、写错、http 一律当没配", () => {
  assert.equal(opsAlertWebhookUrl({}), null);
  assert.equal(opsAlertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: "  " }), null);
  assert.equal(opsAlertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: "not a url" }), null);
  assert.equal(opsAlertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: "http://hooks.example.com/x" }), null);
  assert.equal(
    opsAlertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: " https://open.feishu.cn/open-apis/bot/v2/hook/abc " }),
    "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
  );
});

test("外发开关：单测子进程与本地 dev 不发；线上 Next 服务端发；FORCE 可显式开关", () => {
  assert.equal(isOpsAlertEnabled({ NODE_TEST_CONTEXT: "child", NEXT_RUNTIME: "nodejs", NODE_ENV: "production" }), false);
  assert.equal(isOpsAlertEnabled({ NEXT_RUNTIME: "nodejs", NODE_ENV: "development" }), false);
  assert.equal(isOpsAlertEnabled({ NEXT_RUNTIME: "nodejs", NODE_ENV: "production" }), true);
  assert.equal(isOpsAlertEnabled({ OPS_ALERT_FORCE: "1" }), true);
  assert.equal(isOpsAlertEnabled({ OPS_ALERT_FORCE: "0", NEXT_RUNTIME: "nodejs", NODE_ENV: "production" }), false);
  assert.equal(isOpsAlertEnabled({ OPS_ALERT_FORCE: "1", NODE_TEST_CONTEXT: "child" }), false, "单测里永远不外发");
});

test("报文：按机器人域名选形状，认不出的发通用 JSON", () => {
  const text = opsAlertText(ALERT);
  assert.ok(text.startsWith("【Aivora 运维】成片合成失败"));
  assert.deepEqual(opsAlertRequestBody("https://open.feishu.cn/open-apis/bot/v2/hook/x", ALERT), {
    msg_type: "text",
    content: { text },
  });
  assert.deepEqual(opsAlertRequestBody("https://qyapi.weixin.qq.com/cgi-bin/webhook/send", ALERT), {
    msgtype: "text",
    text: { content: text },
  });
  assert.deepEqual(opsAlertRequestBody("https://oapi.dingtalk.com/robot/send", ALERT), {
    msgtype: "text",
    text: { content: text },
  });
  assert.deepEqual(opsAlertRequestBody("https://hooks.slack.com/services/T/B/x", ALERT), { text });
  const generic = opsAlertRequestBody("https://alerts.example.com/in", ALERT);
  assert.equal(generic.kind, "stitch_failed");
  assert.equal(generic.text, text);
});

test("报文纪律：形似密钥的片段与 URL 查询串被抹掉，单行截断", () => {
  const scrubbed = scrubAlertLine(
    "401 Incorrect API key provided: sk-proj-abcdefghijklmnop1234 see https://x.r2.dev/a.mp4?X-Amz-Signature=deadbeef&token=1 Bearer abcdefghijklmnopqrstuvwxyz", // secret-scan:ignore 编的
  );
  assert.ok(!scrubbed.includes("abcdefghijklmnop1234"));
  assert.ok(!scrubbed.includes("deadbeef"));
  assert.ok(!scrubbed.includes("abcdefghijklmnopqrstuvwxyz"));
  assert.ok(scrubbed.includes("https://x.r2.dev/a.mp4?…"));
  assert.equal(scrubAlertLine("x".repeat(1000)).length, 300);
  assert.ok(opsAlertText({ ...ALERT, lines: Array.from({ length: 30 }, (_, i) => `行 ${i}`) }).split("\n").length <= 9);
});

test("去重：同一个 dedupeKey 一个窗口只发第一条；窗口键按小时 / 按天", async () => {
  const { deps, posts, claims } = harness();
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "sent" });
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "duplicate" });
  assert.equal(posts.length, 1);
  assert.deepEqual(claims[0], [`${OPS_ALERT_BUCKET_PREFIX}stitch-failed`, "2026-11-09T21"]);
  assert.equal(opsAlertWindowKey("day", NOW), "2026-11-09");

  await sendOpsAlert({ ...ALERT, dedupeKey: "job-kept-alive:job_1", window: "day" }, deps);
  assert.deepEqual(claims.at(-1), [`${OPS_ALERT_BUCKET_PREFIX}job-kept-alive:job_1`, "2026-11-09"]);
});

test("没配 webhook：照样去重，告警写进错误日志（Vercel 日志里搜得到）", async () => {
  const { deps, posts, logs } = harness({ webhookUrl: () => null });
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "logged" });
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "duplicate" });
  assert.equal(posts.length, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? "", /^\[ops-alert\] \(未配置 OPS_ALERT_WEBHOOK_URL\) stitch_failed /);
});

test("没配 webhook 但配了发信：改发邮件；同一类半小时最多一封，其余只进日志", async () => {
  const mails: Array<{ subject: string; text: string }> = [];
  let now = NOW;
  const { deps, posts, logs, claims } = harness({
    webhookUrl: () => null,
    email: async (message) => {
      mails.push(message);
      return true;
    },
    now: () => now,
  });
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "emailed" });
  assert.equal(mails[0]?.subject, "【Aivora 运维】成片合成失败");
  assert.match(mails[0]?.text ?? "", /成片 fv_1\n原因：ffmpeg exit 1/);
  assert.match(mails[0]?.text ?? "", /\[ops-alert\] stitch_failed/, "tells the team where the rest is");
  assert.deepEqual(claims.at(-1), [`${OPS_ALERT_BUCKET_PREFIX}email:stitch_failed`, "2026-11-09T21:30"]);

  /// 另一条任务、同一类告警：半小时内不再发第二封，但日志里有
  assert.deepEqual(await sendOpsAlert({ ...ALERT, dedupeKey: "stitch-failed:fv_2" }, deps), { outcome: "logged" });
  assert.equal(mails.length, 1);
  assert.equal(logs.length, 2);
  /// 另一类告警不受影响
  assert.deepEqual(await sendOpsAlert({ ...ALERT, kind: "film_backlog", dedupeKey: "film-backlog" }, deps), { outcome: "emailed" });
  /// 过了这半小时又可以发
  now = new Date(NOW.getTime() + 30 * 60_000);
  assert.deepEqual(await sendOpsAlert({ ...ALERT, dedupeKey: "stitch-failed:fv_3" }, deps), { outcome: "emailed" });
  assert.equal(mails.length, 3);
  assert.equal(posts.length, 0);
  assert.equal(opsAlertEmailWindowKey(new Date("2026-11-09T21:05:00.000Z")), "2026-11-09T21:00");
});

test("webhook 配了却发不出去：同样改发邮件；发信自己坏了不拿邮件报", async () => {
  const mails: string[] = [];
  const email = async (message: { subject: string }) => {
    mails.push(message.subject);
    return true;
  };
  const gone = harness({ post: async () => ({ ok: false, status: 404 }), email });
  assert.deepEqual(await sendOpsAlert(ALERT, gone.deps), { outcome: "emailed" });
  assert.equal(mails.length, 1);

  const noWebhook = harness({ webhookUrl: () => null, email });
  const emailDown: OpsAlert = { kind: "capability_down", dedupeKey: "capability:email:unavailable", title: "邮件已暂停" };
  assert.deepEqual(await sendOpsAlert(emailDown, noWebhook.deps), { outcome: "logged" });
  assert.equal(mails.length, 1);
  /// 成片邮件试到最后也没发出去：邮件服务正停着，这条同样不拿邮件报，留在错误日志里
  const givenUp: OpsAlert = { kind: "film_email_given_up", dedupeKey: "film-email-given-up", title: "成片邮件发不出去" };
  assert.deepEqual(await sendOpsAlert(givenUp, noWebhook.deps), { outcome: "logged" });
  assert.equal(mails.length, 1);
  assert.match(noWebhook.logs.at(-1) ?? "", /未配置 OPS_ALERT_WEBHOOK_URL.*film_email_given_up/u);

  const broken = harness({
    webhookUrl: () => null,
    email: async () => {
      throw new Error("offline");
    },
  });
  assert.deepEqual(await sendOpsAlert(ALERT, broken.deps), { outcome: "logged" });
  assert.match(broken.logs[0] ?? "", /^\[ops-alert\] \(未配置 OPS_ALERT_WEBHOOK_URL\)/);
});

test("群机器人回 200 但没收下（关键词、签名不对）：看正文里的 code，当没发出去，改发邮件", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => void (globalThis.fetch = realFetch));
  const answer = async (webhook: string, body: string, status = 200) => {
    globalThis.fetch = async () => new Response(body, { status });
    const mails: string[] = [];
    const { deps } = harness({ webhookUrl: () => webhook, email: async ({ subject }) => mails.push(subject) > 0 });
    delete (deps as Partial<OpsAlertDeps>).post;
    const result = await sendOpsAlert(ALERT, deps);
    const withoutEmail = harness({ webhookUrl: () => webhook });
    delete (withoutEmail.deps as Partial<OpsAlertDeps>).post;
    return { outcome: result.outcome, mails: mails.length, detail: (await sendOpsAlert(ALERT, withoutEmail.deps)).detail };
  };
  const dingtalk = "https://oapi.dingtalk.com/robot/send?access_token=x";
  const feishu = "https://open.feishu.cn/open-apis/bot/v2/hook/x";
  const wecom = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x";
  const sent = { outcome: "sent", mails: 0, detail: undefined };

  assert.deepEqual(await answer(dingtalk, '{"errcode":310000,"errmsg":"keywords not in content"}'), { outcome: "emailed", mails: 1, detail: "robot_310000" });
  assert.deepEqual(await answer(wecom, '{"errcode":93000,"errmsg":"invalid webhook url"}'), { outcome: "emailed", mails: 1, detail: "robot_93000" });
  assert.deepEqual(await answer(feishu, '{"code":19024,"msg":"Key Words Not Found"}'), { outcome: "emailed", mails: 1, detail: "robot_19024" });
  assert.deepEqual(await answer(feishu, "gone", 404), { outcome: "emailed", mails: 1, detail: "http_404" });

  assert.deepEqual(await answer(dingtalk, '{"errcode":0,"errmsg":"ok"}'), sent);
  assert.deepEqual(await answer(feishu, '{"StatusCode":0,"code":0,"msg":"success"}'), sent);
  assert.deepEqual(await answer(feishu, "not json"), sent, "读不懂的 200 当收下了");
  /// 别家的 code 各有各的意思，只看 HTTP 状态
  assert.deepEqual(await answer("https://alerts.example.com/in", '{"code":200}'), sent);
  assert.deepEqual(await answer("https://notdingtalk.com/in", '{"errcode":1}'), sent);
});

test("非线上环境：不占闩锁、不外发，只打日志", async () => {
  const { deps, posts, claims, logs } = harness({ enabled: () => false });
  assert.deepEqual(await sendOpsAlert(ALERT, deps), { outcome: "disabled" });
  assert.equal(claims.length, 0);
  assert.equal(posts.length, 0);
  assert.equal(logs.length, 1);
});

test("永不抛出：闩锁读写失败照发（宁可重复不可漏报）；外发失败 / 抛错只返回 failed", async () => {
  const claimBroken = harness({
    claim: async () => {
      throw new Error("db down");
    },
  });
  assert.deepEqual(await sendOpsAlert(ALERT, claimBroken.deps), { outcome: "sent" });
  assert.equal(claimBroken.posts.length, 1);

  const http500 = harness({ post: async () => ({ ok: false, status: 500 }) });
  assert.deepEqual(await sendOpsAlert(ALERT, http500.deps), { outcome: "failed", detail: "http_500" });
  assert.equal(http500.logs.length, 1);

  const timeout = harness({
    post: async () => {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    },
  });
  assert.deepEqual(await sendOpsAlert(ALERT, timeout.deps), { outcome: "failed", detail: "TimeoutError" });
});

test("能力状态翻转：正常→暂停 报；暂停→正常 报恢复；同状态刷新、未配置都不报", () => {
  const down = capabilityTransitionAlert(
    { status: "available" },
    { key: "vision", status: "unavailable", reason: "quota", detail: { provider: "openai", httpStatus: 429 } },
  );
  assert.equal(down?.kind, "capability_down");
  assert.equal(down?.dedupeKey, "capability:vision:unavailable");
  assert.equal(down?.title, "看图（出方案看商品图）已暂停");
  assert.equal(down?.lines?.some((line) => line.includes("质检")), false, "成片画面质检已删，告警里不再提它");
  assert.ok(down?.lines?.some((line) => line.includes("HTTP 429")));

  assert.equal(
    capabilityTransitionAlert({ status: "unavailable" }, { key: "vision", status: "unavailable", reason: "quota" }),
    null,
    "同状态刷新不重复报",
  );
  assert.equal(
    capabilityTransitionAlert(null, { key: "video", status: "degraded", reason: "unknown" })?.kind,
    "capability_down",
    "冷实例第一次就观测到不稳也要报",
  );
  const recovered = capabilityTransitionAlert({ status: "unavailable" }, { key: "vision", status: "available", reason: "ok" });
  assert.equal(recovered?.kind, "capability_recovered");
  assert.equal(capabilityTransitionAlert({ status: "available" }, { key: "vision", status: "available", reason: "ok" }), null);
  assert.equal(capabilityTransitionAlert({ status: "available" }, { key: "email", status: "not_configured", reason: "not_configured" }), null);
  assert.equal(capabilityTransitionAlert(null, { key: "text", status: "available", reason: "ok" }), null);
});

test("保活告警线：过了截止 45 分钟才报；没有截止时间不报（10 月两条 5 小时任务的形状）", () => {
  const timeoutAt = new Date("2026-10-26T01:16:00.000Z");
  assert.equal(KEPT_ALIVE_ALERT_MIN, 45);
  assert.equal(keptAliveOverdueMinutes(null, NOW), null);
  assert.equal(keptAliveOverdueMinutes(timeoutAt, new Date(timeoutAt.getTime() + 44 * 60_000)), null);
  assert.equal(keptAliveOverdueMinutes(timeoutAt, new Date(timeoutAt.getTime() + 45 * 60_000)), 45);
  assert.equal(keptAliveOverdueMinutes(timeoutAt, new Date(timeoutAt.getTime() + 308 * 60_000)), 308);
});

test("Shuyu 余额预警：还够不到 20 条 15 秒视频就提醒，按天一条；余额或单价拿不到不报", () => {
  /// 余额充足（够 100 条）：不报
  assert.equal(shuyuLowBalanceAlert({ balancePoints: 126_000, videoCostPoints: 1260, minVideos: 20 }), null);
  const low = shuyuLowBalanceAlert({ balancePoints: 24_000, videoCostPoints: 1260, minVideos: 20 });
  assert.equal(low?.kind, "provider_low_balance");
  assert.equal(low?.window, "day");
  assert.match(low?.title ?? "", /只够约 19 条/);
  assert.equal(shuyuLowBalanceAlert({ balancePoints: 25_200, videoCostPoints: 1260, minVideos: 20 }), null, "正好 20 条不报");
  assert.equal(shuyuLowBalanceAlert({ balancePoints: null, videoCostPoints: 1260, minVideos: 20 }), null);
  assert.equal(shuyuLowBalanceAlert({ balancePoints: 100, videoCostPoints: null, minVideos: 20 }), null);
  assert.equal(shuyuLowBalanceAlert({ balancePoints: 100, videoCostPoints: 1260, minVideos: 0 }), null, "0 = 关掉预警");

  assert.equal(shuyuMinVideosThreshold({}), 20);
  assert.equal(shuyuMinVideosThreshold({ OPS_ALERT_SHUYU_MIN_VIDEOS: "50" }), 50);
  assert.equal(shuyuMinVideosThreshold({ OPS_ALERT_SHUYU_MIN_VIDEOS: "0" }), 0);
  assert.equal(shuyuMinVideosThreshold({ OPS_ALERT_SHUYU_MIN_VIDEOS: "abc" }), 20);
});

test("能力告警照实说是哪一项：graphics 是生成 Logo 的，不是图文", () => {
  const alert = capabilityTransitionAlert({ status: "available" }, { key: "graphics", status: "unavailable", reason: "quota" });
  assert.equal(alert?.title, "Logo 生成已暂停");
});
