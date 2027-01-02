import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, isLocale, type Locale } from "@/i18n/config";
import { PUBLIC_ADDRESS_HEADER, readPublicAddress, type PublicAddress } from "@/i18n/public-address";
import { customerApiError } from "@/lib/contracts/customer-api";
import { decideDemoAccess, demoBlockedBody } from "@/lib/demo-account";
import { safeReturnPath } from "@/lib/safe-return-path";
import { evaluateSessionClaims } from "@/lib/session-policy";

const SESSION_COOKIE = /^(__Secure-)?next-auth\.session-token(\.\d+)?$/;

/// 作废的会话顺手把 cookie 清掉（含分片），浏览器不再拿着死 token 来回撞。
/// `__Secure-` 前缀的 cookie 必须带 Secure 才清得掉。
function clearSessionCookies(req: NextRequest, res: NextResponse): NextResponse {
  for (const { name } of req.cookies.getAll()) {
    if (!SESSION_COOKIE.test(name)) continue;
    res.cookies.set({
      name,
      value: "",
      expires: new Date(0),
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-"),
    });
  }
  return res;
}

function isPrefetch(req: NextRequest): boolean {
  const purpose = `${req.headers.get("sec-purpose")} ${req.headers.get("purpose")}`;
  return purpose.includes("prefetch") || req.headers.has("next-router-prefetch");
}

/** 真的打开了这一页。站内链接的预取和后台取数不算：鼠标划过一个法文链接，不该把整站换成法文。 */
function isPageVisit(req: NextRequest): boolean {
  const destination = req.headers.get("sec-fetch-dest");
  return req.method === "GET" && (!destination || destination === "document") && !isPrefetch(req);
}

/**
 * 公开页（首页、隐私、条款）：把访客打开的地址写进请求头，页面据此定语言、标题和规范地址。
 * 带语言的地址（/fr/privacy）改写到同一页，并记住这次选择，接着去登录、注册也是这种语言。
 */
function servePublicPage(req: NextRequest, address: PublicAddress): NextResponse {
  const headers = new Headers(req.headers);
  headers.set(PUBLIC_ADDRESS_HEADER, req.nextUrl.pathname);
  if (!address.locale) return NextResponse.next({ request: { headers } });

  const url = req.nextUrl.clone();
  url.pathname = address.page;
  const response = NextResponse.rewrite(url, { request: { headers } });
  if (isPageVisit(req)) rememberLocale(response, address.locale);
  return response;
}

function rememberLocale(response: NextResponse, locale: Locale): void {
  response.cookies.set({ name: LOCALE_COOKIE, value: locale, path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" });
}

/**
 * 登录后第一次在这台设备上打开页面，设备自己还没有语言：用账号上记着的那一种，这一次渲染就生效，并记进 cookie。
 * 不然在店里的电脑上选了法文，换到手机上整站是英文，在那儿下一单，邮件也跟着变成英文。
 */
function withAccountLocale(req: NextRequest, locale: Locale): NextResponse {
  const headers = new Headers(req.headers);
  headers.set("cookie", [req.headers.get("cookie"), `${LOCALE_COOKIE}=${locale}`].filter(Boolean).join("; "));
  const response = NextResponse.next({ request: { headers } });
  rememberLocale(response, locale);
  return response;
}

const SIGN_IN_PAGES = new Set(["/login", "/register"]);
const LEFT_SIGN_IN_PAGE_COOKIE = "aivora_left_sign_in";

/**
 * 登录着的人打开登录页、注册页：送回 `from` 指的那一页，没有就去创作页。不然从旧的首页点「免费做 3 条」，
 * 看到的是一张空的注册表，再填一遍只得到「这个邮箱已经注册过」。
 *
 * 这里只看得懂 token；页面那一层还要查库（换过密码、账号停用），两边可能判得不一样。所以不会来回跳靠的是两条：
 * 别处刚说过这次登录不算数的（reason、reset）不送走；送走一次就记 10 秒，这 10 秒里又被送回来就留下，让人重新登录。
 */
async function leaveSignInPage(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = req.nextUrl;
  const staying =
    req.method !== "GET" || searchParams.has("reason") || searchParams.has("reset") || req.cookies.has(LEFT_SIGN_IN_PAGE_COOKIE);
  if (staying) return NextResponse.next();

  const token = await getToken({ req, secret: process.env.AUTH_SECRET });
  const signedIn =
    token !== null &&
    evaluateSessionClaims(token) === "ok" &&
    decideDemoAccess({ email: typeof token.email === "string" ? token.email : null, method: req.method, pathname: req.nextUrl.pathname }) === "allow";
  if (!signedIn) return NextResponse.next();

  const response = NextResponse.redirect(new URL(safeReturnPath(searchParams.get("from")), req.url));
  /// 预取不记：不然鼠标划过「登录」之后真点进去，就被当成第二次
  if (!isPrefetch(req)) {
    response.cookies.set({ name: LEFT_SIGN_IN_PAGE_COOKIE, value: "1", path: "/", maxAge: 10, httpOnly: true, sameSite: "lax" });
  }
  return response;
}

/// 要登录的页面都在 /app 下，接口都在 /api 下；/_next 是框架的内部地址，照旧一起拦
const SIGNED_IN_SEGMENTS = new Set(["app", "api", "_next"]);

/**
 * 不在放行名单里、也不在登录区里的地址就是打错了：交给 Next 出 404 页，不再把人送去登录。
 * 拿不准的一律算登录区，照旧先查登录：解不开的编码、解一次还剩 %、藏着反斜杠或 `..` 的，
 * 以及 `//app`、`/%61pp`、`/APP`、`/app.rsc` 这些变形写法。
 */
function inSignedInArea(pathname: string): boolean {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  const segments = path.split("/").filter(Boolean);
  if (/[%\\\p{Cc}]/u.test(path) || segments.some((segment) => /^\.+$/.test(segment))) return true;
  return SIGNED_IN_SEGMENTS.has(segments[0]?.toLowerCase().match(/^[\w-]*/)?.[0] ?? "");
}

/**
 * Phase 5 — middleware whitelist:
 *
 *  - `/login`, `/register`, `/api/auth/*` → 登录 / 公开注册 / NextAuth
 *  - `/forgot-password`, `/reset-password` → 密码找回两页（接口在 `/api/auth/password-reset/*`，随 `/api/auth` 放行）
 *  - `/`, `/privacy`, `/terms` 与它们的语言地址（`/en`、`/fr/privacy`…）→ 公开页，见 servePublicPage
 *  - `/demo` → public/demo 下的公开演示素材（旧 demo 页面与 `/api/demo` 的候补登记接口都已删除，2026-11-16）
 *  - `/api/cron/*` → 定时任务（带 cron secret 鉴权，不走 NextAuth）
 *  - `/api/internal/*` → 外部 runner（stitch / digital-human 等）回调与领单。
 *    这些路由统一不走 NextAuth，而是各自在 handler 内用 `Bearer ${CRON_SECRET}` 自鉴权
 *    （见 src/app/api/internal/**\/route.ts）。新增 internal runner 路由时务必保持这一约定，
 *    否则放行后会绕过鉴权。
 *
 * 更早的旧地址（`/orders`、`/admin`、`/projects`、`/wizard`…）在进到这里之前就被 next.config.ts 的 redirects 转走了。
 *
 * 要登录才能用的新页面一律放在 /app 下：不在名单里的别的地址会直接放行给 Next 出 404（见 inSignedInArea），
 * 在根下面另开一个私有目录等于没有登录检查（tests/middleware-public-addresses.test.ts 会拦）。
 */
const publicPaths = [
  "/login",
  "/register",
  /// 忘记密码 / 设置新密码：没登录的人才用得上
  "/forgot-password",
  "/reset-password",
  "/api/auth",
  "/privacy",
  "/terms",
  "/demo",
  // 健康检查端点：设计上无鉴权、已脱敏（见 src/app/api/health/route.ts 安全约定），
  // 供监控 / Vercel 探活直接拉，否则会被当作未登录 401 拦截。
  "/api/health",
];

// 青砚 aivora-sync 是外部定时任务，出示不了 NextAuth 会话（PRD §9）。
// 只放行精确路径，不用前缀：以后新增 /api/videos/* 子路由时必须各自单独评估，
// 不能被这一条顺带放开。route handler 里的 machineAuthFailure 是 fail-closed 的
// （CRON_SECRET 缺失直接 503），它才是真正的守卫。
const exactPublicPaths = [
  "/api/videos",
  /// 青砚回灌渠道指标（PRD §4 R2）。同样由 machineAuthFailure fail-closed 守卫。
  "/api/performance",
  /// 公开表单（询盘 / 试点申请）：只放行这两个精确的提交端点，handler 内做蜜罐、
  /// 限流与校验；工作台的询盘管理接口在 /api/leads 下，仍走会话鉴权。
  "/api/public/leads",
  "/api/public/pilot-applications",
  /// 机器视频任务只放行精确的创建路径。查询带任务 id，由下面的正则单独放行。
  /// 鉴权在路由内，使用 MACHINE_VIDEO_API_TOKEN，不接受 CRON_SECRET。
  "/api/machine/video-tasks",
  /// 机器上传素材（同一把 MACHINE_VIDEO_API_TOKEN，鉴权在路由内 fail-closed）。
  "/api/machine/assets",
  /// 给搜索引擎看的两份清单，里面只有公开页
  "/robots.txt",
  "/sitemap.xml",
];

/// 匿名访客入口：商家询盘页 /l/[slug] 与追踪链接 /t/[code]，只放行单段路径。
const publicPatterns = [
  /^\/l\/[a-z0-9-]{2,64}$/,
  /^\/t\/[A-Za-z0-9_-]{4,32}$/,
  /^\/api\/machine\/video-tasks\/[a-z0-9]{8,32}$/i,
  /// 机器视频任务取消：同一把 MACHINE_VIDEO_API_TOKEN，在路由内鉴权
  /^\/api\/machine\/video-tasks\/[a-z0-9]{8,32}\/cancel$/i,
];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const publicAddress = readPublicAddress(pathname);
  if (publicAddress) return servePublicPage(req, publicAddress);
  if (SIGN_IN_PAGES.has(pathname)) return leaveSignInPage(req);

  const isPublic =
    exactPublicPaths.includes(pathname) ||
    publicPatterns.some((pattern) => pattern.test(pathname)) ||
    publicPaths.some((p) => pathname === p || pathname.startsWith(p + "/")) ||
    pathname.startsWith("/api/cron") ||
    pathname.startsWith("/api/internal/");

  if (isPublic || !inSignedInArea(pathname)) return NextResponse.next();

  const token = await getToken({
    req,
    secret: process.env.AUTH_SECRET,
  });

  /// 演示账号：生产环境的会话一律作废（不等 AUTH_SECRET 轮换）；允许登录的环境
  /// 里也只读，写请求 403。判定见 src/lib/demo-account.ts。
  const demoAccess = token
    ? decideDemoAccess({
        email: typeof token.email === "string" ? token.email : null,
        method: req.method,
        pathname,
      })
    : "allow";

  /// 会话安全闸（session-policy）：登录满 7 天、或不是本次发布签发的登录一律作废。
  /// 闲置超时由 token 自己的 exp 管，getToken 已经判过。
  const sessionExpired = token !== null && evaluateSessionClaims(token) !== "ok";

  if (!token || sessionExpired || demoAccess === "unauthenticated") {
    if (pathname.startsWith("/api/")) {
      const response = NextResponse.json(
        customerApiError({
          code: "AUTH_REQUIRED",
          message: sessionExpired ? "登录已失效，请重新登录" : "未登录",
          retryable: false,
          action: "sign_in",
        }),
        { status: 401 },
      );
      return token ? clearSessionCookies(req, response) : response;
    }
    const loginUrl = new URL("/login", req.url);
    /// 带上查询参数：?retry= / ?resume= 这些链接登录完要回到原来那一步（和 sessionExpiredLoginUrl 一致）
    loginUrl.searchParams.set("from", pathname + req.nextUrl.search);
    if (sessionExpired) loginUrl.searchParams.set("reason", "expired");
    const response = NextResponse.redirect(loginUrl);
    return token ? clearSessionCookies(req, response) : response;
  }

  if (demoAccess === "blocked") {
    return NextResponse.json(demoBlockedBody(), { status: 403 });
  }

  if (pathname.startsWith("/api/")) {
    /// 登录后才拿得到的答复，哪一层缓存都不许留底。这里写的会盖过路由自己写的那一条（实测）；
    /// 登录区里的路由写的本来也都是 no-store，要给某个登录后的接口开缓存得先改这里
    return NextResponse.next({ headers: { "Cache-Control": "private, no-store" } });
  }
  if (isLocale(token.locale) && !req.cookies.has(LOCALE_COOKIE) && isPageVisit(req)) {
    return withAccountLocale(req, token.locale);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    /**
     * 不进 middleware 的：Next.js 自己的静态资源，和 public/ 下的图片、片子、声音、字体（按地址结尾的扩展名认）。
     * /api、/app 下的地址不管长什么样都进：以前写的是「网址里任何地方出现 .png」，/api/x.png/y 整个绕过了这里。
     * 静态文件不进是为了首页：middleware 跑在 CDN 缓存之前，每张图、每段片子的每次分段请求都要多等一次函数调用。
     */
    "/((?!_next/static|_next/image|favicon.ico|(?!api/|app/).*\\.(?:png|jpg|jpeg|svg|ico|webp|gif|mp4|webm|mov|m4v|mp3|wav|ogg|woff2)$).*)",
  ],
};
