import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { PublicCapability } from "../src/lib/capabilities/registry";
import { troubledCapabilities } from "../src/app/(platform)/app/status/trouble";

/** 服务状态页先回答「现在能不能做」：一句话在最前，不正常的那几项紧跟着，逐项的明细在下面。 */
const item = (key: PublicCapability["key"], status: PublicCapability["status"]): PublicCapability => ({
  key,
  status,
  reason: status === "available" ? "ok" : "upstream",
  checkedAt: null,
  failingSince: null,
  label: { "en-US": key, "fr-CA": key, "zh-CN": key },
  message: { "en-US": "", "fr-CA": "", "zh-CN": "" },
  features: [],
});

test("不正常的那几项：暂停的在前，不稳定的在后，同档按登记的顺序；正常的、没开通的不算", () => {
  const items = [item("email", "not_configured"), item("video", "degraded"), item("image", "unavailable"), item("vision", "available"), item("text", "unavailable")];
  assert.deepEqual(troubledCapabilities(items).map((entry) => entry.key), ["text", "image", "video"]);
  assert.deepEqual(troubledCapabilities([item("text", "available")]), []);
});

test("页面的顺序：标题、那一句话、不正常的几项（各自从什么时候起、影响什么）、然后才是逐项明细", () => {
  const page = readFileSync("src/app/(platform)/app/status/page.tsx", "utf8");
  const order = ['data-testid="status-headline"', 'data-testid="status-trouble"', "words.failingSince", "item.message[locale]", "copy.restWorks", 'id="status-everything"'].map((mark) => page.indexOf(mark));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1]!)), JSON.stringify(order));
  assert.match(page, /troubled\.length === 0 \? good : plural\(locale, troubled\.length, copy\.trouble\)/);
  assert.doesNotMatch(page, /CapabilityBoard|readings/);
  assert.match(page, /item\.reason === "unchecked" \? null : <StatusTick/, "没检查过的不能写「正常」");
  /// 下面有一项写着「还没检查」，最上面就不能说「一切正常」
  assert.match(page, /const good = items\.some\(\(item\) => item\.reason === "unchecked"\) \? copy\.checkedGood : copy\.allGood;/);
});
