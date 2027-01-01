import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RETURN_PATH, safeReturnPath } from "../src/lib/safe-return-path";

test("站内工作台的路径原样回去，查询串与锚点都带上", () => {
  for (const path of ["/app", "/app/create", "/app/library/abc123", "/app/create?retry=x&hook=price#captions"]) {
    assert.equal(safeReturnPath(path), path);
  }
});

test("外站、别的协议、站内但不是工作台的地址，一律回创作页", () => {
  const refused = [
    null,
    undefined,
    "",
    "https://evil.example",
    "//evil.example/app",
    "//app/create",
    "javascript:alert(1)",
    "data:text/html,hi",
    "/login",
    "/application",
    "/api/auth/signout",
    "/app/../login",
    "/app/%2e%2e/login",
  ];
  for (const raw of refused) assert.equal(safeReturnPath(raw), DEFAULT_RETURN_PATH, String(raw));
});

test("浏览器会当成外站的写法：反斜杠、中间夹着制表符或换行", () => {
  for (const raw of ["/\\evil.example", "\\\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example/app", "\t//evil.example"]) {
    /// 先证明这些写法真的会跳出去，旧判断只看前两个字符
    assert.equal(new URL(raw, "https://aivora.test").host, "evil.example", JSON.stringify(raw));
    assert.equal(safeReturnPath(raw), DEFAULT_RETURN_PATH, JSON.stringify(raw));
  }
});
