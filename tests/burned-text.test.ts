import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildDeterministicCues,
  planCaptionCues,
  renderAssCaptions,
  renderSrtCaptions,
  type CaptionWord,
} from "@/lib/video-generation/audio-post-production";
import {
  burnedText,
  frenchSpacing,
  layoutBurnedText,
  splitSpokenLine,
  textWidthEm,
  undrawableText,
} from "@/lib/video-generation/burned-text";
import { CAPTION_FONT_CHARACTERS } from "@/lib/video-generation/caption-font-characters";

/**
 * 烧进画面的字（2026-12-31）。下面的句子都是以前真的烧错过的：价格断在小数点、「St. / John's」、
 * 最后一个词单独闪一下、两个镜头的话并成一条、L’été 中间空出一大截。
 */

/** 竖版字幕一行排得下的宽度（单位：字母高），和字幕烧录用的一样 */
const LINE_EM = 11.97;
const captions = (line: string) => splitSpokenLine(line, LINE_EM);

test("一句台词切成几条：断在句子、逗号、词组之间，不留一个词的尾巴", () => {
  assert.deepEqual(captions("Cold hands, every single winter?"), ["Cold hands, every single winter?"], "两行排得下就不切");
  assert.deepEqual(captions("Soft light when you want it, total blackout when you need it."), [
    "Soft light when you want it,",
    "total blackout when you need it.",
  ]);
  assert.deepEqual(captions("It heats evenly on gas, electric, and induction."), ["It heats evenly on gas,", "electric, and induction."]);
  assert.deepEqual(captions(frenchSpacing("Avec cette poêle en céramique, les œufs glissent tout seuls.")), [
    "Avec cette poêle en céramique,",
    "les œufs glissent tout seuls.",
  ]);
  /// 以前这些句子的最后一个词都单独成一条，只闪 0.7 秒
  for (const line of [
    "This ceramic pan lets eggs slide right off.",
    "No oil, no sticking, no Sunday-night scrubbing.",
    "Rinse it, wipe it, and you're done in seconds.",
    "Designed in Vancouver for small Canadian kitchens.",
  ]) {
    for (const caption of captions(line)) {
      assert.ok(caption.split(" ").length >= 2, `${line} → 「${caption}」只有一个词`);
    }
  }
  /// 一个词的短句也不单独闪一下；一句话本来就这么短的除外
  assert.deepEqual(captions("Tested. Trusted. Loved by thousands of Canadian families."), ["Tested. Trusted.", "Loved by thousands of Canadian families."]);
  assert.deepEqual(captions(frenchSpacing("Où ? Là où ça compte.")), ["Où? Là où ça compte."]);
});

test("价格、单位、缩写、门牌不拆开：不管一行多宽，也不管是切成两条还是折成两行", () => {
  const cases: Array<[string, string[]]> = [
    [frenchSpacing("Commandez dès aujourd’hui, à 49,99 $ seulement."), ["49,99 $"]],
    [frenchSpacing("Livraison gratuite à partir de 1 000 $ d’achat."), ["1 000 $"]],
    [frenchSpacing("Ouvert de 9 h à 17 h 30, du lundi au samedi."), ["9 h", "17 h 30"]],
    ["Order yours today, it ships from St. John's.", ["St. John's"]],
    ["Rated No. 1 by dog owners", ["No. 1"]],
    ["Ask Dr. Smith or Mrs. Lee about it before you order.", ["Dr. Smith", "Mrs. Lee"]],
    ["Mme Tremblay en a offert trois paires à Noël.", ["Mme Tremblay"]],
    ["Find us at 12 King St. W. in Toronto, open until 9 p.m. every day.", ["King St. W.", "9 p.m."]],
    ["It weighs just 500 g and holds 1.5 L of hot coffee.", ["500 g", "1.5 L"]],
    ["Yours today for $ 1,299.99 delivered, or 20 % less for pairs.", ["$ 1,299.99", "20 %"]],
    ["Was $1,499.99, now $1,299.99, and only at our St. Catharines store.", ["$1,499.99", "$1,299.99", "St. Catharines"]],
    ["Every 12 x 16 in frame ships free.", ["12 x 16 in"]],
    /// 日期、地名：2026-12 以前「Order by Dec. / 15 for Christmas」断成两条
    ["Order by Dec. 15 to get it in time for Christmas!", ["Dec. 15"]],
    ["Our winter sale ends January 15, or while stock lasts.", ["January 15"]],
    ["Open Sun. Jan. 10 from 9 a.m. to 5 p.m. at both stores.", ["Sun. Jan. 10", "9 a.m.", "5 p.m."]],
    ["Commandez avant le 24 déc. 2026 pour Noël, ou passez le 1er janvier.", ["24 déc. 2026", "1er janvier"]],
    ["Ouvert sam. 10 janv. dès 9 h, au 4500 boul. Saint-Laurent.", ["sam. 10 janv.", "9 h", "boul. Saint-Laurent"]],
    ["Au coin de la rue Rachel et de l'av. du Parc, à Montréal.", ["av. du"]],
    ["Visit our shops in Mt. Pleasant and Ft. Langley this weekend.", ["Mt. Pleasant", "Ft. Langley"]],
  ];
  for (const [line, atoms] of cases) {
    for (let width = 8; width <= 24; width += 0.5) {
      const drawn = splitSpokenLine(line, width).flatMap((caption) => layoutBurnedText(caption, width).lines);
      for (const atom of atoms) {
        const wanted = atom.replaceAll(" ", "\u00A0");
        assert.ok(
          drawn.some((row) => row.replace(/\s/gu, "\u00A0").includes(wanted)),
          `行宽 ${width}：「${atom}」被拆开：${JSON.stringify(drawn)}`,
        );
      }
    }
  }
});

test("省名、时间结尾的一句话照样断在句末；名字里的首字母不当句末", () => {
  assert.deepEqual(captions("Made in small batches in B.C. Order yours today!"), ["Made in small batches in B.C.", "Order yours today!"]);
  assert.deepEqual(captions("Straight from P.E.I. Taste the difference!"), ["Straight from P.E.I.", "Taste the difference!"]);
  assert.deepEqual(captions("We close at 9 p.m. Come and see us in store today."), ["We close at 9 p.m.", "Come and see us in store today."]);
  assert.deepEqual(captions("Jusqu'au 30 nov. Faites vite, il en reste peu!"), ["Jusqu'au 30 nov.", "Faites vite, il en reste peu!"]);
  assert.deepEqual(layoutBurnedText("Open until 9 p.m. Saturday and Sunday this week.", 15).lines, ["Open until 9 p.m. Saturday", "and Sunday this week."]);
  assert.deepEqual(captions("Your new favourite boots from L.L. Bean are here."), ["Your new favourite boots", "from L.L. Bean are here."]);
  assert.deepEqual(layoutBurnedText("Ask for the L.L. Bean-style tote in spruce green.", 15).lines, ["Ask for the L.L. Bean-style", "tote in spruce green."]);
});

test("一条最多两行、不出界、一个字不丢；一个特别长的词缩小字号", () => {
  const lines = [
    "Custom blackout curtains from SunnyShutter, measured and made for your exact window.",
    "Elle chauffe également au gaz, à l'électricité et à l'induction.",
    "这条毛毯一面是顺滑的细绒一面是厚实的羊羔绒两个人盖也够大",
    "NORDA 户外背包，今天下单立减 20%！",
  ];
  for (const line of lines) {
    const drawn = captions(line);
    assert.equal(drawn.join("").replace(/\s/gu, ""), line.replace(/\s/gu, ""), "拼回去还是原话");
    for (const caption of drawn) {
      const layout = layoutBurnedText(caption, LINE_EM);
      assert.ok(layout.lines.length <= 2 && layout.scale === 1, caption);
      assert.ok(layout.lines.every((row) => textWidthEm(row) <= LINE_EM), caption);
    }
  }
  const long = layoutBurnedText("Anticonstitutionnellement", 8);
  assert.equal(long.lines.length, 1);
  assert.ok(long.scale < 1 && textWidthEm(long.lines[0]) * long.scale <= 8 + 1e-9);
  assert.deepEqual(layoutBurnedText("Order yours today, it ships from St. John's.", 11.3, 0.94).lines, ["Order yours today,", "it ships from St. John's."]);
});

test("中文照旧断在标点和词之间；虚词不打头", () => {
  assert.deepEqual(captions("一拧即开，随时补水。点击下方链接立即预约。"), ["一拧即开，随时补水。", "点击下方链接立即预约。"]);
  assert.deepEqual(layoutBurnedText("细绒面顺滑，怎么洗都不掉毛。", LINE_EM).lines, ["细绒面顺滑，", "怎么洗都不掉毛。"]);
  for (let width = 6; width <= 14; width++) {
    for (const caption of splitSpokenLine("这口锅我用了三年了，炒菜真的不粘锅，洗起来也很方便的。", width)) {
      for (const row of layoutBurnedText(caption, width).lines) assert.doesNotMatch(row, /^[的了吗呢吧，。！？]/u, row);
    }
  }
});

test("弯引号、弯撇号、省略号烧成直的（中文字体把它们画成一个汉字宽）；中文里的引号不动", () => {
  assert.equal(burnedText("L’été, c’est “doux”…"), 'L\'été, c\'est "doux"...');
  assert.equal(burnedText("这就是“一裹就暖”……"), "这就是“一裹就暖”……");
  assert.equal(burnedText("这件 It’s Warm 毛毯真的很暖"), "这件 It's Warm 毛毯真的很暖");
});

test("字体里没有的表情、韩文、印地文、阿拉伯文不烧成方框：有长得像的换一个，没有的去掉，不留多余的空格", () => {
  const cases: Array<[string, string]> = [
    ["Warm all winter ❄️ and cozy! 🧣", "Warm all winter and cozy!"],
    ["Made with ❤️ in Vancouver", "Made with ♥ in Vancouver"],
    ["⭐⭐⭐⭐⭐ 4.9 on Google", "★★★★★ 4.9 on Google"],
    ["✅ Free shipping, 🎁 gift wrap", "✓ Free shipping, gift wrap"],
    ["Order now 👉🏽👉🏽", "Order now"],
    ["서울마트 Seoul Mart", "Seoul Mart"],
    ["Kimchi (김치), ready to eat", "Kimchi (), ready to eat"],
    ["𝓜𝓪𝓹𝓵𝓮 & Clay", "Maple & Clay"],
    ["这杯咖啡☕真香", "这杯咖啡真香"],
    ["मसाला", ""],
  ];
  for (const [text, shown] of cases) assert.equal(burnedText(text), shown, text);
  /// 表单里先说出来会去掉哪些：能顶替的、不占地方的不算
  assert.deepEqual(undrawableText("서울마트 Seoul Mart 🎁 ❤️ ✅ L’été"), ["서울마트", "🎁"]);
  assert.deepEqual(undrawableText("حلال Halal حلال"), ["حلال"]);
  for (const text of ["", "Maple & Clay™", "Phở Đặc Biệt", "枫叶小铺 · 抹茶ラーメン", "𝓜𝓪𝓹𝓵𝓮"]) assert.deepEqual(undrawableText(text), [], text);
});

test("数学符号、单位、序号照样上画面：−30 °C 不会变成 30 °C，≠ 不会变成 =", () => {
  for (const text of [
    "Warm down to −30 °C",
    "Holds ≤ 15 kg, lasts ≥ 10 h",
    "Cheap ≠ good value",
    "≈ 20 min, ± 5 %, √, ∞",
    "⚠ Hot surface ▶ ☎ ◆",
    "约 3 ㎡，≤ 5 公斤",
    "❶ 裁 ❷ 缝 ❸ 熨",
  ]) {
    assert.equal(burnedText(text), text);
    assert.deepEqual(undrawableText(text), [], text);
  }
  assert.equal(burnedText("❌ No chemicals ✔ Organic ➜ maplemain.ca"), "× No chemicals ✓ Organic → maplemain.ca");
  assert.equal(burnedText("Add ⅔ cup, or 1⅓ cups for two"), "Add 2/3 cup, or 1\u00A01/3 cups for two");
  assert.equal(textWidthEm("−30"), textWidthEm("+30"), "负号和加号一样宽，不按一个汉字算");
  for (let width = 5; width <= 12; width += 0.5) {
    const lines = splitSpokenLine("It keeps you warm at − 30 °C and weighs ≤ 2 kg.", width).flatMap((caption) => layoutBurnedText(caption, width).lines);
    assert.ok(lines.some((line) => line.replaceAll("\u00A0", " ").includes("− 30 °C")) && lines.some((line) => line.includes("≤ 2 kg")), `${width}：${JSON.stringify(lines)}`);
  }
});

const captionFonts = () =>
  ["400Regular/NotoSansSC_400Regular.ttf", "700Bold/NotoSansSC_700Bold.ttf"].map((file) =>
    fontCharacters(readFileSync(require.resolve(`@expo-google-fonts/noto-sans-sc/${file}`))),
  );

test("字符表和字体文件一致：字体有的都列着，没有的一个不列", () => {
  const [regular, bold] = captionFonts();
  const plainForm = (code: number) =>
    [[0xfb00, 0xfb06], [0xfe10, 0xfe6b], [0xff5f, 0xffdc], [0xffe8, 0xffee]].some(([from, to]) => code >= from && code <= to);
  const codes = [...regular]
    .filter((code) => {
      const character = String.fromCodePoint(code);
      if (!bold.has(code) || /[\p{C}\p{M}\p{Script=Hangul}]/u.test(character)) return false;
      if (/\p{Z}/u.test(character)) return " \u00A0\u3000".includes(character);
      return character.normalize(plainForm(code) ? "NFKC" : "NFC") === character;
    })
    .sort((a, b) => a - b);
  const ranges: Array<[number, number]> = [];
  for (const code of codes) {
    const last = ranges.at(-1);
    if (last && last[1] === code - 1) last[1] = code;
    else ranges.push([code, code]);
  }
  const wanted = ranges.map(([from, to]) => (from === to ? from.toString(16) : `${from.toString(16)}-${to.toString(16)}`)).join(" ");
  assert.equal(CAPTION_FONT_CHARACTERS, wanted);
});

test("换过之后还留在画面上的每一个字符，打包的两份字体都有", () => {
  const fonts = captionFonts();
  const missing = new Set<string>();
  for (let code = 0x20; code < 0x33480; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    for (const shown of burnedText(String.fromCodePoint(code))) {
      if (shown !== "\n" && !fonts.every((font) => font.has(shown.codePointAt(0)!))) missing.add(shown);
    }
  }
  assert.deepEqual([...missing], []);
});

/** 字体文件里有哪些字符（cmap 表第 12 种格式：一段一段连续的编号）。 */
function fontCharacters(font: Buffer): Set<number> {
  const tables = Array.from({ length: font.readUInt16BE(4) }, (_, index) => 12 + index * 16);
  const cmap = font.readUInt32BE(tables.find((at) => font.toString("latin1", at, at + 4) === "cmap")! + 8);
  const subtables = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, index) => cmap + font.readUInt32BE(cmap + 8 + index * 8));
  const segmented = subtables.find((at) => font.readUInt16BE(at) === 12);
  assert.ok(segmented, "字体没有第 12 种格式的 cmap");
  const characters = new Set<number>();
  for (let group = 0; group < font.readUInt32BE(segmented + 12); group++) {
    const at = segmented + 16 + group * 12;
    for (let code = font.readUInt32BE(at); code <= font.readUInt32BE(at + 4); code++) characters.add(code);
  }
  return characters;
}

test("字体里没有的字母换成不带附加符号的，不烧成方框；法语、越南语的重音都留着", () => {
  assert.equal(burnedText("Šárka Kołaczki Şimşek Țara LOUŸS"), "Sárka Kolaczki Simsek Tara LOUYS");
  assert.equal(burnedText("Œufs, Noël, L'Haÿ, ÀÉÈÊËÎÏÔÙÛÜÇ, Phở, Đà Nẵng"), "Œufs, Noël, L'Haÿ, ÀÉÈÊËÎÏÔÙÛÜÇ, Phở, Đà Nẵng");
});

test("法语的空格：; ! ? 前面不空，: 前、« » 里、% 和 $ 前、千位之间是不断行的空格", () => {
  const nbsp = "\u00A0";
  assert.equal(frenchSpacing("Les mains gelées ? Oui !"), "Les mains gelées? Oui!");
  assert.equal(frenchSpacing("Notre secret : du cèdre"), `Notre secret${nbsp}: du cèdre`);
  assert.equal(frenchSpacing("Notre secret: du cèdre"), `Notre secret${nbsp}: du cèdre`);
  assert.equal(frenchSpacing("« fait main » à 20 % de rabais"), `«${nbsp}fait main${nbsp}» à 20${nbsp}% de rabais`);
  assert.equal(frenchSpacing("dès 1 000 $"), `dès 1${nbsp}000${nbsp}$`);
  assert.equal(frenchSpacing("maplemain.ca/fr:80 à 9:30"), "maplemain.ca/fr:80 à 9:30", "网址、钟点里的冒号不动");
});

const FRENCH = "Les mains gelées chaque hiver ?\nCommandez dès aujourd’hui, à 49,99 $ seulement.";

test("烧进画面的和字幕文件：法语空格两边都按规矩放；引号只在画面上换成直的", () => {
  const { cues } = planCaptionCues({ script: FRENCH, language: "fr-CA", segments: [{ durationSec: 8, captioned: true }], captionSpanSec: 8 });
  const srt = renderSrtCaptions(cues);
  assert.match(srt, /Les mains gelées chaque hiver\?/u);
  assert.match(srt, /aujourd’hui/u);
  assert.match(srt, /49,99\u00A0\$/u);
  const ass = renderAssCaptions(cues, { aspectRatio: "9:16", position: "bottom", style: "word_by_word", language: "fr-CA" });
  assert.match(ass, /aujourd'hui/u);
  assert.doesNotMatch(ass, /[’‘“”…]/u);
  /// 英文、中文的台词不按法语的规矩改
  const english = planCaptionCues({ script: "Ready ? Go !", language: "en-CA", segments: [], captionSpanSec: 4 });
  assert.match(english.cues.map((cue) => cue.text).join(" "), /Ready \?/u);
});

test("一行是一句台词：没有句号也不和下一个镜头的话并成一条", () => {
  const script = "Cold feet again\nSlip on these merino socks\nWarm all day\nSoft on every step";
  const cues = buildDeterministicCues(script, 15);
  assert.deepEqual(cues.map((cue) => cue.text), script.split("\n"));
});

test("有逐词时间时，断行和整句显示时在同一个地方，染色标签不丢", () => {
  const words: CaptionWord[] = "Wrap up in this thick, cozy sherpa throw.".split(" ").map((text, index) => ({
    text,
    startMs: index * 300,
    endMs: index * 300 + 250,
  }));
  const cue = { index: 1, text: words.map((word) => word.text).join(" "), startMs: 0, endMs: 2_400 };
  const options = { aspectRatio: "9:16" as const, position: "bottom" as const, language: "en-CA" };
  const drawn = (ass: string) => ass.split("\n").filter((line) => line.startsWith("Dialogue:")).map((line) => line.split(",").slice(9).join(",").replace(/\{[^}]*\}/gu, ""));
  const whole = drawn(renderAssCaptions([cue], { ...options, style: "word_by_word" }))[0];
  assert.equal(whole, "Wrap up in this thick,\\Ncozy sherpa throw.");
  for (const style of ["karaoke", "word_by_word"] as const) {
    const timed = drawn(renderAssCaptions([{ ...cue, words }], { ...options, style }));
    assert.equal(timed.length, style === "karaoke" ? 1 : words.length);
    assert.ok(timed.every((text) => text === whole), `${style}: ${timed[0]}`);
  }
});

test("字幕时间：识别的和台词对不上一半，就按镜头脚本的时间排，不退回按字数摊", () => {
  const script = "Order yours today\nFree shipping across Canada";
  const planned = [
    { text: "Order", startMs: 200, endMs: 600 },
    { text: "yours", startMs: 600, endMs: 1_000 },
    { text: "today", startMs: 1_000, endMs: 1_500 },
    { text: "Free", startMs: 8_000, endMs: 8_400 },
    { text: "shipping", startMs: 8_400, endMs: 8_900 },
    { text: "across", startMs: 8_900, endMs: 9_300 },
    { text: "Canada", startMs: 9_300, endMs: 9_800 },
  ];
  const plan = (speechWords: CaptionWord[] | null) =>
    planCaptionCues({ script, language: "en-CA", segments: [{ durationSec: 15, captioned: true }], captionSpanSec: 15, speechWords, scriptWords: planned });
  const noise = plan([{ text: "merci", startMs: 0, endMs: 900 }, { text: "beaucoup", startMs: 900, endMs: 2_000 }]);
  assert.equal(noise.source, "script");
  assert.ok(Math.abs(noise.cues[1].startMs - 8_000) <= 200, `第二句 ${noise.cues[1].startMs}ms 才出现，该在 8 秒左右`);
  assert.equal(noise.speechEndMs, 9_800);
  assert.equal(plan(null).source, "script");
  /// 识别对得上就以真实的人声为准
  const heard = plan(planned.map((word) => ({ ...word, startMs: word.startMs + 1_000, endMs: word.endMs + 1_000 })));
  assert.equal(heard.source, "speech");
  assert.equal(heard.speechEndMs, 10_800);
});

test("最后一句话说到了落款的时间里：整句留成一条，不切成两条各闪 0.7 秒（价格往往在后半句）", () => {
  const first = "Les mains gelées chaque hiver ?";
  const spoken = (text: string, fromMs: number) =>
    text.split(" ").map((word, index) => ({ text: word, startMs: fromMs + index * 360, endMs: fromMs + (index + 1) * 360 }));
  const lastCaptions = (last: string, fromMs: number, signoffStartSec: number | null) =>
    planCaptionCues({
      script: `${first}\n${last}`,
      language: "fr-CA",
      segments: [{ durationSec: 15, captioned: true }],
      captionSpanSec: 15,
      signoffStartSec,
      scriptWords: [...spoken(first, 250), ...spoken(last, fromMs)],
    }).cues.slice(1).map((cue) => cue.text);

  const price = "Commandez dès aujourd’hui, à 49,99 $ seulement.";
  const split = ["Commandez dès aujourd’hui,", "à 49,99\u00A0$ seulement."];
  assert.deepEqual(lastCaptions(price, 12_250, 12.8), [split.join("\n")]);
  assert.deepEqual(lastCaptions(price, 12_250, null), split, "没有落款：照常切，字不缩");
  assert.deepEqual(lastCaptions(price, 8_250, 12.8), split, "落款出来之前早说完了：照常切");
  const long = "Essayez-la pendant trente jours : si vous ne l’aimez pas, on vous rembourse.";
  assert.equal(lastCaptions(long, 12_250, 12.8).length, 2, "缩了也排不进两行的还是切开");

  /// 烧出来照定好的断法折行，不为了字大一点断在「and」后面；竖版缩到八成左右，方版够宽、不用缩
  const drawn = (aspectRatio: "9:16" | "1:1") =>
    renderAssCaptions([{ index: 1, text: "Rinse it, wipe it,\nand you’re done in seconds.", startMs: 0, endMs: 1_700 }], {
      aspectRatio,
      position: "bottom",
      style: "plain",
    })
      .split("\n")
      .at(-2)!
      .split(",,0,0,0,,")[1];
  const vertical = /^\{\\fs(\d+)\}(.*)$/u.exec(drawn("9:16"));
  assert.ok(vertical && Number(vertical[1]) >= Math.floor(88 * 0.76) && Number(vertical[1]) < 88, drawn("9:16"));
  assert.equal(vertical[2], "Rinse it, wipe it,\\Nand you're done in seconds.");
  assert.equal(drawn("1:1"), vertical[2]);
});

test("按字数摊的字幕只摊到落款出现之前；知道人声时间的不动", () => {
  const args = { script: "一句话。两句话。三句话。", segments: [{ durationSec: 15, captioned: true }], captionSpanSec: 15, signoffStartSec: 12.8 };
  assert.equal(planCaptionCues(args).cues.at(-1)?.endMs, 12_800);
  assert.equal(planCaptionCues({ ...args, signoffStartSec: null }).cues.at(-1)?.endMs, 15_000);
  assert.equal(planCaptionCues({ ...args, segments: [] }).cues.at(-1)?.endMs, 12_800);
});
