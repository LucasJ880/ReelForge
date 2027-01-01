import assert from "node:assert/strict";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { shouldResetDispatchAttempt } from "../src/lib/api/customer-video-dispatch-recovery";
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
  /// 「等几分钟再来」和「额度用完了」以前守着旧标识，服务端就一直重放同一个答复：
  /// 过了那几分钟、加了额度，按钮还是按不动
  assert.deepEqual(renewed.sort(), ["false:view_usage", "true:retry", "true:view_usage", "true:wait"]);
});
