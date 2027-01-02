import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getAuthCopy } from "../src/i18n/auth-copy";
import { LOCALES, type Locale } from "../src/i18n/config";
import { DOUYIN_KIT_COPY } from "../src/i18n/douyin-kit-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { PUBLIC_PAGE_COPY } from "../src/i18n/public-copy";

/** 第二轮评审后改的几处，都在登录之前的页面上：每一处以前是什么毛病，写在各自的测试名里。 */
const read = (file: string) => readFileSync(file, "utf8");

test("标签页标题一个样子：首页也用「·」；退订页和抖音发布包带上 Aivora", () => {
  for (const locale of LOCALES) assert.match(getGrowthCopy(locale).landing.metaTitle, /^Aivora · \S/, locale);
  assert.match(read("src/app/(public)/privacy/film-emails/page.tsx"), /title: `\$\{getFilmEmailCopy\(locale\)\.page\.title\} · Aivora`/);
  assert.match(read("src/app/(platform)/app/library/[id]/douyin/page.tsx"), /export const metadata: Metadata = \{ title: `\$\{copy\.title\} · Aivora` \};/);
  assert.equal(DOUYIN_KIT_COPY.title, "抖音发布包");
});

test("/favicon.ico 不再是 404：一个文件里有 16 和 32 像素两张", () => {
  const ico = readFileSync("src/app/favicon.ico");
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1], "ICO 文件头");
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico.readUInt8(6 + index * 16)).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 32]);
});

test("首页的几句话：法文第一屏说得出发到哪里；英文那一步不再报分钟数；法文第四步不会断成 « celle- / là »", () => {
  const show = (locale: Locale) => getGrowthCopy(locale).landing.showroom;
  assert.match(show("fr-CA").heroLead, /pour Instagram, Facebook ou TikTok, avec musique, sous-titres et voix en français, en anglais ou en mandarin\.$/);
  assert.equal(show("en-US").stages.script.title, "The script, a few minutes later");
  assert.equal(show("fr-CA").stages.frame.body, "Vous en choisissez une parmi deux\u00a0: la vidéo part de là.");
  /// 字体里没有不换行连字符（U+2011）：用了会掉到别的字体上
  for (const locale of LOCALES) assert.doesNotMatch(JSON.stringify(getGrowthCopy(locale)), /\u2011/, locale);
  assert.equal(getGrowthCopy("en-US").pilotForm.label, "Ask for a call about working with our team for 30 days");
});

test("法务文字里的旧叫法换掉了：不再说 pilot application form、试点申请表、额度退回", () => {
  const all = (locale: Locale) => JSON.stringify(PUBLIC_PAGE_COPY[locale]);
  assert.doesNotMatch(all("en-US"), /pilot application form|pilot fee/);
  assert.match(all("en-US"), /the form for working with our team/);
  assert.match(all("en-US"), /any fee for working with our team/);
  assert.doesNotMatch(all("zh-CN"), /试点申请表|额度会退回|试点要不要收费/);
  assert.match(all("zh-CN"), /「一起试 30 天」的申请表/);
  assert.match(all("zh-CN"), /没做成的视频和你取消的视频不算条数。每月能做多少条、一起试 30 天要不要收费，以页面上写的或你和我们签的协议为准。/);
});

test("样片那一块：按钮跟在那段话下面，和标题一条左边线；不再被塞进右下角的空栏", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.show-samples \.show-again \{\s+grid-area: 2 \/ 2 \/ 3 \/ -1;\s+align-self: start;\s+margin-bottom: 32px;/);
  assert.match(css, /@media \(min-width: 641px\) \{\s+\.show-samples \.show-again \{\s+margin-top: 24px;\s+\}\s+\.show-samples \.show-films \{\s+order: 1;/, "段落下面 24px 就是按钮，片子排在后面");
  assert.match(css, /\.show-samples \.show-words \{\s+grid-area: 1 \/ 2 \/ 2 \/ -1;\s+\}/, "标题和小片子同一条左边线：不再另外缩进");
  assert.match(css, /column-gap: normal;/, "小片子那一层不另设栏距");
  assert.doesNotMatch(css, /\.show-samples \.show-again \{\s+display: contents/);
  assert.match(css, /--lead: clamp\(340px, min\(42svh, 30vw\), 420px\);/);
  assert.match(css, /\.show-example > p \{\s+max-width: 72ch;/);
});

test("询盘页出故障：对商家的客人说话，一颗真的重新打开页面的按钮，没有我们的地址，也没有回首页的链接", () => {
  const words: Record<Locale, string[]> = {
    "en-US": ["This page isn't working right now.", "Reload it in a minute, or contact the business directly.", "Reload the page"],
    "fr-CA": ["Cette page ne fonctionne pas pour l'instant.", "Actualisez-la dans une minute, ou communiquez directement avec l'entreprise.", "Actualiser la page"],
    "zh-CN": ["这个页面暂时打不开。", "过一分钟刷新一下，或者直接联系商家。", "刷新页面"],
  };
  for (const locale of LOCALES) assert.deepEqual(Object.values(getGrowthCopy(locale).leadPage.broken), words[locale], locale);
  const page = read("src/app/l/[slug]/error.tsx");
  assert.match(page, /^"use client";/);
  assert.match(page, /onClick=\{\(\) => window\.location\.reload\(\)\}/);
  assert.doesNotMatch(page, /mailto|contactEmail|<Link|href=|ErrorNotice|Logo/);
});

test("登录和找回密码：换语言不清空邮箱（两页共用一格），密码从不记下", () => {
  for (const file of ["src/app/(auth)/login/page.tsx", "src/components/auth/forgot-password-form.tsx"]) {
    const source = read(file);
    assert.match(source, /const forgetDraft = useKeptDraft\(SIGN_IN_DRAFT, \{ email \}, \(saved\) => setEmail\(saved\.email \?\? ""\)\);/, file);
    assert.match(source, /forgetDraft\(\);/, `${file}：办成了就忘掉`);
  }
  assert.doesNotMatch(read("src/app/(auth)/register/page.tsx"), /useKeptDraft\([^)]*password/);
});

test("没开 JavaScript：登录、注册页有一句话说明，不再只有转个不停的「正在打开」", () => {
  const layout = read("src/app/(auth)/layout.tsx");
  assert.match(layout, /<noscript>\s+<p role="alert"[^>]*>\{copy\.noScript\}<\/p>\s+<style>\{'\[data-route-state="loading"\] \{ display: none \}'\}<\/style>\s+<\/noscript>/);
  assert.match(read("src/components/layout/route-loading.tsx"), /data-route-state="loading"/, "藏的就是那一行");
  for (const locale of LOCALES) assert.match(getAuthCopy(locale).noScript, /JavaScript/, locale);
});

test("注册页：条款、隐私和法文那一对在同一行里，在勾选框的 label 外面；法文那一对淡一档", () => {
  const page = read("src/app/(auth)/register/page.tsx");
  const line = /<\/label>[\s\S]*?<p className="flex flex-wrap items-center gap-x-5 pl-8 text-meta">([\s\S]*?)<\/p>\s+<\/div>/.exec(page)?.[1] ?? "";
  for (const part of ['href="/terms"', 'href="/privacy"', '<span lang="fr-CA" className="flex flex-wrap items-center gap-x-2 text-muted-foreground">', 'localizedPath("fr-CA", "/terms")', 'localizedPath("fr-CA", "/privacy")']) {
    assert.ok(line.includes(part), part);
  }
  /// 表单每格之间 16px，这一块自己再垫 8px：到按钮 24px
  assert.match(page, /<form onSubmit=\{handleSubmit\} className="min-w-0 space-y-4">/);
  assert.match(page, /<div className="pb-2">\s+<label htmlFor="accept-terms"/);
});
