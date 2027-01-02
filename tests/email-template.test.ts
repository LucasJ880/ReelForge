import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LOCALES, LOCALE_TAG } from "../src/i18n/config";
import { emailHtml } from "../src/lib/services/email-template";
import { passwordResetEmailMessage } from "../src/lib/services/notification-service";
import { filmEmailMessage } from "../src/lib/services/video-notification-service";

/** 全站邮件共用的那一张版：不靠图片、一颗按钮、一种语言、窄屏和深色模式都排得下。 */
const sample = emailHtml({
  locale: "fr-CA",
  heading: "Nouvelle demande pour Maple & Clay",
  paragraphs: ["Première ligne\nDeuxième <ligne>"],
  rows: [["Message", "Bonjour,\nmerci"]],
  action: { label: "Ouvrir", url: "https://aivora.test/app/leads?a=1&b=2" },
  after: ["Après"],
  footer: ["Pourquoi", { label: "Ne plus recevoir", url: "https://aivora.test/off" }],
});

test("邮件版式：没有图片也完整，只有一颗按钮，写的字都转义过，留言里的换行照样换行", () => {
  assert.match(sample, /^<!doctype html>\n<html lang="fr-CA">/);
  assert.doesNotMatch(sample, /<img|background-image|url\(/i, "不加载任何图片");
  assert.equal(sample.match(/class="button"/g)?.length, 1);
  assert.ok(sample.includes('href="https://aivora.test/app/leads?a=1&amp;b=2"'));
  assert.ok(sample.includes("Maple &amp; Clay"));
  assert.ok(sample.includes("Première ligne<br>Deuxième &lt;ligne&gt;"));
  assert.ok(sample.includes("Bonjour,<br>merci"));
  assert.ok(sample.indexOf("Ouvrir") < sample.indexOf("Après") && sample.indexOf("Après") < sample.indexOf("Pourquoi"), "按钮、按钮下面的话、页脚，照这个顺序");
});

test("邮件版式：最宽 560，窄屏收内边距；深色模式另有一套颜色；颜色都从 tokens.css 来", () => {
  assert.match(sample, /max-width:560px/);
  assert.match(sample, /@media \(max-width:480px\)\{[^}]*padding/);
  assert.match(sample, /<meta name="color-scheme" content="light dark">/);
  const dark = /@media \(prefers-color-scheme:dark\)\{(.*)\}\n/.exec(sample)?.[1] ?? "";
  for (const part of [".wall", ".sheet", ".ink", ".soft", ".button", ".line"]) assert.ok(dark.includes(`${part}{`), part);
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  const used = new Set(sample.match(/#[\da-f]{6}\b/gi));
  assert.ok(used.size >= 8);
  for (const value of used) assert.match(tokens, new RegExp(`--media-mail-[\\w-]+: ${value};`), value);
  /// 深色那一套里，按钮反过来：浅底深字
  assert.match(dark, /\.button\{background:#f5f3ee!important;color:#16181d!important\}/);
});

test("找回密码和成片邮件都用这一张版：一种语言，一颗按钮指向那条链接", () => {
  const link = "https://aivora.test/reset-password?token=abc";
  for (const locale of LOCALES) {
    const { html, text } = passwordResetEmailMessage({ link, locale, expiresInMinutes: 30, contact: "help@aivora.test" });
    assert.equal(html.split(`href="${link}"`).length - 1, 1, locale);
    assert.equal(html.match(/class="button"/g)?.length, 1, locale);
    /// 两份说的是同一回事：纯文本里的每一行（链接除外）都在版式那份里
    for (const line of text.split("\n").filter((entry) => entry && entry !== link)) {
      assert.ok(html.replaceAll("&#x27;", "'").includes(line), `${locale}: ${line}`);
    }
  }
  const film = filmEmailMessage({
    to: "a@b.test",
    kind: "READY",
    locale: "en-CA",
    title: "Maple candles",
    filmUrl: "https://aivora.test/app/library/order-1",
    settingsUrl: "https://aivora.test/privacy/film-emails?t=x",
    contact: "help@aivora.test",
  });
  assert.equal(film.html?.match(/class="button"/g)?.length, 1);
  assert.ok(film.html?.includes('href="https://aivora.test/privacy/film-emails?t=x"'), "停收的链接在页脚");
});

test("邮件版式：留言里的长链接、长地址撑不宽信纸：表格固定布局，长串哪里都能折行", () => {
  const link = `https://www.example-shop.ca/dp/${"B0CXYZ1234".repeat(14)}?ref=share`;
  const html = emailHtml({ locale: "en-US", heading: "New inquiry", paragraphs: [link], rows: [["Message", link], ["Email", `${"a".repeat(90)}@example.ca`]], footer: [link] });
  const styles = [...html.matchAll(/<(table|td|div)[^>]*style="([^"]*)"/g)].map(([, tag, style]) => ({ tag, style: style! }));
  /// 信纸那张表和明细那张表：固定布局（自动布局的表格会被一个折不开的长串撑到它那么宽）
  assert.equal(styles.filter(({ tag, style }) => tag === "table" && style.includes("table-layout:fixed")).length, 2);
  const wraps = (style: string) => style.includes("word-break:break-word") && style.includes("overflow-wrap:anywhere");
  /// 信纸、明细里的值、页脚：三处都写了折行
  assert.ok(wraps(styles.find(({ style }) => style.includes("border-radius:16px"))!.style));
  assert.ok(styles.filter(({ tag, style }) => tag === "div" && wraps(style)).length >= 2);
  assert.ok(wraps(styles.findLast(({ tag }) => tag === "td")!.style));
});

test("邮件的语言标记只有一套：界面语言进，网站用的那个标记出", () => {
  const tag = (locale: (typeof LOCALES)[number]) => /<html lang="([^"]+)">/.exec(emailHtml({ locale, heading: "h", paragraphs: [], footer: [] }))?.[1];
  assert.deepEqual(LOCALES.map(tag), LOCALES.map((locale) => LOCALE_TAG[locale].html));
});
