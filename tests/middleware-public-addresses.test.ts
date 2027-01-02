import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { before } from "node:test";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { LOCALES, LOCALE_COOKIE, PUBLISHED_LOCALES } from "../src/i18n/config";
import {
  PUBLIC_ADDRESS_HEADER,
  PUBLIC_PAGES,
  addressAfterSwitch,
  localizedPath,
  publicHref,
  readPublicAddress,
} from "../src/i18n/public-address";
import { config, middleware } from "../src/middleware";

/**
 * 公开页的语言地址，和「打错的地址看到 404 页」这条新规矩的边界：
 * 登录区（/app 与 /api）的保护和以前一模一样，编码、连写斜杠、大小写都打不开口子。
 */

const ORIGIN = "https://public-addresses.aivora.test";

before(() => {
  process.env.AUTH_SECRET = "middleware-public-addresses-secret";
  process.env.NEXTAUTH_URL = ORIGIN;
});

function visit(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return middleware(new NextRequest(`${ORIGIN}${path}`, init));
}

const passedTo = (response: Response) => response.headers.get(`x-middleware-request-${PUBLIC_ADDRESS_HEADER}`);
const rewrittenTo = (response: Response) => response.headers.get("x-middleware-rewrite");
const loginRedirect = (response: Response) => {
  const location = response.headers.get("location");
  return location ? new URL(location).pathname : null;
};

/* ── 语言地址 ───────────────────────────────────────────────────────── */

test("语言地址：每种语言、每个公开页都能互相换算；没上线的语言认不出来", () => {
  for (const locale of LOCALES) {
    for (const page of PUBLIC_PAGES) {
      const path = localizedPath(locale, page);
      assert.deepEqual(readPublicAddress(path, LOCALES), { page, locale }, path);
      assert.equal(readPublicAddress(path, LOCALES.filter((code) => code !== locale)), null, `${path} 没上线时不认`);
    }
  }
  assert.deepEqual(readPublicAddress("/"), { page: "/", locale: null });
  assert.deepEqual(readPublicAddress("/terms"), { page: "/terms", locale: null });
  for (const path of ["", "/login", "/FR", "/fr/", "/fr/login", "/fr/app", "/privacy/film-emails", "/english"]) {
    assert.equal(readPublicAddress(path, LOCALES), null, path);
  }
  assert.equal(publicHref({ page: "/", locale: "fr-CA" }, "/privacy"), "/fr/privacy");
  assert.equal(publicHref({ page: "/", locale: null }, "/privacy"), "/privacy");
  assert.equal(publicHref(null, "/"), "/");
});

test("换语言：地址里写明语言的换到新语言的地址，别的地址原地不动", () => {
  const cases: Array<[string, string]> = [
    ["/fr", "/en"],
    ["/fr/privacy?from=ad#cookies", "/en/privacy?from=ad#cookies"],
    ["/zh/terms", "/en/terms"],
    ["/", "/"],
    ["/app/library/abc?tab=captions", "/app/library/abc?tab=captions"],
    /// 邮件里来的链接用参数写明语言：不去掉的话，菜单点了没有用
    ["/privacy/film-emails?t=user.sig&lang=fr-CA", "/privacy/film-emails?t=user.sig"],
    /// 创作页的 lang 说的是片子用哪种语言念：去掉就成了另一张表单，改好的描述也就没了
    ["/app/create?retry=order-1&lang=fr-CA", "/app/create?retry=order-1&lang=fr-CA"],
  ];
  for (const [from, to] of cases) assert.equal(addressAfterSwitch(ORIGIN + from, "en-US"), ORIGIN + to, from);
});

test("不带语言的公开页：照常打开，地址写进请求头，不动语言 cookie", async () => {
  for (const page of PUBLIC_PAGES) {
    const response = await visit(page);
    assert.equal(response.headers.get("x-middleware-next"), "1", page);
    assert.equal(passedTo(response), page);
    assert.equal(response.headers.get("set-cookie"), null, page);
  }
});

test("带语言的地址：改写到同一页、保留查询参数、记住这种语言", async () => {
  for (const locale of PUBLISHED_LOCALES) {
    for (const page of PUBLIC_PAGES) {
      const path = localizedPath(locale, page);
      const response = await visit(`${path}?utm_source=flyer`, { headers: { "sec-fetch-dest": "document" } });
      const target = new URL(rewrittenTo(response) ?? "");
      assert.equal(target.pathname + target.search, `${page}?utm_source=flyer`, path);
      assert.equal(passedTo(response), path);
      const cookie = response.headers.get("set-cookie") ?? "";
      assert.match(cookie, new RegExp(`^${LOCALE_COOKIE}=${locale};`), path);
      assert.match(cookie, /Path=\/;/);
      assert.match(cookie, /Max-Age=31536000/);
      assert.match(cookie, /SameSite=lax/i);
    }
  }
});

test("预取、站内取数、探活和提交不算「打开了这一页」，不改语言选择", async () => {
  const notVisits: Array<Parameters<typeof visit>[1]> = [
    { headers: { "sec-fetch-dest": "empty" } },
    { headers: { "sec-fetch-dest": "document", "sec-purpose": "prefetch;prerender" } },
    { headers: { purpose: "prefetch" } },
    { method: "HEAD" },
    { method: "POST" },
  ];
  for (const init of notVisits) {
    const response = await visit("/zh/privacy", init);
    assert.equal(new URL(rewrittenTo(response) ?? "").pathname, "/privacy", JSON.stringify(init));
    assert.equal(response.headers.get("set-cookie"), null, JSON.stringify(init));
  }
});

/* ── 打错的地址 ─────────────────────────────────────────────────────── */

test("打错的地址交给 Next 出 404 页，不再送去登录；给搜索引擎的两份清单匿名可读", async () => {
  const unknown = [
    "/pricing",
    "/privcy",
    "/forgot-password-evil",
    "/application",
    "/apis",
    "/en/login",
    "/de",
    "/fr/pricing",
    "/l/Maple-Shop",
    "/l/a/b",
    "/%E4%BB%B7%E6%A0%BC",
    "/robots.txt",
    "/sitemap.xml",
  ];
  for (const path of unknown) {
    const response = await visit(path);
    assert.equal(response.headers.get("x-middleware-next"), "1", path);
    assert.equal(rewrittenTo(response), null, path);
    assert.equal(response.headers.get("set-cookie"), null, path);
  }
});

test("没上线的语言从地址进不去：既不改写，也不记 cookie", async () => {
  for (const locale of LOCALES.filter((code) => !PUBLISHED_LOCALES.includes(code))) {
    for (const page of PUBLIC_PAGES) {
      const response = await visit(localizedPath(locale, page));
      assert.equal(rewrittenTo(response), null, locale);
      assert.equal(response.headers.get("set-cookie"), null, locale);
    }
  }
});

/* ── 登录区的保护原样 ───────────────────────────────────────────────── */

/** 按 src/app 里真实的文件列出所有地址；动态段填一个样例值。 */
function realRoutes(dir = "src/app", path = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return /^(page|route)\.tsx?$/.test(entry.name) ? [path || "/"] : [];
    if (entry.name.startsWith("(")) return realRoutes(join(dir, entry.name), path);
    const segment = entry.name.replace(/^\[.*\]$/, "sample0001");
    return realRoutes(join(dir, entry.name), `${path}/${segment}`);
  });
}

/** 匿名就能到的接口：各自在路由里验 cron / 机器凭证，或者本来就是公开表单。新增一条要在这里写明。 */
const ANONYMOUS_API = [
  /^\/api\/auth\//,
  /^\/api\/health(\/|$)/,
  /^\/api\/cron\//,
  /^\/api\/internal\//,
  /^\/api\/machine\//,
  /^\/api\/(videos|performance|public\/leads|public\/pilot-applications)$/,
];

test("仓库里每一个要登录的页面和接口：没登录时页面去登录页、接口回 401", async () => {
  const routes = realRoutes();
  const pages = routes.filter((path) => path === "/app" || path.startsWith("/app/"));
  const apis = routes.filter((path) => path.startsWith("/api/") && !ANONYMOUS_API.some((rule) => rule.test(path)));
  assert.ok(pages.length >= 10 && apis.length >= 30, `列出来的路由太少：${pages.length} 页 / ${apis.length} 接口`);

  for (const path of [...pages, "/app/no-such-page"]) {
    const response = await visit(path);
    assert.equal(response.status, 307, path);
    assert.equal(loginRedirect(response), "/login", path);
    assert.equal(new URL(response.headers.get("location") ?? "").searchParams.get("from"), path);
  }
  for (const path of [...apis, "/api", "/api/no-such-route", "/api/public", "/api/videos/sample0001"]) {
    for (const method of ["GET", "POST"]) {
      const response = await visit(path, { method });
      /// "/api" 本身不带尾斜杠，和以前一样按页面处理
      assert.equal(response.status, path === "/api" ? 307 : 401, `${method} ${path}`);
    }
  }
});

test("src/app 根下只有登录区和写明公开的几段：新开一个私有目录必须放进 /app", () => {
  const ANONYMOUS_SEGMENTS = new Set([
    "", "login", "register", "forgot-password", "reset-password", "privacy", "terms", "l", "t",
  ]);
  const other = realRoutes()
    .map((path) => path.split("/")[1])
    .filter((segment) => segment !== "app" && segment !== "api" && !ANONYMOUS_SEGMENTS.has(segment));
  assert.deepEqual(other, []);
});

test("编码、连写斜杠、大小写和框架后缀都打不开登录区", async () => {
  const disguised = [
    "//app/create",
    "///app",
    "/%61pp/create",
    "/a%70p",
    "/app%2Fcreate",
    "/%2Fapp/create",
    "/%2f%2fapp/create",
    "/%2561pp/create",
    "/%25%36%31pp",
    "/APP/create",
    "/App",
    "/app.rsc",
    "/app;x=1/create",
    "/app%3Fx",
    "/app%00/create",
    "/app.segments/_tree.segment.rsc",
    "/foo/..%2fapp/create",
    "/foo%5c..%5capp",
    "/%E0%A4%A",
    "//api/leads",
    "/%61pi/leads",
    "/API/leads",
    "/api%2Fleads",
    "/_next/data/build/app/create.json",
  ];
  for (const path of disguised) {
    const response = await visit(path);
    assert.ok(response.status === 307 || response.status === 401, `${path} → ${response.status}`);
    assert.notEqual(response.headers.get("x-middleware-next"), "1", path);
  }
});

test("去登录的路上带着查询参数：登录完回到原来那一步，不是空白的创作页", async () => {
  for (const path of ["/app/create?retry=order123", "/app/create?resume=sb1&lang=fr-CA", "/app/library?x=1"]) {
    const response = await visit(path);
    assert.equal(new URL(response.headers.get("location") ?? "").searchParams.get("from"), path);
  }
});

test("哪些地址进 middleware（用 Next 自己编译 matcher 的那个函数判）：登录区里长得像文件的也进，public/ 下的静态文件不进", async () => {
  const { getMiddlewareMatchers } = createRequire(import.meta.url)("next/dist/build/analysis/get-page-static-info") as {
    getMiddlewareMatchers: (matcher: unknown, config: { basePath: string }) => Array<{ regexp: string }>;
  };
  const [{ regexp }] = getMiddlewareMatchers(config.matcher, { basePath: "" });
  const runs = (path: string) => new RegExp(regexp).test(path);

  for (const path of ["/api/x.png/y", "/api/products/x.png", "/api/library/a.mp4/cancel", "/app/library/x.png", "/app/x.mp4"]) {
    assert.ok(runs(path), `${path} 没进 middleware`);
    const response = await visit(path);
    assert.ok(response.status === 307 || response.status === 401, `${path} → ${response.status}`);
  }
  for (const path of ["/", "/fr", "/privacy", "/login", "/app/create", "/api/products", "/l/maple-shop"]) assert.ok(runs(path), path);
  /// 首页的图、片子、字体：middleware 跑在 CDN 缓存之前，它们不该每次都多等一次函数调用
  for (const path of [
    "/landing/desk-en.mp4", "/og/en-CA-winter.jpg", "/icon.svg", "/audio/bgm/upbeat-pop.mp3", "/fonts/a.woff2",
    "/_next/static/chunks/main.js", "/_next/image", "/favicon.ico",
  ]) {
    assert.equal(runs(path), false, path);
  }
});

test("换了设备：这台设备还没有自己的语言时，登录后的页面用账号上记着的那一种，并记进 cookie", async () => {
  const session = async (locale?: string) =>
    `__Secure-next-auth.session-token=${await encode({
      secret: "middleware-public-addresses-secret",
      token: { sub: "user-1", email: "owner@example.test", loginAt: Math.floor(Date.now() / 1000), ...(locale ? { locale } : {}) },
    })}`;
  const french = await session("fr-CA");

  const first = await visit("/app/library", { headers: { cookie: french, "accept-language": "en-CA" } });
  assert.equal(first.headers.get("x-middleware-next"), "1");
  assert.match(first.headers.get("set-cookie") ?? "", new RegExp(`${LOCALE_COOKIE}=fr-CA;.*Max-Age=31536000`, "i"));
  assert.match(first.headers.get("x-middleware-request-cookie") ?? "", new RegExp(`${LOCALE_COOKIE}=fr-CA$`), "这一次渲染就是法文，不用等下一次");

  /// 这台设备自己选过语言：不动它
  const chosen = await visit("/app/library", { headers: { cookie: `${french}; ${LOCALE_COOKIE}=zh-CN` } });
  assert.equal(chosen.headers.get("set-cookie"), null);
  assert.equal(chosen.headers.get("x-middleware-request-cookie"), null);
  /// 账号上没记过、或者记的不是一种语言：照浏览器的来
  for (const cookie of [await session(), await session("de-DE")]) {
    assert.equal((await visit("/app/library", { headers: { cookie } })).headers.get("set-cookie"), null);
  }
  /// 接口和预取不算打开页面；登录后的接口答复一律不许缓存
  const api = await visit("/api/products", { headers: { cookie: french } });
  assert.equal(api.headers.get("set-cookie"), null);
  assert.equal(api.headers.get("cache-control"), "private, no-store");
  assert.equal((await visit("/app/library", { headers: { cookie: french, "sec-purpose": "prefetch" } })).headers.get("set-cookie"), null);
});
