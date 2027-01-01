import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { TEXT_COLUMN } from "@/i18n/text-column";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { guideArticle } from "@/lib/guide/guide-articles";

/** 创作页 2026-12-31 拆成了几块；指南里点名的按钮，每一个都要在这几块里有原文。 */
const CREATE_PAGE = ["streamlined-video-studio", "description-field", "more-options", "audio-caption-controls", "create-action-bar", "storyboard-workflow-panel", "script-card"];
const CREATE_NAMES = {
  "zh-CN": ["帮我写", "生成 AI 故事板", "更多设置", "创意模板", "换个开头", "用这一张", "重做这一帧", "改台词", "放弃这份脚本", "用这一张，生成视频", "全程在右上角挂上 Logo"],
  "en-US": ["Write it for me", "Generate AI storyboard", "More options", "Creative template", "Change the opening", "Use this one", "Redraw", "Edit line", "Discard this script", "Use this frame and make the video", "Keep your logo in the top-right corner"],
} as const;
/// 这一栏的全名后面带着「可不填」，指南里只写前半截
const SCRIPT_FIELD = { "zh-CN": "想让 AI 照着念的口播稿", "en-US": "Your own voiceover script" } as const;

const createPageSource = async () =>
  (await Promise.all(CREATE_PAGE.map((name) => readFile(`src/components/video-generation/${name}.tsx`, "utf8")))).join("\n");

/**
 * 使用指南里提到的按钮名要和界面逐字一致（指南文件头的约定）。2026-11-10 把这两天加的功能写进了指南：
 * 换个开头、用同样的素材再做一条、成片评价、片尾落款。界面改名时这里会先红。
 */
for (const locale of ["zh-CN", "en-US"] as const) {
  test(`指南提到的按钮名与界面一致（${locale}）`, async () => {
    const copy = getPlatformCopy(locale).library;
    const flat = (slug: string) => JSON.stringify(guideArticle(slug, locale));

    const library = flat("library");
    assert.ok(library.includes(copy.restitchTitle), "重拼面板的标题");
    assert.ok(library.includes(copy.makeAnother), "再做一条的按钮");
    assert.ok(library.includes(copy.feedback.title), "评价面板的标题");
    /// 2026-12-31：成片页改过名字的按钮，指南一起改
    const film = getFilmPageCopy(locale);
    for (const name of [copy.download, copy.downloadSubtitles, film.share.action, film.post.title, copy.redoWholePick, copy.redoSubmit]) {
      assert.ok(library.includes(name), name);
    }
    for (const reason of ["product_mismatch", "unnatural_motion"] as const) {
      /// 指南里列的不满意原因用的是界面上的说法（中文逐字，英文允许小写开头）
      assert.ok(library.toLowerCase().includes(copy.feedback.reasons[reason].toLowerCase()), reason);
    }

    /// 写好没拍的脚本去哪里找：指南里说的是成品库那一栏的名字
    assert.ok(flat("storyboard").includes(copy.pendingStoryboard.title));

    const brand = flat("brand");
    assert.ok(brand.includes(copy.restitchTitle));
    assert.ok(brand.includes(copy.signoff.title), "片尾落款的开关名");
    assert.ok(brand.includes(copy.restitchSubmit), "更新成片的按钮");

    const create = await createPageSource();
    const quickStart = flat("quick-start");
    const making = ["quick-start", "storyboard", "templates", "brand", "billing"].map(flat).join("\n");
    for (const name of CREATE_NAMES[locale]) {
      assert.ok(create.includes(`"${name}"`), `创作页上没有「${name}」`);
      assert.ok(making.includes(name), `指南里没有「${name}」`);
    }
    assert.ok(create.includes(`"${SCRIPT_FIELD[locale]}`) && making.includes(SCRIPT_FIELD[locale]));
    for (const angle of HOOK_ANGLES) assert.ok(quickStart.includes(angle[TEXT_COLUMN[locale]].label), angle.id);
  });
}

test("指南里的等待时间与界面上写的是同一个口径", async () => {
  const create = await createPageSource();
  const quickStart = JSON.stringify(guideArticle("quick-start", "zh-CN"));
  const waiting = getPlatformCopy("zh-CN").library.waitingGenerating;
  assert.match(waiting, /一般 10–15 分钟出片，少数要半小时以上/);
  assert.match(quickStart, /一般 10–15 分钟出片，少数要半小时以上/);
  /// 故事板这一步现在是「AI 写镜头脚本 + 一张开场画面」：指南和创作页的进度条说的是同一个时间
  assert.match(quickStart, /写脚本约 1–3 分钟/);
  assert.match(create, /directorStages: \["写镜头脚本（约 1–3 分钟）", "出开场画面"\]/);
});
