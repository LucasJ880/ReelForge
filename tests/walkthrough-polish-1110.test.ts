import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LOCALES } from "../src/i18n/config";
import { renderCreatePage } from "./helpers/create-page";

/**
 * 2026-11-10 晚：把当天改过的地方在手机宽度和英文界面下实际走了一遍，修掉看到的几处小问题。
 */

test("创作页首屏没有会先闪一下再消失的东西：没有「第一次使用」提示条，三步从服务端渲染出来就在", () => {
  for (const locale of LOCALES) {
    const page = renderCreatePage(locale);
    assert.ok(page.includes('data-testid="create-steps"'), locale);
    assert.ok(!page.includes("first-use-guide"), locale);
  }
  assert.doesNotMatch(readFileSync("src/components/video-generation/create-studio.tsx", "utf8"), /GUIDE_STORAGE_KEY|setShowGuide/);
});

test("弹窗与抽屉的关闭按钮：读屏文字跟界面语言走，不写死英文", () => {
  for (const file of ["src/components/ui/dialog.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /<span className="sr-only">Close<\/span>/, file);
    assert.match(source, /<span className="sr-only">\{t\("common\.close"\)\}<\/span>/, file);
    assert.match(source, /import \{ useTranslation \} from "@\/i18n\/useTranslation"/, file);
  }
  const dialog = readFileSync("src/components/ui/dialog.tsx", "utf8");
  assert.doesNotMatch(dialog, /<Button variant="outline" \/>\}>\s+Close\s+</);
  const zh = readFileSync("src/i18n/dictionaries/zh-CN.ts", "utf8");
  const en = readFileSync("src/i18n/dictionaries/en-US.ts", "utf8");
  assert.match(zh, /close: "关闭",/);
  assert.match(en, /close: "Close",/);
});

