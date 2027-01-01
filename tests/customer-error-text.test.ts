import assert from "node:assert/strict";
import test from "node:test";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { LOCALES } from "../src/i18n/config";
import { CustomerFacingError, customerErrorText, customerExceptionText } from "../src/lib/api/customer-error-text";
import { customerApiErrorCodes } from "../src/lib/contracts/customer-api";

test("失败的说法跟着界面语言走，绝不把服务端的原话摆出来", () => {
  const payload = { ok: false, code: "DIRECTOR_SCRIPT_FAILED", error: "AI 这次没能写出镜头脚本" };
  assert.match(customerErrorText(payload, "en-US", "x"), /^The AI director couldn't finish/);
  assert.match(customerErrorText(payload, "zh-CN", "x"), /没有扣额度/);
  assert.equal(customerErrorText({ code: "SOMETHING_NEW", error: "中文" }, "en-US", "Not saved."), "Not saved.");
  assert.equal(customerErrorText(null, "en-US", "Not saved."), "Not saved.");
  assert.equal(customerErrorText({ code: "toString" }, "en-US", "Not saved."), "Not saved.");
});

test("有细分原因就说细的", () => {
  assert.match(customerErrorText({ code: "VALIDATION_FAILED", reason: "NO_PRODUCT_PHOTO" }, "en-US", "x"), /photo of your product/);
});

test("网络断了不显示 Failed to fetch", () => {
  assert.match(customerExceptionText(new TypeError("Failed to fetch"), "en-US", "x"), /connection dropped/);
  assert.match(customerExceptionText(new DOMException("signal timed out", "TimeoutError"), "en-US", "x"), /connection dropped/);
  assert.equal(customerExceptionText(new DOMException("left the page", "AbortError"), "en-US", "x"), "x");
  assert.match(customerExceptionText(new CustomerFacingError("UPLOAD_STALLED"), "en-US", "x"), /got stuck/);
  assert.equal(customerExceptionText(new Error("内部错误"), "en-US", "Try again."), "Try again.");
});

test("每种界面语言的句子都齐，非中文界面里没有汉字", () => {
  const codes = Object.keys(CUSTOMER_ERROR_COPY["zh-CN"]);
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(CUSTOMER_ERROR_COPY[locale]).sort(), [...codes].sort(), locale);
    for (const [code, text] of Object.entries(CUSTOMER_ERROR_COPY[locale])) {
      assert.ok(text.length > 0, `${locale} ${code}`);
      if (locale !== "zh-CN") assert.doesNotMatch(text, /\p{Script=Han}/u, `${locale} ${code}`);
    }
  }
});

/// 2027-01-01：原来有四个码留给提交流程自己写文案；创作页改用这张表之后都补进来了，一个都不留在外面
test("接口约定的每一个错误码，这张表里都有话说", () => {
  const elsewhere = customerApiErrorCodes.filter((code) => !(code in CUSTOMER_ERROR_COPY["zh-CN"]));
  assert.deepEqual(elsewhere, []);
});
