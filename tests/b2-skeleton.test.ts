import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { workspaceNavTitle } from "../src/components/exchange/page-header";
import { getAuthCopy } from "../src/i18n/auth-copy";
import { getGrowthCopy } from "../src/i18n/growth-copy";
import { LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { getPublicPageCopy } from "../src/i18n/public-copy";
import { safeReturnPath } from "../src/lib/safe-return-path";
import { count, createPageSource, renderCreatePage, tagOf } from "./helpers/create-page";

/**
 * 1025 · B2 页面骨架与控件层：行情头 / WorkspacePage、选中态与空态、品牌、成片详情、
 * 登录与法务、404、批次详情只读与窄屏、路由边界。
 * （本周内容 B2.3、战绩 B2.7 的用例随这两页 2026-11-16 删除。）
 */

const read = (file: string) => readFileSync(file, "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** 去掉注释，只留代码与文案（注释里写中文是本仓库的惯例）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const CJK = /[㐀-鿿！-｠　-〿]/;

/* ── B2.1 行情头 / WorkspacePage ───────────────────────────────────── */

test("B2.1 页头：标题、一句话、行动；主行动是必填插槽（可为 null），数字格撤掉了", () => {
  const header = read("src/components/exchange/page-header.tsx");
  assert.match(header, /primaryAction: React\.ReactNode \| null;/);
  assert.match(header, /<h1 tabIndex=\{-1\} className="x-display outline-none">\{title\}<\/h1>/);
  assert.match(header, /max-w-\[64ch\] text-pretty/, "副标题限宽、不留孤字");
  // 没有数字格，也没有旧的自由插槽
  assert.doesNotMatch(header, /readings|scope|<dl|\bactions\?:|\bstats\?:|statsLabel/);
});

test("B2.1 WorkspacePage：标题只能是导航名（从字典取），不接收自由文本标题", () => {
  const page = read("src/components/exchange/page-header.tsx");
  assert.match(page, /Omit<PageHeaderProps, "title">/);
  assert.match(page, /getDictionary\(locale\)\.shell\.platformNav\[nav\]/);
  assert.equal(workspaceNavTitle("library", "zh-CN"), "成品库");
  assert.equal(workspaceNavTitle("brands", "zh-CN"), "品牌");
  assert.equal(workspaceNavTitle("create", "zh-CN"), "新建视频");
  /// 2027-01-01：英文页名改成手机底栏和指南里一直用的 Library / Brand（原来是 Video library / Brands）
  assert.equal(workspaceNavTitle("library", "en-US"), "Library");
  assert.equal(workspaceNavTitle("brands", "en-US"), "Brand");
  assert.equal(workspaceNavTitle("library", "fr-CA"), "Bibliothèque");
  assert.equal(workspaceNavTitle("brands", "fr-CA"), "Marque");
  /// 法语里这一页以前在菜单上叫「Créer」，正文却让人去找「Nouvelle vidéo」
  assert.equal(workspaceNavTitle("create", "fr-CA"), "Nouvelle vidéo");
  /// 2026-11-16 删掉的两页不再是导航 id（字典里也没有它们的名字）
  assert.doesNotMatch(page, /"plan"|"wins"/);
});

test("B2.1 一级区页面都用 WorkspacePage 开场，口号进副标题", () => {
  const pages: Array<[string, string]> = [
    ["src/app/(platform)/app/library/page.tsx", "library"],
    ["src/app/(platform)/app/leads/page.tsx", "leads"],
    ["src/app/(platform)/app/brands/page.tsx", "brands"],
  ];
  for (const [file, nav] of pages) {
    const source = read(file);
    assert.match(source, new RegExp(`<WorkspacePage\\s+nav="${nav}"`), file);
    assert.doesNotMatch(source, /<QuoteHeader\b/, `${file} 不再手写行情头`);
  }
  /// 创作页的页头是标题加三步（照片和描述 → 脚本和画面 → 做成片）。2027-01-02 起标题就是菜单上那个词，页上不再摆数字
  const create = renderCreatePage("zh-CN");
  assert.equal(count(create, "<h1"), 1);
  assert.match(create, /<h1 id="create-title" class="x-display[^"]*">新建视频<\/h1>/);
  assert.match(tagOf(create, 'data-testid="create-steps"'), /^<ol aria-label="步骤"/);
  assert.ok(!create.includes('data-testid="create-readings"'));
  assert.doesNotMatch(createPageSource(), /<QuoteHeader\b|CreateModeTabs|PRODUCT_IMAGE_STUDIO_ENTRY_ENABLED/);
});

test("B2.1 每个页头都显式写出主行动（没有就写 null）", () => {
  // 类型已经把这个插槽设成必填；这里再按文件数一遍，防止有人用展开 props 绕过去
  const offenders: string[] = [];
  for (const file of walk("src").filter((candidate) => !candidate.includes("src/components/exchange/"))) {
    const source = read(file);
    const headers = (source.match(/<(?:PageHeader|QuoteHeader|WorkspacePage)\b/g) ?? []).length;
    if (headers > (source.match(/\bprimaryAction=/g) ?? []).length) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

/* ── B2.2 选中态与空态 ─────────────────────────────────────────────── */

test("B2.2 选中态统一 FilterChip / Segmented（aria-pressed + 青线），从不借实心主钮", () => {
  // 全仓库：不许用 variant="default" 表达选中
  const offenders = walk("src").filter((file) =>
    /variant=\{[^}]*(?:===|active|selected|pressed|current)[^}]*\?\s*"default"/.test(read(file)),
  );
  assert.deepEqual(offenders, []);
});

test("B2.2 统一 EmptyState：按钮描边、无角标、无虚线；批量 / 成品库 / 模板库都用它", () => {
  const empty = stripComments(read("src/components/exchange/empty-state.tsx"));
  assert.match(empty, /variant="outline"/);
  assert.doesNotMatch(empty, /x-frame|border-dashed|variant="default"/);
  /// 2027-01-02（第二轮评审）：成品库空着的时候不垫那张纸了，墙上一句话、一颗主按钮（这一页空着时没有别的主行动）
  const library = read("src/app/(platform)/app/library/page.tsx");
  const state = /data-route-state="empty">[\s\S]*?<\/div>/.exec(library)?.[0] ?? "";
  assert.ok(state.includes("platform.empty") && state.includes('<Button render={<Link href="/app/create" />}>'));
  assert.doesNotMatch(state, /x-panel|x-frame|border-dashed/);
});

/* ── B2.4 品牌 ─────────────────────────────────────────────────────── */

test("B2.4 品牌页：这一页就是表单，一枚实心主钮是「保存」；Logo 底下那一小块跟着 Logo 的深浅走", () => {
  const page = read("src/app/(platform)/app/brands/page.tsx");
  assert.doesNotMatch(page, /ProductAnchorManager|product-anchor|CustomerBrandWall|LogoGeneratorDialog/);
  const form = read("src/components/brand/your-brand.tsx");
  assert.equal(form.match(/<Button type="submit"/g)?.length, 1);
  assert.doesNotMatch(form, /bg-white|border-dashed|<EmptyState|<SectionHead/);
  assert.match(form, /useLogoTile\(/);
  assert.match(read("src/components/brand/use-logo-plate.ts"), /\? "bg-surface" : "bg-\(--brand-tile\)"/);
  assert.match(read("src/styles/tokens.css"), /--brand-tile: var\(--stage\);/);
});

/* ── B2.1 成片详情：成片是舞台 ─────────────────────────────────────── */

test("B2.1 成片详情：行情头 + 状态记号，成片在制作过程之前，配乐署名紧挨下载按钮", () => {
  const page = read("src/app/(platform)/app/library/[id]/page.tsx");
  /// 2027-01-02：这一页自己写页头（标题要能接住焦点、写完整的第一句不截），样子还是同一种 x-display
  /// 第二轮评审：标题小一号、最多两行，片子才整个在第一屏里
  assert.match(page, /<h1 id=\{FILM_TITLE_ID\} tabIndex=\{-1\} className="line-clamp-2 max-w-\[44rem\] text-balance text-title font-semibold /);
  assert.match(page, /<StatusTick entity="item" state=\{libraryRowState\(item\.status\)\}/);
  assert.doesNotMatch(page, /<Badge\b/);
  const video = page.indexOf("<FilmPlayer");
  const timeline = page.indexOf("<MakingProcessTimeline");
  assert.ok(video > 0 && timeline > video, "成片在上，制作过程在下");
  const download = page.indexOf("<DatedVideoDownload");
  const credit = page.indexOf('data-testid="bgm-attribution"');
  assert.ok(download > 0 && credit > download, "署名在下载按钮下方");
  assert.match(page, /data-testid="bgm-attribution"/);
  assert.match(page, /copy\.musicCredit/);
});

/* ── B2.5 配方弹窗 ─────────────────────────────────────────────────── */

/* ── B2.6 登录与法务 ───────────────────────────────────────────────── */

test("B2.6 登录门：墙上那一句就是首页的标题（不另写一句口号）；实心钮是登录 / 创建账号", () => {
  /// 以前登录门有自己的一套口号，和首页各改各的；现在直接取首页那一句，想写岔也写不岔
  const layout = read("src/app/(auth)/layout.tsx");
  assert.match(layout, /<p className="show-gate-line">\{landing\.showroom\.heroTitle\}<\/p>/);
  for (const locale of ["zh-CN", "en-US", "fr-CA"] as const) {
    assert.doesNotMatch(getGrowthCopy(locale).landing.showroom.heroTitle, /赛出赢家|加仓|赢家|Race|winner/i, locale);
    assert.doesNotMatch(JSON.stringify(getAuthCopy(locale)), /ready to post|prêtes? à publier|直接能发/i, locale);
  }
  /// 登录、注册这几页只有一件事：不再摆「申请试点」（首页和账号页有）
  assert.doesNotMatch(layout, /PilotCta|pilot-apply/);
  assert.match(read("src/app/(platform)/app/account/page.tsx"), /href=\{PILOT_APPLY_HREF\}/);
  assert.ok(read("src/components/landing/showroom-landing.tsx").includes('id="pilot-apply"'), "首页确有试点申请锚点");
  const login = read("src/app/(auth)/login/page.tsx");
  assert.match(login, /<Button type="submit" busy=\{busy\} className="w-full">/);
  assert.match(login, /href="\/register"/);
  /// 登录后默认直达创作页（RF-009：不多一跳重定向）；新注册的人也由注册页直接进创作页。
  /// 2027-01：去处改由 safeReturnPath 统一决定（地址栏的 from 只放行站内工作台），缺省仍是创作页
  assert.match(login, /const from = safeReturnPath\(searchParams\.get\("from"\)\);/);
  assert.equal(safeReturnPath(null), "/app/create");
});

test("B2.6 隐私 / 条款：正文没有运营待办与环境变量名，保留法务草案状态行", () => {
  for (const locale of LOCALES) {
    const copy = getPublicPageCopy(locale);
    const text = JSON.stringify({ privacy: copy.privacy, terms: copy.terms });
    assert.doesNotMatch(text, /NEXT_PUBLIC_|运营负责人|Human operations|IAD1|Buddy|工程草案|engineering draft|launch configuration/i);
    assert.ok(copy.privacy.versionLabel.length > 0);
    assert.ok(copy.terms.versionLabel.length > 0);
    assert.doesNotMatch(copy.privacy.metadata.title + copy.terms.metadata.title, /草案|Draft/);
  }
  for (const file of ["src/app/(public)/privacy/page.tsx", "src/app/(public)/terms/page.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /assumption/);
    assert.match(source, /<LegalPage\b/);
  }
  assert.match(read("src/app/(public)/legal-sections.tsx"), /\{copy\.versionLabel\}/);
});

/* ── B2.7 404 ──────────────────────────────────────────────────────── */

test("B2.7 404：双语、在品牌大厅里、回首页；工作区里的 404 留在壳层", () => {
  const page = read("src/app/not-found.tsx");
  const panel = read("src/components/platform/not-found-panel.tsx");
  const inShell = read("src/app/(platform)/app/not-found.tsx");
  assert.match(page, /getPlatformCopy\(locale\)\.notFound/);
  assert.match(page, /<NotFoundPanel locale=\{locale\} \/>/);
  assert.match(inShell, /<NotFoundPanel locale=\{locale\} workspaceHref=\{null\} \/>/);
  assert.match(panel, /getPlatformCopy\(locale\)\.notFound/);
  assert.match(panel, /href="\/"/);
  for (const source of [page, panel, inShell]) {
    assert.doesNotMatch(stripComments(source), CJK);
    assert.doesNotMatch(source, /text-\[clamp\(56px/, "不再用巨大的信号青数字做装饰");
  }
  assert.equal(getPlatformCopy("zh-CN").notFound.title, "页面不存在");
  assert.equal(getPlatformCopy("en-US").notFound.title, "Page not found");
  assert.equal(getPlatformCopy("fr-CA").notFound.title, "Page introuvable");
});

/* ── B2.9 批次详情 ─────────────────────────────────────────────────── */
