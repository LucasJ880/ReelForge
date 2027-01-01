import assert from "node:assert/strict";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { batchCreateErrorMessage, shouldResetDispatchAttempt } from "../src/lib/api/customer-video-dispatch-recovery";
import { dispatchFailureReasons } from "../src/lib/api/customer-video-dispatch";
import { customerApiErrorCodes, customerRecoveryActions } from "../src/lib/contracts/customer-api";
import { noticeFromPayload } from "../src/lib/create/create-notice";

const FALLBACK = "no words for this one";

/// 2026-12-31：下一步写进每个错误自己的那句话里（全站一张文案表），不再另外拼一句按 action 取的提示
test("H1 UI contract: every dispatch failure says what happened and what to do, in every interface language", () => {
  for (const locale of LOCALES) {
    for (const code of customerApiErrorCodes) {
      const { text } = noticeFromPayload({ code, action: "contact_support" }, locale, FALLBACK);
      assert.notEqual(text, FALLBACK, `${code} must have its own sentence in ${locale}`);
      assert.ok(text.length >= 10, `${code} must have guidance in ${locale}`);
      if (locale !== "zh-CN") assert.doesNotMatch(text, /[\u3400-\u9fff]/, `${code} in ${locale}`);
    }
  }
});

test("a precise reason wins over the code, and an unknown one never leaks", () => {
  for (const locale of LOCALES) {
    for (const reason of dispatchFailureReasons) {
      assert.equal(noticeFromPayload({ code: "REQUEST_IN_PROGRESS", reason }, locale, FALLBACK).text, CUSTOMER_ERROR_COPY[locale][reason]);
    }
    assert.equal(
      noticeFromPayload({ code: "REQUEST_IN_PROGRESS", reason: "provider said 500" }, locale, FALLBACK).text,
      CUSTOMER_ERROR_COPY[locale].REQUEST_IN_PROGRESS,
    );
  }
});

test("a new submission key is used only when the server says nothing was kept", () => {
  const renewed = customerRecoveryActions.flatMap((action) =>
    [true, false].filter((retryable) => shouldResetDispatchAttempt({ retryable, action })).map((retryable) => `${retryable}:${action}`),
  );
  /// 「等几分钟再来」以前守着旧标识，服务端就一直重放同一个错误，按钮再也按不动
  assert.deepEqual(renewed, ["true:retry", "true:wait"]);
});

test("batch create selects customer copy by error code and never echoes Chinese into English UI", () => {
  const upstreamChinese = "当前模板每条至少需要 3 张图，实际只有 1 张";
  const english = batchCreateErrorMessage(
    "VALIDATION_FAILED",
    "en-US",
    upstreamChinese,
  );
  assert.match(english, /selected style.*product images.*batch settings/i);
  assert.doesNotMatch(english, /[\u3400-\u9fff]/);
  assert.equal(
    batchCreateErrorMessage("VALIDATION_FAILED", "zh-CN", upstreamChinese),
    upstreamChinese,
  );
  assert.doesNotMatch(
    batchCreateErrorMessage(undefined, "en-US", upstreamChinese),
    /[\u3400-\u9fff]/,
  );
});

