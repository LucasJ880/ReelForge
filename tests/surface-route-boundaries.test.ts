import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("public group exposes explicit loading and retryable error boundaries", () => {
  const loading = read("src/components/layout/surface-route-loading.tsx");
  const publicLoading = read("src/app/(public)/loading.tsx");

  assert.match(loading, /data-route-state="loading"/);
  assert.match(loading, /aria-busy="true"/);
  assert.match(publicLoading, /SurfaceRouteLoading/);
});

/**
 * 2027-01-01：公开页、根路由、根布局三处出错共用 ErrorNotice（以前公开页用的 SurfaceRouteError 是给登录后的页面写的，
 * 没有联系方式也没有回去的路）。重试从 reset() 改成整页重新加载：服务端那次失败的结果还在，原地重画没有用。
 */
test("every full-page error says what to do next: reload, go home, or write to us", () => {
  const notice = read("src/components/layout/error-notice.tsx");
  assert.match(notice, /role="alert"/);
  assert.match(notice, /data-route-state="error"/);
  assert.match(notice, /window\.location\.reload\(\)/);
  assert.match(notice, /<a href="\/"/);
  assert.doesNotMatch(notice, /next\/link/, "client navigation changes the URL but stays on global-error");
  assert.match(notice, /mailto:\$\{contact\}/);
  assert.match(notice, /useContactEmail\(\)/);
  for (const file of ["src/app/error.tsx", "src/app/(public)/error.tsx"]) assert.match(read(file), /<ErrorNotice\b/, file);

  const layout = read("src/app/layout.tsx");
  assert.match(layout, /<ContactProvider email=\{contactEmail\(\)\}>/, "the browser cannot read AIVORA_CONTACT_EMAIL itself");

  /// 根布局自己坏掉时它的语言、字体、样式都没有：global-error 自带外壳，从浏览器里读语言
  const global = read("src/app/global-error.tsx");
  for (const part of [/<html lang=/, /<body>/, /\.\/globals\.css/, /readPublicAddress/, /LOCALE_COOKIE/, /navigator\.languages/]) {
    assert.match(global, part);
  }
});

test("public boundaries keep the approved light surface topology", () => {
  const publicLoading = read("src/app/(public)/loading.tsx");
  const publicError = read("src/app/(public)/error.tsx");

  for (const source of [publicLoading, publicError]) {
    assert.doesNotMatch(source, /auth-studio-theme|studio-shell-theme/);
  }
});
