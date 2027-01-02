import assert from "node:assert/strict";
import test from "node:test";

import nextConfig, { securityHeaders } from "../next.config";

/**
 * 全站安全响应头：脚本只认自己站上的；上传、放片、Next 自己的内联脚本不能被挡。
 * （浏览器里真跑过的那一遍：生产构建 + 全部页面 + 直传到 https://vercel.com/api/blob + 放成片，零违规。）
 */

function headerMap(dev: boolean): Map<string, string> {
  return new Map(securityHeaders(dev).map(({ key, value }) => [key, value]));
}

function policy(dev: boolean): Map<string, string[]> {
  const raw = headerMap(dev).get("Content-Security-Policy") ?? "";
  return new Map(
    raw.split("; ").map((directive) => {
      const [name, ...sources] = directive.split(" ");
      return [name, sources];
    }),
  );
}

test("每个地址都带上这一组响应头", async () => {
  const rules = (await nextConfig.headers?.()) ?? [];
  assert.equal(rules[0].source, "/:path*");
  assert.deepEqual(rules[0].headers, securityHeaders(false), "tests do not run in development mode");
  const headers = headerMap(false);
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
  assert.equal(headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(headers.get("Strict-Transport-Security") ?? "", /^max-age=\d{8,}$/);
  for (const feature of ["camera", "microphone", "geolocation", "payment"]) {
    assert.match(headers.get("Permissions-Policy") ?? "", new RegExp(`\\b${feature}=\\(\\)`));
  }
});

test("线上只跑自己站上的脚本，页面不能被别的网站套进框里", () => {
  const csp = policy(false);
  assert.deepEqual(csp.get("script-src"), ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(csp.get("default-src"), ["'self'"]);
  assert.deepEqual(csp.get("object-src"), ["'none'"]);
  assert.deepEqual(csp.get("base-uri"), ["'self'"]);
  assert.deepEqual(csp.get("form-action"), ["'self'"]);
  assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
  assert.doesNotMatch(headerMap(false).get("Content-Security-Policy") ?? "", /unsafe-eval|http:|ws:|\*/);
});

test("直传存储、放成片、本机预览图都放行", () => {
  const csp = policy(false);
  assert.ok(csp.get("connect-src")?.includes("https:"), "the browser uploads straight to the storage API on another host");
  for (const directive of ["img-src", "media-src"]) {
    for (const source of ["'self'", "https:", "blob:", "data:"]) {
      assert.ok(csp.get(directive)?.includes(source), `${directive} ${source}`);
    }
  }
});

test("开发模式多放行热更新与本机联调，其余规则不变", () => {
  const live = policy(false);
  const dev = policy(true);
  assert.ok(dev.get("script-src")?.includes("'unsafe-eval'"));
  assert.ok(dev.get("connect-src")?.includes("ws:"));
  for (const [name, sources] of live) {
    assert.ok(sources.every((source) => dev.get(name)?.includes(source)), name);
  }
  const missingInDev = [...headerMap(false).keys()].filter((key) => !headerMap(true).has(key));
  assert.deepEqual(missingInDev, ["X-Content-Type-Options"], "the dev server mislabels one of Next's own scripts");
});

test("首页的照片、短片和曲库让浏览器留一天，别的地址不许跟着缓存", async () => {
  const cached = ((await nextConfig.headers?.()) ?? []).filter((rule) => rule.headers.some((header) => header.key === "Cache-Control"));
  assert.deepEqual(cached, ["/landing/:path*", "/audio/bgm/:path*"].map((source) => ({
    source,
    headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
  })));
});
