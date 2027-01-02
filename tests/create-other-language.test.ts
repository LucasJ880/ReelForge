/**
 * 同一条片换一种语言再做一条（2027-01-01）：成品页的「做一条法语版」带着 `lang` 回到创作页。
 * 守住：只认三种台词语言；选中的就是带来的那一种；页面上用界面自己的语言说清楚新片说哪种话。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { LOCALES, type Locale } from "../src/i18n/config";
import { DEFAULT_CREATE_OPTIONS, knownSpokenLanguage } from "../src/lib/create/create-draft";
import { makeAnotherHref } from "../src/components/library/make-another-form";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "../src/lib/video-generation/spoken-language";
import { PHOTO, renderCreatePage, textOf } from "./helpers/create-page";

test("地址里的语言：只认三种台词语言，界面语言和别的写法都当作没带", () => {
  for (const language of SPOKEN_LANGUAGES) assert.equal(knownSpokenLanguage(language), language);
  /// en-US 是界面语言的写法，不是台词语言；认了它就等于把两件事混到一起
  for (const other of ["en-US", "fr", "FR-CA", "fr-CA ", "", undefined, null, ["fr-CA"], 1]) {
    assert.equal(knownSpokenLanguage(other), null, JSON.stringify(other));
  }
});

test("成品页给出的链接，创作页都认得", () => {
  /// 2027-01-02：成片页「再做一条」是一张小表单，三种语言都能选（同一种语言换个开头也是一条新片）
  for (const language of SPOKEN_LANGUAGES) {
    const address = new URL(makeAnotherHref("order/1", { language, hook: "result", go: true }), "https://aivora.example");
    assert.equal(address.pathname, "/app/create");
    assert.equal(address.searchParams.get("retry"), "order/1");
    assert.equal(knownSpokenLanguage(address.searchParams.get("lang")), language);
    assert.equal(address.searchParams.get("hook"), "result");
    assert.equal(address.searchParams.get("go"), "1", "一到就开始写脚本");
  }
  /// 想先改照片或描述的：只带着这条片回去，不自己开始
  assert.equal(makeAnotherHref("order/1"), "/app/create?retry=order%2F1");
});

const SAID: Record<Locale, Record<SpokenLanguage, string>> = {
  "en-US": {
    "en-CA": "The new video will be spoken in English.",
    "fr-CA": "The new video will be spoken in French.",
    "zh-CN": "The new video will be spoken in Mandarin.",
  },
  "fr-CA": {
    "en-CA": "La narration de la nouvelle vidéo sera en anglais.",
    "fr-CA": "La narration de la nouvelle vidéo sera en français.",
    "zh-CN": "La narration de la nouvelle vidéo sera en mandarin.",
  },
  "zh-CN": { "en-CA": "新片的台词用英语。", "fr-CA": "新片的台词用法语。", "zh-CN": "新片的台词用普通话。" },
};

function render(locale: Locale, spokenLanguage: SpokenLanguage, over: { newLanguage?: boolean; photos?: boolean } = {}) {
  return renderCreatePage(locale, {
    origin: `retry:order-1::${spokenLanguage}`,
    loadedFrom: { kind: "film", newLanguage: over.newLanguage ?? true },
    initial: {
      prompt: "Muslin baby bibs, three in a pack.",
      photos: over.photos === false ? [] : [PHOTO],
      options: { ...DEFAULT_CREATE_OPTIONS, spokenLanguage },
    },
  });
}

test("带着新语言进来：那一格已经选好，页面说清楚新片说哪种话", () => {
  for (const locale of LOCALES) {
    for (const spoken of SPOKEN_LANGUAGES) {
      const html = render(locale, spoken);
      assert.ok(textOf(html).includes(SAID[locale][spoken]), `${locale} 界面、${spoken} 台词`);
      const select = html.slice(html.indexOf('data-testid="spoken-language"'), html.indexOf("</select>"));
      assert.match(select, new RegExp(`value="${spoken}" selected=""`, "u"), `${locale} ${spoken}`);
    }
  }
});

test("没换语言的「再做一条」不说这句；照片没带回来时照样说语言，不说带回了几张", () => {
  for (const locale of LOCALES) {
    for (const spoken of SPOKEN_LANGUAGES) {
      assert.ok(!textOf(render(locale, spoken, { newLanguage: false })).includes(SAID[locale][spoken]), `${locale} ${spoken}`);
    }
    const alone = textOf(render(locale, "fr-CA", { photos: false }));
    assert.ok(alone.includes(SAID[locale]["fr-CA"]), locale);
    assert.doesNotMatch(alone, /\b0 (?:photos?)\b|0 张/u, locale);
  }
});
