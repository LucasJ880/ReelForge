/**
 * 4.5 拼接保留源帧率 + 4.2 中文字体 / fontconfig 的纯逻辑回归。
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  FALLBACK_STITCH_FPS,
  normalizeFrameRate,
  pickStitchFrameRate,
} from "../src/lib/media/frame-rate";
import {
  BUNDLED_CJK_FONT_CANDIDATES,
  CJK_FONT_FAMILY,
  __test__ as fontsTest,
  buildFontconfigXml,
  ensureMediaFonts,
  mediaProcessEnv,
  resolveCjkFontFile,
} from "../src/lib/media/media-fonts";
import { useBundledCjkFont } from "./helpers/synthetic-media";

test("[frame-rate] 各种写法规范成 ffmpeg 可用的帧率", () => {
  assert.equal(normalizeFrameRate(24), "24");
  assert.equal(normalizeFrameRate("24/1"), "24");
  assert.equal(normalizeFrameRate("25"), "25");
  assert.equal(normalizeFrameRate(23.98), "24000/1001");
  assert.equal(normalizeFrameRate("30000/1001"), "30000/1001");
  assert.equal(normalizeFrameRate(29.97), "30000/1001");
  assert.equal(normalizeFrameRate(59.94), "60000/1001");
  assert.equal(normalizeFrameRate(12.5), "12.5");
});

test("[frame-rate] 非法 / 越界值返回 null（不把 tbn 之类的垃圾当帧率）", () => {
  for (const bad of [null, undefined, "", "0/0", "abc", 0, 2, 90000, "90000/1", Number.NaN]) {
    assert.equal(normalizeFrameRate(bad as never), null, String(bad));
  }
});

test("[frame-rate] 拼接帧率取第一段（主片）的源帧率，不再强转 30", () => {
  assert.equal(pickStitchFrameRate([24, 30]), "24");
  assert.equal(pickStitchFrameRate([null, "25/1"]), "25");
  assert.equal(pickStitchFrameRate([]), FALLBACK_STITCH_FPS);
  assert.equal(pickStitchFrameRate([null, undefined]), "30");
});

test("[media-fonts] 字体查找：MEDIA_CJK_FONT_FILE 优先，其次仓库内置，再其次 npm 包", () => {
  const cwd = "/var/task";
  const npmFont = path.join(cwd, BUNDLED_CJK_FONT_CANDIDATES[2]);
  assert.deepEqual(
    resolveCjkFontFile({
      env: { MEDIA_CJK_FONT_FILE: "/fonts/custom.otf" },
      cwd,
      exists: () => true,
    }),
    { file: "/fonts/custom.otf", source: "env" },
  );
  assert.deepEqual(
    resolveCjkFontFile({ env: {}, cwd, exists: (p) => p === npmFont }),
    { file: npmFont, source: "bundled" },
  );
  assert.equal(resolveCjkFontFile({ env: {}, cwd, exists: () => false }), null);
  /// 打包路径必须与 next.config.ts 的 outputFileTracingIncludes 一致
  assert.equal(
    BUNDLED_CJK_FONT_CANDIDATES[2],
    "node_modules/@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf",
  );
});

test("[media-fonts] fonts.conf：字体目录 + /tmp 缓存 + 渲染代码用到的 family 全部别名到 Noto Sans SC", () => {
  const xml = buildFontconfigXml({
    fontDirs: ["/var/task/node_modules/@expo-google-fonts/noto-sans-sc/400Regular"],
    cacheDir: "/tmp/aivora-fontconfig/cache",
  });
  assert.match(xml, /<dir>\/var\/task\/node_modules\/@expo-google-fonts\/noto-sans-sc\/400Regular<\/dir>/);
  assert.match(xml, /<cachedir>\/tmp\/aivora-fontconfig\/cache<\/cachedir>/);
  /// ASS 样式写的是 Noto Sans CJK SC，尾卡 SVG 写 Helvetica / Arial
  for (const family of ["Noto Sans CJK SC", "Helvetica", "Arial", "sans-serif"]) {
    assert.ok(fontsTest.FAMILY_ALIASES.includes(family), family);
    assert.ok(
      xml.includes(`<family>${family}</family><prefer><family>${CJK_FONT_FAMILY}</family></prefer>`),
      family,
    );
  }
  /// 路径里的 XML 特殊字符必须转义
  const escaped = buildFontconfigXml({ fontDirs: ["/a&b<c>"], cacheDir: "/tmp/x" });
  assert.match(escaped, /<dir>\/a&amp;b&lt;c&gt;<\/dir>/);
});

test("[media-fonts] ffmpeg 解的是客户传的文件：子进程拿得到字体配置和临时目录，拿不到任何钥匙", (t) => {
  const secrets = {
    DATABASE_URL: "postgres://secret", AUTH_SECRET: "s", CRON_SECRET: "s", OPENAI_API_KEY: "s", SHUYU_API_KEY: "s",
    BLOB_READ_WRITE_TOKEN: "s", RESEND_API_KEY: "s", PATH_TO_KEYS: "s",
  };
  const harmless = { TMPDIR: "/tmp", LC_ALL: "C.UTF-8", LD_LIBRARY_PATH: "/opt/lib" };
  const before = Object.fromEntries(Object.keys({ ...secrets, ...harmless }).map((name) => [name, process.env[name]]));
  Object.assign(process.env, secrets, harmless);
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const env = mediaProcessEnv();
  assert.deepEqual(Object.keys(secrets).filter((name) => name in env), []);
  for (const [name, value] of Object.entries(harmless)) assert.equal(env[name], value);
  assert.equal(env.PATH, process.env.PATH);
  assert.ok(env.FONTCONFIG_FILE, "没有它，中文字幕会缺字");
});

test("[media-fonts] 生成的 fonts.conf 带上粗体的目录：字幕、落款都是粗体，没有它 libass 会拿 Regular 描粗（2026-12-31）", (t) => {
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const previous = process.env.FONTCONFIG_FILE;
  delete process.env.FONTCONFIG_FILE;
  t.after(() => {
    if (previous === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = previous;
  });
  const conf = readFileSync(ensureMediaFonts().fontconfigFile!, "utf8");
  const dirs = [...conf.matchAll(/<dir>([^<]+)<\/dir>/g)].map(([, dir]) => dir);
  assert.ok(dirs.some((dir) => existsSync(path.join(dir, "NotoSansSC_700Bold.ttf"))), conf);
});

test("[media-fonts] 同一台机器上两份代码各用各的字体配置，后写的盖不掉先写的（字幕忽粗忽细的来历）", (t) => {
  if (!useBundledCjkFont(t)) return t.skip("bundled CJK font package not installed");
  const previous = process.env.FONTCONFIG_FILE;
  const elsewhere = mkdtempSync(path.join(os.tmpdir(), "other-checkout-"));
  t.after(() => {
    if (previous === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = previous;
    rmSync(elsewhere, { recursive: true, force: true });
  });
  const setup = (fontFile?: string) => {
    fontsTest.resetCache();
    delete process.env.FONTCONFIG_FILE;
    if (fontFile) process.env.MEDIA_CJK_FONT_FILE = fontFile;
    return ensureMediaFonts().fontconfigFile!;
  };
  const ours = setup();
  const written = readFileSync(ours, "utf8");
  const otherFont = path.join(elsewhere, "NotoSansSC_400Regular.ttf");
  writeFileSync(otherFont, "");
  const theirs = setup(otherFont);

  assert.notEqual(theirs, ours);
  assert.ok(readFileSync(theirs, "utf8").includes(elsewhere));
  assert.equal(readFileSync(ours, "utf8"), written);
});
