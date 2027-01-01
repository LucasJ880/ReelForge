import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LOCALES, type Locale } from "@/i18n/config";
import { getFilmEmailCopy, toEmailLocale } from "@/i18n/film-email-copy";
import { getFilmPageCopy } from "@/i18n/film-page-copy";
import { quoted } from "@/i18n/format";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { guideArticle, guideArticles, type GuideSlug } from "@/lib/guide/guide-articles";
import { DIRECTOR_STYLES, directorStyleText } from "@/lib/video-generation/director-line-policy";

/**
 * 使用指南里点名的按钮、栏目和等待时间要和界面逐字一致（指南文件头的约定），三种语言各查各的。
 * 界面改名时这里会先红：指南跟着改，别只改测试。
 */

/// 创作页 2026-12-31 拆成了几块，文案写在各自的组件旁边、没有导出：在源码里找原文
const CREATE_PAGE = ["streamlined-video-studio", "create-choices", "description-field", "more-options", "audio-caption-controls", "create-action-bar", "storyboard-workflow-panel", "script-card"]
  .map((name) => `src/components/video-generation/${name}.tsx`);
const BRAND_PAGE = ["src/components/brand/brand-package-manager.tsx"];

// 法语通读改了两处：「帮我写」不说写的是什么就听不懂，改成 Rédiger；Logo 是「显示」在角上（Afficher），Garder 会读成「留着」
const CREATE_NAMES: ReadonlyArray<Record<Locale, string>> = [
  { "zh-CN": "帮我写", "en-US": "Write it for me", "fr-CA": "Rédiger pour moi" },
  { "zh-CN": "帮我润色", "en-US": "Polish my words", "fr-CA": "Améliorer mon texte" },
  { "zh-CN": "台词语言", "en-US": "Spoken language", "fr-CA": "Langue de la narration" },
  { "zh-CN": "时长", "en-US": "Length", "fr-CA": "Durée" },
  { "zh-CN": "画幅", "en-US": "Shape", "fr-CA": "Format" },
  { "zh-CN": "发到哪里", "en-US": "Where you'll post it", "fr-CA": "Pour publier sur" },
  { "zh-CN": "生成脚本", "en-US": "Write the script", "fr-CA": "Écrire le scénario" },
  { "zh-CN": "更多设置", "en-US": "More options", "fr-CA": "Plus d'options" },
  { "zh-CN": "创意模板", "en-US": "Creative template", "fr-CA": "Style de vidéo" },
  { "zh-CN": "自动匹配", "en-US": "Auto match", "fr-CA": "Choix automatique" },
  { "zh-CN": "换个开头", "en-US": "Change the opening", "fr-CA": "Changer l'ouverture" },
  { "zh-CN": "商品尺寸", "en-US": "Product size", "fr-CA": "Dimensions du produit" },
  { "zh-CN": "想让 AI 照着念的口播稿", "en-US": "Your own voiceover script", "fr-CA": "Votre propre texte de narration" },
  { "zh-CN": "全程在右上角挂上 Logo", "en-US": "Keep your logo in the top-right corner", "fr-CA": "Afficher votre logo dans le coin supérieur droit" },
  { "zh-CN": "用这一张", "en-US": "Use this one", "fr-CA": "Utiliser celle-ci" },
  { "zh-CN": "重做这一帧", "en-US": "Redraw", "fr-CA": "Refaire" },
  { "zh-CN": "改台词", "en-US": "Edit line", "fr-CA": "Modifier" },
  { "zh-CN": "保存", "en-US": "Save", "fr-CA": "Enregistrer" },
  { "zh-CN": "放弃这份脚本", "en-US": "Discard this script", "fr-CA": "Abandonner ce scénario" },
  { "zh-CN": "先做另一条", "en-US": "Start another video", "fr-CA": "Commencer une autre vidéo" },
  { "zh-CN": "用这一张，生成视频", "en-US": "Use this frame and make the video", "fr-CA": "Créer la vidéo avec cette image" },
];

const BRAND_NAMES: ReadonlyArray<Record<Locale, string>> = [
  { "zh-CN": "默认用这个品牌包", "en-US": "Use this package by default", "fr-CA": "Utiliser cette trousse par défaut" },
];

/// 界面上写的时间，指南里说的是同一个：写脚本、出片、更新成片各要多久
const TIMES: Record<Locale, { script: string; film: string; update: string }> = {
  "zh-CN": { script: "1–3 分钟", film: "一般 10–15 分钟出片，少数要半小时以上", update: "一般不到一分钟" },
  "en-US": { script: "1 to 3 minutes", film: "Most videos take 10 to 15 minutes; a few take over half an hour", update: "under a minute" },
  "fr-CA": {
    script: "de 1 à 3\u00a0minutes",
    film: "La plupart des vidéos prennent de 10 à 15\u00a0minutes; quelques-unes, plus d'une demi-heure",
    update: "moins d'une minute",
  },
};

const sourceOf = async (files: readonly string[]) =>
  (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n").replaceAll("\\u00a0", "\u00a0");

/// 有几个名字在界面上后面还跟着「（可不填）」「（推荐）」，指南只写前半截
const onScreen = (source: string, name: string) =>
  [`"${name}"`, `"${name} (`, `"${name}（`].some((text) => source.includes(text));

const textOf = (slug: GuideSlug, locale: Locale) => JSON.stringify(guideArticle(slug, locale));

for (const locale of LOCALES) {
  test(`指南点名的按钮与界面逐字一致（${locale}）`, async () => {
    const platform = getPlatformCopy(locale);
    const copy = platform.library;
    const film = getFilmPageCopy(locale);
    const emailLocale = toEmailLocale(locale);
    assert.ok(emailLocale);

    /// 带引号一起比：指南里加了引号的就是界面上的原文，差一个字也不行
    const names: Partial<Record<GuideSlug, readonly string[]>> = {
      library: [
        copy.download, copy.downloadSubtitles, film.share.action, film.post.title,
        copy.restitchTitle, copy.restitchSubmit, copy.redoWholePick, copy.redoSubmit,
        copy.makeAnother, copy.hookAgain, copy.otherLanguage["en-CA"], copy.otherLanguage["fr-CA"],
        copy.feedback.title, copy.feedback.up, copy.feedback.down,
      ],
      /// 写好没拍的脚本去哪里找：说的是成品库那一栏的名字
      storyboard: [copy.pendingStoryboard.title],
      brand: [platform.brands.newPackage, copy.signoff.title, copy.restitchTitle, copy.restitchSubmit],
      billing: [film.problem.retry, copy.cancelFilm.action, film.post.title, getFilmEmailCopy(emailLocale).footer.turnOff],
      "photo-tips": [platform.products.shoot],
    };
    for (const [slug, list] of Object.entries(names) as Array<[GuideSlug, readonly string[]]>) {
      for (const name of list) assert.ok(textOf(slug, locale).includes(quoted(locale, name)), `${slug}：${name}`);
    }
    for (const reason of ["product_mismatch", "unnatural_motion", "off_brief", "voice_caption"] as const) {
      assert.ok(textOf("library", locale).includes(copy.feedback.reasons[reason]), reason);
    }

    const guide = guideArticles(locale).map((article) => JSON.stringify(article)).join("\n");
    for (const [page, rows] of [[CREATE_PAGE, CREATE_NAMES], [BRAND_PAGE, BRAND_NAMES]] as const) {
      const source = await sourceOf(page);
      for (const row of rows) {
        assert.ok(onScreen(source, row[locale]), `页面上没有「${row[locale]}」`);
        assert.ok(guide.includes(quoted(locale, row[locale])), `指南里没有「${row[locale]}」`);
      }
    }
  });

  test(`指南里的等待时间与界面上写的是同一个口径（${locale}）`, async () => {
    const { script, film, update } = TIMES[locale];
    const copy = getPlatformCopy(locale).library;
    assert.ok((await sourceOf(CREATE_PAGE)).includes(script));
    assert.ok(copy.waitingGenerating.includes(film));
    assert.ok(copy.restitchInFlight.includes(update));

    assert.ok(textOf("quick-start", locale).includes(script));
    for (const slug of ["quick-start", "billing"] as const) assert.ok(textOf(slug, locale).includes(film), slug);
    for (const slug of ["brand", "library"] as const) assert.ok(textOf(slug, locale).includes(update), slug);
  });

  test(`创作页菜单里的每种开场、每种风格指南里都有（${locale}）`, () => {
    for (const angle of HOOK_ANGLES) assert.ok(textOf("quick-start", locale).includes(angle[locale].label), angle.id);
    for (const style of DIRECTOR_STYLES) assert.ok(textOf("templates", locale).includes(directorStyleText(style, locale).name), style.id);
  });
}

test("三种语言的指南讲的是同一套内容：小节、步骤、提示一一对应", () => {
  /// 各写各的，不逐句对译；但哪种语言少讲了一节，那种语言的客户就不知道有这个功能
  const shape = (locale: Locale) =>
    guideArticles(locale).map(({ slug, sections }) => ({
      slug,
      sections: sections.map(({ body, steps, tip }) => ({ body: Boolean(body), steps: steps?.length ?? 0, tip: Boolean(tip) })),
    }));
  for (const locale of LOCALES) assert.deepEqual(shape(locale), shape("en-US"), locale);
});
