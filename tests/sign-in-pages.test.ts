import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { before } from "node:test";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { middleware } from "../src/middleware";

/**
 * 登录着的人打开登录页、注册页会被送回工作台。middleware 只看得懂 token，页面还要查库，
 * 两边判得不一样时不能来回跳：下面把「页面不认这次登录」也演一遍，数跳了几次。
 */

const ORIGIN = "https://sign-in-pages.aivora.test";
const SECRET = "sign-in-pages-secret";
const SESSION = "__Secure-next-auth.session-token";

before(() => {
  process.env.AUTH_SECRET = SECRET;
  process.env.NEXTAUTH_URL = ORIGIN;
});

const sessionCookie = async (claims: Record<string, unknown> = {}) =>
  `${SESSION}=${await encode({
    secret: SECRET,
    token: { sub: "user-1", id: "user-1", email: "owner@example.test", loginAt: Math.floor(Date.now() / 1000), ...claims },
  })}`;

function visit(path: string, cookie = "", headers: Record<string, string> = {}, method = "GET") {
  return middleware(new NextRequest(`${ORIGIN}${path}`, { method, headers: { ...headers, ...(cookie ? { cookie } : {}) } }));
}

const stays = (response: Response) => response.headers.get("x-middleware-next") === "1";
const sentTo = (response: Response) => {
  const location = response.headers.get("location");
  if (!location) return null;
  const url = new URL(location);
  return url.pathname + url.search;
};

/**
 * 一个浏览器从 start 走到停下为止：照 middleware 的跳转走、照它的 Set-Cookie 改 cookie；
 * 到了工作台的页面，页面那一层不认这次登录就像真的页面一样送回登录页。
 */
async function walk(start: string, cookie: string, pageAcceptsSession: boolean): Promise<string[]> {
  const pair = (text: string): [string, string] => [text.slice(0, text.indexOf("=")), text.slice(text.indexOf("=") + 1)];
  const jar = new Map(cookie.split("; ").filter(Boolean).map(pair));
  const trail = [start];
  for (let path = start; trail.length <= 8; trail.push(path)) {
    const response = await visit(path, [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = pair(line.split(";")[0]);
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    const next = sentTo(response) ?? (path.startsWith("/app") && !pageAcceptsSession ? `/login?from=${path}` : null);
    if (!next) return trail;
    path = next;
  }
  throw new Error(`来回跳个不停：${trail.join(" → ")}`);
}

test("登录着打开登录页、注册页：去 from 指的那一页，没有就去创作页；from 只认站内工作台", async () => {
  const cookie = await sessionCookie();
  for (const page of ["/login", "/register"]) {
    assert.equal(sentTo(await visit(page, cookie)), "/app/create", page);
    assert.equal(sentTo(await visit(`${page}?from=${encodeURIComponent("/app/library/a5readyen?tab=captions")}`, cookie)), "/app/library/a5readyen?tab=captions");
    assert.equal(sentTo(await visit(`${page}?from=${encodeURIComponent("//evil.example/app")}`, cookie)), "/app/create");
  }
});

test("没登录、token 解不开、提交表单：登录页照常打开", async () => {
  assert.ok(stays(await visit("/login")));
  assert.ok(stays(await visit("/register?from=/app/library")));
  assert.ok(stays(await visit("/login", `${SESSION}=not-a-token`)));
  assert.ok(stays(await visit("/login", await sessionCookie(), {}, "POST")));
  /// 别的公开页不受影响
  assert.ok(stays(await visit("/forgot-password", await sessionCookie())));
});

test("别处刚说过这次登录不算数（reason=expired、reset=done）：留在登录页，那句说明看得到", async () => {
  const cookie = await sessionCookie();
  assert.ok(stays(await visit("/login?from=%2Fapp%2Fcreate&reason=expired", cookie)));
  assert.ok(stays(await visit("/login?reset=done", cookie)));
});

test("页面那一层不认这次登录（换过密码后别的设备上的旧登录）：只跳一次，停在登录页", async () => {
  const cookie = await sessionCookie();
  assert.deepEqual(await walk("/login", cookie, false), ["/login", "/app/create", "/login?from=/app/create"]);
  assert.deepEqual(await walk("/app/library", cookie, false), ["/app/library", "/login?from=/app/library", "/app/library", "/login?from=/app/library"]);
  assert.deepEqual(await walk("/register", cookie, false), ["/register", "/app/create", "/login?from=/app/create"]);
  /// 两边都认：一步到位
  assert.deepEqual(await walk("/login?from=/app/products", cookie, true), ["/login?from=/app/products", "/app/products"]);
});

test("新版本发布之前的登录、登录满 7 天的：middleware 自己就不认，登录页不送人走", async () => {
  const previous = process.env.AIVORA_SESSION_RELEASE;
  process.env.AIVORA_SESSION_RELEASE = "release-b";
  try {
    const old = await sessionCookie({ release: "release-a" });
    assert.ok(stays(await visit("/login", old)));
    assert.deepEqual(await walk("/app/create", old, false), ["/app/create", "/login?from=%2Fapp%2Fcreate&reason=expired"]);
    assert.equal(sentTo(await visit("/login", await sessionCookie({ release: "release-b" }))), "/app/create");
  } finally {
    if (previous === undefined) delete process.env.AIVORA_SESSION_RELEASE;
    else process.env.AIVORA_SESSION_RELEASE = previous;
  }
  const weekOld = await sessionCookie({ loginAt: Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60 });
  assert.ok(stays(await visit("/login", weekOld)));
});

test("送走一次记 10 秒；预取照样送走，但不算一次", async () => {
  const cookie = await sessionCookie();
  const left = await visit("/login", cookie);
  assert.match(left.headers.get("set-cookie") ?? "", /^aivora_left_sign_in=1; Path=\/;.* Max-Age=10; HttpOnly; SameSite=lax$/i);
  for (const header of ["sec-purpose", "next-router-prefetch"]) {
    const prefetch = await visit("/login", cookie, { [header]: header === "sec-purpose" ? "prefetch" : "1" });
    assert.equal(sentTo(prefetch), "/app/create", header);
    assert.equal(prefetch.headers.get("set-cookie"), null, header);
  }
});

test("登录、注册成功后整页重新打开：账号的语言当场生效，退回去不是登录前留下的首页", () => {
  const login = readFileSync("src/app/(auth)/login/page.tsx", "utf8");
  const register = readFileSync("src/app/(auth)/register/page.tsx", "utf8");
  assert.ok(login.includes('window.location.replace(from.includes("#") ? from : `${from}${window.location.hash}`)'), "链接里的 #锚点带回去");
  assert.ok(register.includes('window.location.replace("/app/create")'));
  for (const source of [login, register]) assert.doesNotMatch(source, /useRouter|router\./);
});
