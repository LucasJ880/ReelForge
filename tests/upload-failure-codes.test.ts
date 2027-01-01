import assert from "node:assert/strict";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import { CUSTOMER_ERROR_COPY } from "../src/i18n/error-copy";
import { customerExceptionText } from "../src/lib/api/customer-error-text";
import { UploadFailure, uploadBlobWithProgress, uploadFailureCode } from "../src/lib/upload/blob-xhr";

/**
 * 上传失败以前是一句写死的中文（英文页面也照样显示），或者服务端那句「当前 MVP 仅支持…」。
 * 现在抛错误码，界面按语言说话。
 */

test("上传接口的失败认成错误码：额度用完说的是上传空间，不是视频条数", () => {
  assert.equal(uploadFailureCode(429, { code: "QUOTA_EXCEEDED" }), "UPLOAD_QUOTA_EXCEEDED");
  assert.equal(uploadFailureCode(429, { code: "RATE_LIMITED" }), "RATE_LIMITED");
  assert.equal(uploadFailureCode(401, null), "AUTH_REQUIRED");
  assert.equal(uploadFailureCode(413, { code: "VALIDATION_FAILED" }), "FILE_TOO_LARGE");
  assert.equal(uploadFailureCode(415, { code: "VALIDATION_FAILED" }), "FILE_TYPE_NOT_SUPPORTED");
  assert.equal(uploadFailureCode(503, { code: "STORAGE_UNAVAILABLE" }), "STORAGE_UNAVAILABLE");
  assert.equal(uploadFailureCode(500, null), "UPLOAD_FAILED");
  assert.equal(uploadFailureCode(400, { code: "VALIDATION_FAILED", reason: "FILE_HEIC" }), "FILE_HEIC", "服务端给了细分原因就用它");
  assert.equal(uploadFailureCode(400, { code: "VALIDATION_FAILED", reason: "toString" }), "UPLOAD_FAILED", "不认得的原因不当成错误码");
});

/// 2027-01-01：品牌页、欢迎页也改用 customerExceptionText 了，没有页面再直接显示 message，里面就是错误码（日志好搜）
test("上传失败：错误里只有错误码，每种界面语言都说得出一句话", () => {
  const failure = new UploadFailure("UPLOAD_STALLED");
  assert.deepEqual([failure.name, failure.code, failure.message], ["UploadFailure", "UPLOAD_STALLED", "UPLOAD_STALLED"]);
  for (const locale of LOCALES) {
    assert.equal(customerExceptionText(failure, locale, "x"), CUSTOMER_ERROR_COPY[locale].UPLOAD_STALLED);
  }
});

test("传到一半取消：存储客户端正在两次重试之间干等，也当场算数，不用等它睡醒", async () => {
  const original = { fetch: globalThis.fetch, api: process.env.VERCEL_BLOB_API_URL };
  /// 存储地址指到一个不通的端口：真的存储客户端第一次就连不上，然后睡 1–2 秒再试
  process.env.VERCEL_BLOB_API_URL = "http://127.0.0.1:1";
  globalThis.fetch = (async () =>
    Response.json({ ok: true, ticket: "t", clientToken: "vercel_blob_client_store_x", pathname: "uploads/a.jpg" })) as typeof fetch;
  try {
    const controller = new AbortController();
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg", { type: "image/jpeg" });
    const outcome = uploadBlobWithProgress({ file, signal: controller.signal }).then(
      () => "uploaded",
      (error: unknown) => (error instanceof DOMException ? error.name : String(error)),
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    controller.abort();
    const tooLate = new Promise((resolve) => setTimeout(resolve, 300, "still waiting"));
    assert.equal(await Promise.race([outcome, tooLate]), "AbortError");
  } finally {
    globalThis.fetch = original.fetch;
    if (original.api === undefined) delete process.env.VERCEL_BLOB_API_URL;
    else process.env.VERCEL_BLOB_API_URL = original.api;
  }
});

test("上传：服务端拒收、网断了、商家取消，各抛各的", async () => {
  const original = globalThis.fetch;
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg", { type: "image/jpeg" });
  const failWith = async (respond: () => Promise<Response>, signal?: AbortSignal) => {
    globalThis.fetch = respond as typeof fetch;
    try {
      await uploadBlobWithProgress({ file, signal });
    } catch (error) {
      return error;
    } finally {
      globalThis.fetch = original;
    }
    throw new Error("应该失败");
  };
  const refused = await failWith(async () =>
    Response.json({ ok: false, code: "VALIDATION_FAILED", error: "素材上传失败：当前 MVP 仅支持 mp4…" }, { status: 415 }),
  );
  assert.ok(refused instanceof UploadFailure);
  assert.equal(refused.code, "FILE_TYPE_NOT_SUPPORTED");
  assert.doesNotMatch(refused.message, /MVP/, "不显示服务端那句话");

  const dropped = await failWith(async () => {
    throw new TypeError("Failed to fetch");
  });
  assert.ok(dropped instanceof UploadFailure);
  assert.equal(dropped.code, "UPLOAD_FAILED");

  const controller = new AbortController();
  controller.abort();
  const cancelled = await failWith(async () => {
    throw new DOMException("aborted", "AbortError");
  }, controller.signal);
  assert.ok(cancelled instanceof DOMException);
  assert.equal(cancelled.name, "AbortError", "自己取消的不算失败");
});
