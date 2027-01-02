import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { STATE_VOCAB } from "../src/lib/exchange/state-vocab";

/**
 * 法文文案的门禁（2027-01-01）。
 *
 * 大多数文案写在组件旁边的表里、不导出，运行时读不到，所以直接读源码：找出每张按语言分的表，把每一列里的字取出来，查四件事：
 *   1. 每张表都有法文，没有的要在名单里写明理由；法文那一列不借英文，也不留没译的英文；
 *   2. 法文照魁北克的写法和排法（规则见 docs/brand/CANADA_POSITIONING.md 的「法语（魁北克）」）；
 *   3. 英文、法文里没有中文；
 *   4. 选文案只走按语言分的表，src/i18n 以外不再写「是中文就……否则……」：那种写法会让法语用户看到中文或英文。
 */

type Language = "en" | "fr" | "zh";
type Phrase = { at: string; language: Language; text: string };
type Table = { at: string; languages: ReadonlySet<Language> };

/** 表的键有三套：界面语言、口播语言、纯数据里的短键（风格卡另有 hintZh / hintEn / hintFr）。 */
function languageOf(key: string): Language | null {
  if (/^(?:en|en-US|en-CA|hintEn)$/u.test(key)) return "en";
  if (/^(?:fr|fr-CA|hintFr)$/u.test(key)) return "fr";
  return /^(?:zh|zh-CN|hintZh)$/u.test(key) ? "zh" : null;
}

const keyOf = (property: ts.ObjectLiteralElementLike) =>
  property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : "";

const languagesOf = (object: ts.ObjectLiteralExpression, keys = /./u) =>
  new Set(object.properties.map(keyOf).filter((key) => keys.test(key)).flatMap((key) => languageOf(key) ?? []));

/** `as const`、`satisfies …`、括号不算，看里面的值。 */
function valueOf(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? valueOf(node.expression) : node;
}

/** 一列里直接用到的名字：`"fr-CA": FR`、`"fr-CA": { ...FR, admin: EN.admin }` 里的 FR 和 EN。 */
function namesIn(node: ts.Expression): string[] {
  const value = valueOf(node);
  if (ts.isIdentifier(value)) return [value.text];
  if (ts.isPropertyAccessExpression(value)) return namesIn(value.expression);
  if (!ts.isObjectLiteralExpression(value)) return [];
  return value.properties.flatMap((property) =>
    ts.isSpreadAssignment(property) ? namesIn(property.expression) : ts.isPropertyAssignment(property) ? namesIn(property.initializer) : [],
  );
}

function readTables(file: string, code: string): { tables: Table[]; phrases: Phrase[]; borrowed: string[] } {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const at = (node: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const tables: Table[] = [];
  const phrases: Phrase[] = [];
  const borrowed: string[] = [];

  /// 先认出哪些常量是某一列的内容（const FR = {…}）：写在表外面，也按那一列的语言读
  const objects = new Set<string>();
  const findObjects = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectLiteralExpression(valueOf(node.initializer))) objects.add(node.name.getText());
    ts.forEachChild(node, findObjects);
  };
  findObjects(source);
  const columns = new Map<string, Language>();
  const findColumns = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node) && languagesOf(node).size > 1) {
      for (const property of node.properties) {
        const language = languageOf(keyOf(property));
        if (!language || !ts.isPropertyAssignment(property)) continue;
        for (const name of namesIn(property.initializer).filter((each) => objects.has(each))) {
          if (columns.has(name) && columns.get(name) !== language) borrowed.push(`${at(property)} ${name}`);
          else columns.set(name, language);
        }
      }
    }
    ts.forEachChild(node, findColumns);
  };
  findColumns(source);

  /// 列里面再套的表（中文列里按口播语言分的那几句）还是写给这一列的人看的，最外面那层说了算
  const read = (node: ts.Node, language: Language | null): void => {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) return read(node.initializer, language ?? columns.get(node.name.text) ?? null);
    if (ts.isObjectLiteralExpression(node)) {
      const languages = languagesOf(node);
      /// 风格卡的名字（zh / en / fr）和说明（hintZh / hintEn / hintFr）各算一张：合着算，少了名字会被说明盖过去
      if (!language) tables.push(...[/^(?!hint)/u, /^hint/u].map((keys) => ({ at: at(node), languages: languagesOf(node, keys) })).filter((table) => table.languages.size > 1));
      for (const property of node.properties) {
        const own = languages.size > 1 ? languageOf(keyOf(property)) : null;
        if (ts.isPropertyAssignment(property)) read(property.initializer, language ?? own);
        else ts.forEachChild(property, (child) => read(child, language));
      }
      return;
    }
    if (language && ts.isStringLiteralLike(node) && !languageOf(node.text)) phrases.push({ at: at(node), language, text: node.text });
    if (language && ts.isTemplateExpression(node)) {
      phrases.push({ at: at(node), language, text: node.head.text + node.templateSpans.map((span) => `{}${span.literal.text}`).join("") });
    }
    ts.forEachChild(node, (child) => read(child, language));
  };
  /// 字典一种语言一个文件，整个文件就是一列
  read(source, languageOf(/([\w-]+)\.tsx?$/u.exec(file)?.[1] ?? ""));
  return { tables, phrases, borrowed };
}

/** 照着写会让法文读起来不像魁北克人写的。占位符先换成 {}，里面的变量名不是文案。 */
const UNIT = String.raw`(?:secondes?|min(?:utes?)?|heures?|jours?|semaines?|mois|ans?|vidéos?|photos?|images?|plans?|mots?|caractères?|répliques?|demandes?|fonctions?|clics?|Mo|Go|cm|mm|ml|kg|[hmsg])`;
const word = (words: string) => new RegExp(String.raw`(?<![\p{L}-])(?:${words})(?!\p{L})`, "iu");
/// 占位符也算：「{name}'s」
const STRAIGHT_APOSTROPHE = /[\p{L}\d}]'[\p{L}{]|s'(?=[\s.,;:!?)]|$)/u;
const FRENCH_RULES: readonly (readonly [string, RegExp])[] = [
  ["! ? ; 前不空格", /[\s\u202f][!?;]/u],
  ["冒号前是不换行空格 \\u00a0", /(?<![\d\u00a0]):(?!\/\/)/u],
  ["% $ 前是不换行空格 \\u00a0", /[^\u00a0][%$]/u],
  ["« » 里面两头是不换行空格 \\u00a0", /«(?!\u00a0)|(?<!\u00a0)»/u],
  ["数字和后面的词之间是不换行空格 \\u00a0", new RegExp(String.raw`[\d}] ${UNIT}(?!\p{L})|\bh \d|\d \d{3}(?![\d-])`, "u")],
  ["引号用 « »", /["“”‘]/u],
  ["撇号用弯的 ’", STRAIGHT_APOSTROPHE],
  ["省略号用 …，词之间一个空格", /\.{3}| {2}/u],
  /// 「A entendu…」「A réécrit」是动词 avoir（省了主语的「Il a…」），不是介词 À
  ["句首的 À 带重音", /(?:^|[.!?…] )A (?!entendu|réécrit)/u],
  ["对用户用 vous", word("tu|toi|tes")],
  ["courriel", word("e-?mails?|mails?")],
  ["scénario、image d’ouverture", word("scripts?|storyboards?|sc[ée]narimages?")],
  ["vidéo，不说 film", word("films?")],
  ["téléverser / télécharger / mot-clic", word("upload\\p{L}*|download\\p{L}*|hashtags?|tags?")],
  ["按「vidéos du mois」说，不说点数", /(?<!carte de )(?<!\p{L})crédits?(?!\p{L}| musical)/iu],
  ["英文词", word("login|feedbacks?|dashboards?|templates?|previews?|digital\\p{L}*|cancell?er|supporter|checker")],
  ["Web 大写", /(?<!\p{L})web(?!\p{L})/u],
  ["这一句还是英文", word("the|your|you|and|with|this|from")],
];

const plain = (text: string) => text.replace(/\{[^}]*\}/gu, "{}");
const brokenRules = (text: string) => FRENCH_RULES.filter(([, rule]) => rule.test(plain(text))).map(([name]) => name);

const HAN = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/u;
const LANGUAGE_CODE = /^(?:en|fr|zh|en-US|en-CA|fr-CA|zh-CN|zh-Hans)$/u;

/** 在代码里判断是哪种语言的地方：比较、switch 的 case、startsWith / includes。 */
function languageSwitches(file: string, code: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const isCode = (node: ts.Node | undefined) => Boolean(node && ts.isStringLiteralLike(node) && LANGUAGE_CODE.test(node.text));
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const compares = ts.isBinaryExpression(node) && /^[!=]==?$/u.test(node.operatorToken.getText()) && (isCode(node.left) || isCode(node.right));
    const asks = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:startsWith|includes)$/u.test(node.expression.name.text) && isCode(node.arguments[0]);
    if (compares || asks || (ts.isCaseClause(node) && isCode(node.expression))) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText().replace(/\s+/gu, " ").slice(0, 90)}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const FILES = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((name) => /\.tsx?$/u.test(name))
  .map((name) => ({ file: `src/${name}`, code: readFileSync(`src/${name}`, "utf8") }));

/// 写给模型看的要求、内部日志里的语言名、比对描述用的词表：不出现在界面上，也不能照界面的写法改（改一个字脚本就变）
const NOT_ON_SCREEN = new Set([
  "src/lib/video-generation/director-writer.ts",
  "src/lib/video-generation/director-writer-language.ts",
  "src/lib/video-generation/prompt-draft-writer.ts",
  "src/lib/video-generation/spoken-language.ts",
]);
const READ = FILES.filter(({ file, code }) => /\b(?:fr|zh)\b/u.test(file + code) && !NOT_ON_SCREEN.has(file)).map(({ file, code }) => readTables(file, code));
const PHRASES: Phrase[] = [
  ...READ.flatMap(({ phrases }) => phrases),
  /// 状态词写成 entry(记号, 中, 英, 法)，不是表的样子，从运行时读
  ...Object.values(STATE_VOCAB).flatMap((states) =>
    Object.values(states).flatMap((state) => [
      { at: "src/lib/exchange/state-vocab.ts", language: "fr" as const, text: state["fr-CA"] },
      { at: "src/lib/exchange/state-vocab.ts", language: "en" as const, text: state["en-US"] },
    ]),
  ),
];
const inLanguage = (language: Language) => PHRASES.filter((phrase) => phrase.language === language);
const show = ({ at, text }: Phrase) => `${at} ${text.slice(0, 90)}`;

/** 没有法文的表：客户看不到，或者只在中文界面出现。加一条要写清楚为什么说法语的人用不到。 */
const WITHOUT_FRENCH: Record<string, string> = {
  "src/components/platform/ops-credits-cluster.tsx": "供应商点数，只有内部人员看得到",
  "src/lib/create/hook-angles.ts": "不是文案：以前补进描述的只有中英两种句子，认出来去掉时用",
  "src/lib/video-generation/sunnyshutter-brand-pack.ts": "一个客户自己的片尾文字，只做了中英两版",
};
/** 法文列里借用英文那一份的地方。 */
const BORROWS_ENGLISH: Record<string, string> = {
  "src/i18n/growth-copy.ts": "admin：给商家开通询盘页的后台，只有内部人员看得到",
};

test("每张按语言分的表都有法文；没有的、借英文的都在名单里写了理由", () => {
  const tables = READ.flatMap(({ tables: found }) => found);
  assert.ok(tables.length > 100 && inLanguage("fr").length > 1_500, `表没读全：${tables.length} 张，法文 ${inLanguage("fr").length} 句`);
  const fileOf = (at: string) => at.replace(/:\d+.*$/u, "");
  const missing = tables.filter(({ languages }) => languages.has("en") && languages.has("zh") && !languages.has("fr")).map(({ at }) => at);
  assert.deepEqual(missing.filter((at) => !WITHOUT_FRENCH[fileOf(at)]), [], "补上法文，或者在 WITHOUT_FRENCH 里写理由");
  assert.deepEqual(Object.keys(WITHOUT_FRENCH).filter((file) => !missing.some((at) => fileOf(at) === file)), [], "已经有法文了，从名单里去掉");
  const borrowed = READ.flatMap(({ borrowed: found }) => found);
  assert.deepEqual(borrowed.filter((at) => !BORROWS_ENGLISH[fileOf(at)]), []);
});

test("法文列里没有原样留着的英文句子", () => {
  const english = new Set(inLanguage("en").map(({ text }) => text));
  const names = new Set(["Wholesome (Kevin MacLeod)"]); // 曲名和作者
  const sentence = (text: string) => (plain(text).match(/\p{L}{2,}/gu) ?? []).length > 2;
  assert.deepEqual(inLanguage("fr").filter(({ text }) => sentence(text) && english.has(text) && !names.has(text)).map(show), []);
});

test("法文照魁北克的写法和排法", () => {
  assert.deepEqual(inLanguage("fr").flatMap((phrase) => brokenRules(phrase.text).map((rule) => `${show(phrase)} —— ${rule}`)), []);
});

test("英文的撇号也用弯的 ’：don’t、your video’s page", () => {
  /// 换个开头的那几句存在旧描述里，拿来比对，一个字不能改；摆到页面上时 hookAngleOnPage 会换成弯的
  const stored = "src/lib/create/hook-angles.ts";
  assert.deepEqual(inLanguage("en").filter(({ at, text }) => !at.startsWith(stored) && STRAIGHT_APOSTROPHE.test(plain(text))).map(show), []);
});

test("英文、法文里没有中文", () => {
  assert.deepEqual([...inLanguage("en"), ...inLanguage("fr")].filter(({ text }) => HAN.test(text)).map(show), []);
});

/**
 * src/i18n 以外判断语言的地方：都是功能或语言规则的差别，不是挑文案。文件 → 有几处、为什么。
 * 要加新的先想想能不能写进按语言分的表；真是规则差别，就在这里改数字、写理由。
 */
const KNOWN_SWITCHES: Record<string, readonly [number, string]> = {
  "src/app/(platform)/app/library/[id]/douyin/page.tsx": [1, "抖音发布包只在中文界面有"],
  "src/app/(platform)/app/library/[id]/page.tsx": [4, "同上：抖音发布包的入口摆不摆；法语台词的标点空格"],
  "src/app/(public)/legal-sections.tsx": [1, "指到法文版的那一行，法文页自己不用"],
  "src/components/finishing/finishing.tsx": [2, "「发到哪里」只在中文界面或普通话的片子里问"],
  "src/components/leads/pilot-application-form.tsx": [1, "微信号那一栏只在中文界面有"],
  "src/components/video-generation/script-sheet.tsx": [1, "法语台词的标点空格，和成片字幕上一样"],
  "src/lib/services/unified-library-service.ts": [1, "旧的批量模板只存了中英两个名字"],
  "src/lib/contracts/product-profile.ts": [1, "尺寸那一行按台词语言写，法语冒号前有空格"],
  "src/lib/library/post-text.ts": [6, "发布文案按台词语言断句、排标点、拼话题"],
  "src/lib/providers/openai-transcription.ts": [1, "给语音识别的提示，只有普通话要"],
  "src/lib/video-generation/audio-post-production.ts": [1, "法语字幕的标点空格"],
  "src/lib/video-generation/consistency-bible.ts": [1, "旧方案里品牌段按语言拼"],
  "src/lib/video-generation/director-plan.ts": [1, "普通话的出片提示词锁定不动"],
  "src/lib/video-generation/director-writer-language.ts": [1, "台词语言的检查"],
  "src/lib/video-generation/director-writer.ts": [3, "台词语言的检查"],
  "src/lib/video-generation/prompt-draft-writer.ts": [1, "中文数字、英法数词"],
  "src/lib/video-generation/spoken-language.ts": [6, "认语言、数音节"],
};

test("src/i18n 以外不写行内的语言判断来挑文案", () => {
  const found = FILES.filter(({ file }) => !file.startsWith("src/i18n/"))
    .map(({ file, code }) => ({ file, switches: languageSwitches(file, code) }))
    .filter(({ file, switches }) => switches.length !== (KNOWN_SWITCHES[file]?.[0] ?? 0));
  assert.deepEqual(found.map(({ file, switches }) => `${file} 名单里 ${KNOWN_SWITCHES[file]?.[0] ?? 0} 处，现在：\n${switches.join("\n")}`), []);
});

test("这些检查自己认得出错的，也不误伤对的", () => {
  const read = (code: string) => readTables("src/example.ts", code);
  const gaps = (code: string) => read(code).tables.filter(({ languages }) => !languages.has("fr")).length;
  assert.equal(gaps('const COPY = { "en-US": "Save", "zh-CN": "保存" };'), 1);
  assert.equal(gaps('const COPY = { "en-US": "Save", "fr-CA": "Enregistrer", "zh-CN": "保存" };'), 0);
  assert.equal(gaps('const CARD = { zh: "开箱", en: "Unboxing", hintZh: "拆", hintEn: "Open it", hintFr: "On ouvre" };'), 1);
  assert.deepEqual(read('const FR = { a: "Oui" }; const COPY: Record<"fr-CA", X> = { "en-US": { a: "Yes" }, "fr-CA": FR };').phrases.map(({ language, text }) => [language, text]), [["fr", "Oui"], ["en", "Yes"]]);
  /// 中文列里按口播语言分的句子是中文，不能当成法文
  assert.deepEqual(read('const COPY = { "en-US": "a", "fr-CA": "b", "zh-CN": { "fr-CA": "法语" } };').phrases.at(-1), { at: "src/example.ts:1", language: "zh", text: "法语" });
  assert.equal(read('const EN = { a: "Yes" }; const COPY = { "en-US": EN, "fr-CA": { ...EN } };').borrowed.length, 1);

  const wrong = [
    "Prêt ?", "Prêt\u00a0!", "Un ; deux", "Inclus : sous-titres", "Inclus: sous-titres", "50 %", "50%", "300 $", "« Créer »", "«Créer»",
    "15 secondes", "{n} photos", "14 h 05", "1 000 personnes", 'Le bouton "Créer"', "Chargement...", "À  faire", "L'image", "A vous de jouer",
    "Tu peux fermer", "Votre email", "Votre e-mail", "Écrire le script", "Votre film est prêt", "Uploader une photo", "Il reste 3\u00a0crédits",
    "Un template", "Votre site web", "Choose your video",
  ];
  assert.deepEqual(wrong.filter((text) => brokenRules(text).length === 0), []);
  const right = [
    "Prêt?", "Un; deux", "Inclus\u00a0: sous-titres", "50\u00a0%", "300\u00a0$", "«\u00a0Créer\u00a0»", "De 10 à 15\u00a0minutes", "{n}\u00a0photos", "14\u00a0h\u00a005",
    "9:16 vertical", "514 555-0199, poste 12", "https://exemple.ca/?a=b", "L’image d’ouverture", "Seedance 2.5 crée les images", "{used} sur {limit}",
    "Sans carte de crédit", "Crédit musical", "Écrivez-nous à {email}.", "Votre site Web", "Le ton et le style", "Un scénario filmé de près", "A entendu parler de vous par",
  ];
  assert.deepEqual(right.flatMap((text) => brokenRules(text).map((rule) => `${text} —— ${rule}`)), []);

  const switches = (code: string) => languageSwitches("src/example.ts", code).length;
  assert.equal(switches('const a = locale === "zh-CN" ? "保存" : "Save";'), 1);
  assert.equal(switches('if ("fr-CA" !== language) return; switch (locale) { case "en-US": break; }'), 2);
  assert.equal(switches('const zh = tag.startsWith("zh") || ["zh-CN"].includes("zh-CN");'), 2);
  assert.equal(switches('const a = COPY[locale]; const tag = { "zh-CN": "中文" }; if (kind === "ui") use("fr-CA");'), 0);
});
