/**
 * X-SCAF-4：价目表里多出不认识的字段和 mode 时，严格 schema 与审计照常工作（夹具 JSON，不触网）。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listAuditedShuyuVideoPlans, shuyuPricesResponseSchema } from "../src/lib/providers/shuyu";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

test("当前价目表：严格 schema 照常解析", () => {
  assert.equal(shuyuPricesResponseSchema.safeParse(fixture("shuyu-prices-current.json")).success, true);
});

test("2.5 带 30s / 新 mode 上架不打穿价目表：只丢那一档，2.0 档照常可审计", () => {
  const parsed = shuyuPricesResponseSchema.safeParse(fixture("shuyu-prices-seedance25.json"));
  assert.equal(parsed.success, true, "一档不认识不能让整张表 invalid_response");
  const kept = parsed.success ? parsed.data.data.map((plan) => plan.plan_id) : [];
  assert.ok(kept.includes("video-plan-04"), "现有 2.0 档保留");
  /// 未知 mode 只被忽略，档本身保留；按 display_name 认成 2.5 家族（1080P = final，排在 draft 之后），
  /// model 不是 studio-video 的「Studio Video Pro」不入族。
  assert.ok(kept.includes("video-plan-25-1080"));
  const audited = parsed.success ? listAuditedShuyuVideoPlans(parsed.data.data).map((plan) => plan.planId) : [];
  assert.deepEqual(audited, ["video-plan-04", "video-plan-25-1080"]);
});
