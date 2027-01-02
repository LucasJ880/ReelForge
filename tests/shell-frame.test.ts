import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { pulseMoved } from "../src/components/exchange/use-pulse";
import { libraryMark } from "../src/components/platform/library-mark";
import { LOCALES } from "../src/i18n/config";
import { getDictionary } from "../src/i18n/dictionaries";
import { getPasswordResetCopy } from "../src/i18n/password-reset-copy";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import type { ExchangePulse } from "../src/lib/exchange/pulse";
import { ACCOUNT_HREF, PLATFORM_PRIMARY_NAV } from "../src/lib/platform-routes";

/**
 * 登录之后每一页外面的那一圈（2027-01-02 重做）：电脑上一条侧栏、没有顶栏；手机上顶上一行标识和账号、底下四格。
 * 这里守的是商家碰得到的规矩，不是某一行 class。
 */

const read = (file: string) => readFileSync(file, "utf8");
const shell = read("src/components/platform/platform-shell.tsx");
const menu = read("src/components/platform/account-menu.tsx");
const css = read("src/app/globals.css");

const pulse = (over: Partial<ExchangePulse> = {}): ExchangePulse => ({
  account: "user-1",
  generating: 0,
  queued: 0,
  needsAttention: 0,
  newLeads: 0,
  quota: { used: 1, limit: 3, plan: "trial" },
  latestReady: null,
  latestFailed: null,
  at: "2027-01-02T10:00:00.000Z",
  ...over,
});

test("成品库旁边的记号：在做的写条数（排队的也算）；没做成的从不挂在这里", () => {
  assert.deepEqual(libraryMark(pulse({ generating: 1, queued: 2 }), "2027-01-01T00:00:00.000Z"), { kind: "making", count: 3 });
  assert.equal(libraryMark(pulse({ needsAttention: 16, latestFailed: { id: "f", title: "x", at: "2027-01-02T09:00:00.000Z" } }), "2027-01-01T00:00:00.000Z"), null);
  assert.doesNotMatch(shell, /needsAttention|bg-danger/, "侧栏和底部那一排不摆失败的数");
});

test("成品库旁边的记号：上次看过成品库之后又做好一条才点一个点；这台设备第一次打开不翻旧账", () => {
  const ready = { id: "a", title: "Mug", at: "2027-01-02T09:30:00.000Z" };
  assert.deepEqual(libraryMark(pulse({ latestReady: ready }), "2027-01-02T09:00:00.000Z"), { kind: "new" });
  assert.equal(libraryMark(pulse({ latestReady: ready }), "2027-01-02T09:30:00.000Z"), null, "已经看过这一条");
  assert.equal(libraryMark(pulse({ latestReady: ready }), null), null, "还没记过看到哪儿");
  assert.deepEqual(libraryMark(pulse({ latestReady: ready, generating: 1 }), "2027-01-02T09:00:00.000Z"), { kind: "making", count: 1 }, "在做的优先");
  const mark = read("src/components/platform/library-mark.ts");
  assert.match(mark, /if \(seen === null\) write\(pulse\.account, pulse\.at\);/);
  assert.match(mark, /else if \(onLibrary && latest && latest > seen\) write\(pulse\.account, latest\);/, "人在成品库里就算看过");
});

test("别的标签页开拍了、做好了：脉搏一变就发 aivora:pulse-changed，没变不发", () => {
  const before = pulse({ generating: 1 });
  assert.equal(pulseMoved(before, { ...before, at: "2027-01-02T10:00:30.000Z" }), false);
  assert.equal(pulseMoved(before, pulse({ generating: 0, latestReady: { id: "a", title: "Mug", at: "2027-01-02T10:00:20.000Z" } })), true);
  assert.equal(pulseMoved(before, pulse({ generating: 1, queued: 1 })), true);
  assert.equal(pulseMoved(before, pulse({ generating: 1, needsAttention: 1 })), true);
  assert.match(read("src/components/exchange/use-pulse.ts"), /setPulse\(next\);[\s\S]{0,120}if \(moved\) window\.dispatchEvent\(new Event\(PULSE_CHANGED_EVENT\)\);/, "在 setPulse 外面发：更新函数在渲染时跑，那里发事件会在别的组件渲染到一半时改它的状态");
});

test("电脑上没有顶栏：侧栏整屏高、自己能滚；窗口又宽又高才摆它（横放的手机、放大到 400% 用手机那一套）", () => {
  assert.match(shell, /<aside className="sticky top-0 [^"]*hidden h-dvh w-60 [^"]*overflow-y-auto overscroll-contain[^"]*desk:flex"/);
  assert.match(shell, /<header className="[^"]*desk:hidden"/);
  assert.doesNotMatch(shell, /<header className="sticky|type="search"|CircleHelp|LanguageSwitcher/, "顶上不再有搜索、问号和语言按钮");
  assert.match(css, /@custom-variant desk \(@media \(min-width: 768px\) and \(min-height: 500px\)\);/);
  assert.match(css, /@custom-variant hand \{\s*@media \(max-width: 767\.98px\), \(max-height: 499\.98px\) \{\s*@slot;/, "逗号分开的两个条件要写成块：写成一行 Tailwind 会丢掉后一个，整份样式表解析不了");
});

test("侧栏：标识、新建视频、成品库、商品、品牌、使用指南，不分组；底下是剩几条（去账号页）和写着店名的账号那一行", () => {
  assert.deepEqual(PLATFORM_PRIMARY_NAV.map((item) => item.id), ["create", "library", "products", "brands", "guide"]);
  assert.match(shell, /PLATFORM_PRIMARY_NAV\.filter\(\(item\) => item\.id !== "create"\)\.map/, "创作页的入口只有「新建视频」那一颗");
  assert.match(shell, /data-testid="sidebar-new-video"\s*aria-current=\{activePath\(pathname, "\/app\/create"\) \? "page" : undefined\}/);
  assert.doesNotMatch(shell, /navGroups|marketIdle|planName|workspace-chip|market-status/);
  assert.match(shell, /<Link\s+href=\{ACCOUNT_HREF\}[\s\S]{0,320}\{videosLeft\}/);
  assert.match(shell, /const left = Math\.max\(0, limit - used\);/, "写还剩几条，不写用了几条");
  assert.equal(ACCOUNT_HREF, "/app/account");
  for (const locale of LOCALES) {
    const copy = getPlatformCopy(locale).shell;
    assert.match(copy.videosLeft, /\{left\}.*\{limit\}/, locale);
    assert.ok(copy.account && copy.beingMade.includes("{n}") && copy.newReady, locale);
  }
});

test("手机：底部四格（使用指南在账号菜单里），名字就是菜单上的名字，让开底部那道横条", () => {
  assert.match(shell, /const TAB_IDS: readonly PlatformNavId\[\] = \["create", "library", "products", "brands"\];/);
  assert.match(shell, /data-shell-tabs[\s\S]{0,200}className="fixed inset-x-0 bottom-0 [^"]* flex [^"]*pb-\[env\(safe-area-inset-bottom\)\][^"]*squat:static/);
  assert.doesNotMatch(shell, /navShort/);
  assert.equal(getDictionary("fr-CA").shell.platformNav.create, "Nouvelle vidéo", "法语里这一页只有一个名字");
  assert.match(menu, /\{inSidebar \? null : \(\s*<DropdownMenuItem render=\{<Link href="\/app\/guide"/);
  assert.match(read("src/app/layout.tsx"), /export const viewport: Viewport = \{ viewportFit: "cover" \};/);
  assert.match(css, /body \{[^}]*padding-inline: env\(safe-area-inset-left\) env\(safe-area-inset-right\);/);
});

test("固定的条不盖住焦点：正文的下留白和滚动留白都跟着 --shell-tabs；矮窗口里什么都不固定", () => {
  assert.match(css, /:root:has\(\.workspace\) \{[^}]*--shell-tabs: 0px;[^}]*scroll-padding-block: 12px calc\(var\(--shell-tabs\) \+ 12px\);/);
  assert.match(css, /@media \(max-width: 767\.98px\) and \(min-height: 500px\) \{\s*:root:has\(\.workspace\) \{\s*--shell-tabs: calc\(4rem \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(shell, /<main id="main-content" tabIndex=\{-1\} className="[^"]*pb-\(--shell-tabs\)/);
  /// 四格按字的长短分宽窄：平分的话，360 宽的手机上「Nouvelle vidéo」要折成两行
  assert.match(shell, /"flex h-16 min-w-0 flex-auto flex-col/, "底部一格 4rem 高，和 --shell-tabs 是同一个数");
  assert.match(css, /@custom-variant squat \(@media \(max-height: 499\.98px\)\);/);
});

test("页面自己有贴底的条（data-page-bar）：底部那一排让位，滚动留白换成那一条的高度；窗口太矮时条在正文里，不固定", () => {
  for (const file of ["make-bar", "step-form"]) {
    const bar = read(`src/components/video-generation/${file}.tsx`);
    const pinned = bar.match(/className="(?:fixed|sticky) [^"]*"/u)?.[0] ?? "";
    assert.match(pinned, /squat:static/u, `${file}：横着拿的手机、放大到 400% 时，固定的条会把正文挡掉一大半`);
  }
  assert.match(css, /\.workspace:has\(\[data-page-bar\]\) \[data-shell-tabs\] \{\s*display: none;/);
  assert.match(css, /@media \(min-height: 500px\) \{\s*:root:has\(\.workspace \[data-page-bar\]\) \{\s*--shell-tabs: 0px;\s*scroll-padding-bottom: calc\(var\(--page-bar, 5rem\) \+ env\(safe-area-inset-bottom\) \+ 12px\);/);
});

test("换页从页头看起：等数据的那一块只占半屏，登录后的每一页都用它（骨架只比窗口高一点时，手机上点开一条会停在页尾）", () => {
  const loading = read("src/components/layout/route-loading.tsx");
  assert.match(loading, /className="x-late flex min-h-\[50vh\] /);
  const pages = readdirSync("src/app/(platform)", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("loading.tsx"));
  assert.ok(pages.length >= 2);
  for (const file of pages) {
    assert.equal(read(`src/app/(platform)/${file}`).trim(), 'export { RouteLoading as default } from "@/components/layout/route-loading";', file);
  }
});

test("「/」去成品库的搜索框：打字时、按着修饰键、开着弹窗时不抢；成品库那一页自己接", () => {
  const keys = read("src/components/platform/use-shell-keys.ts");
  assert.match(keys, /if \(event\.key !== "\/" \|\| event\.ctrlKey \|\| event\.metaKey \|\| event\.altKey \|\| event\.isComposing\) return;/);
  assert.match(keys, /if \(typing\(event\.target\) \|\| document\.querySelector\("\[role=dialog\],\[role=alertdialog\],\[role=menu\]"\)\) return;/);
  assert.match(keys, /if \(window\.location\.pathname === LIBRARY\) return;/);
  assert.match(keys, /router\.push\(`\$\{LIBRARY\}#library-search`\)/);
  assert.match(keys, /isContentEditable \|\| \/\^\(INPUT\|TEXTAREA\|SELECT\)\$\//);
});

test("账号菜单：店名和邮箱、账号页、语言是单选（读屏听得出选的是哪种）、隐私和条款、退出只此一处", () => {
  assert.match(menu, /<DropdownMenuItem render=\{<Link href=\{ACCOUNT_HREF\}/);
  assert.match(menu, /<DropdownMenuRadioGroup value=\{locale\} onValueChange=\{setLocale\}>\s*\{PUBLISHED_LOCALES\.map\(\(code\) => \(\s*<DropdownMenuRadioItem key=\{code\} value=\{code\} closeOnClick lang=\{LOCALE_TAG\[code\]\.html\}/);
  assert.match(menu, /href="\/privacy"[\s\S]*href="\/terms"/);
  assert.match(menu, /data-testid="account-sign-out" onClick=\{\(\) => signOut\(\{ callbackUrl: "\/login" \}\)\}/);
  assert.doesNotMatch(shell, /signOut\(/);
  assert.match(menu, /side=\{inSidebar \? "top" : "bottom"\}/, "侧栏最下面那一行往上开");
  assert.equal((shell.match(/<AccountMenu /g) ?? []).length, 2, "侧栏和手机顶上是同一份菜单");
});

test("登录在页面开着的时候失效：就在这一页上重新输密码，不整页送走（表单里打到一半的字还在）", () => {
  const usePulse = read("src/components/exchange/use-pulse.ts");
  assert.match(usePulse, /if \(response\.status === 401\) \{[\s\S]{0,260}reportSessionEnded\(\);\s*return;/);
  assert.doesNotMatch(usePulse, /location\.assign/);
  const dialog = read("src/components/platform/session-ended-dialog.tsx");
  assert.match(dialog, /useEffect\(\(\) => onSessionEnded\(\(\) => setOpen\(true\)\), \[\]\);/);
  assert.match(dialog, /else if \(status === "unauthenticated" && wasSignedIn\.current\)/, "切回窗口时复核出来已经退出，也是这一条路");
  assert.match(dialog, /<Dialog open=\{open\} onOpenChange=\{\(\) => undefined\}>\s*<DialogContent showCloseButton=\{false\}/, "关不掉：不登录这一页什么都做不成");
  assert.match(dialog, /await signIn\("credentials", \{ email, password, redirect: false \}\)/);
  assert.doesNotMatch(dialog, /router\.|location\./, "登录好之后页面原样留着");
  assert.match(shell, /<SessionEndedDialog email=\{email\} \/>/);
  assert.doesNotMatch(read("src/app/layout.tsx"), /SessionExpiryWatcher/);
});

test("共用的零件：密码框能点开看（按钮有名字、有按下的状态）；弹窗的标题和按钮不跟着滚走，手指点开时键盘不弹", () => {
  const field = read("src/components/ui/password-field.tsx");
  assert.match(field, /type=\{shown \? "text" : "password"\}/);
  assert.match(field, /aria-pressed=\{shown\}\s*aria-label=\{t\("common\.showPassword"\)\}/);
  for (const locale of LOCALES) assert.ok(getDictionary(locale).common.showPassword && getDictionary(locale).common.hidePassword, locale);
  const dialog = read("src/components/ui/dialog.tsx");
  assert.match(dialog, /initialFocus=\{initialFocus \?\? \(\(openType\) => \(openType === "touch" \? popup\.current : true\)\)\}/);
  assert.match(dialog, /"sticky -top-6 z-10 -mx-6 -mt-6 /);
  assert.match(dialog, /"sticky -bottom-6 z-10 -mx-6 -mb-6 /);
  assert.match(dialog, /sheet && SHEET_CLASS/);
  const draft = read("src/components/ui/use-kept-draft.ts");
  assert.match(draft, /window\.sessionStorage\.setItem\(name, serialized\)/);
});

test("下拉只有一种箭头：NativeSelect 和 SelectPill 都是原生 <select> 加同一个 ChevronDown；id、aria、value 仍落在 <select> 上", () => {
  const native = read("src/components/ui/native-select.tsx");
  assert.match(native, /<select className=\{cn\(CONTROL_CLASS, "[^"]*appearance-none[^"]*"\)\} \{\.\.\.props\} \/>/);
  assert.match(native, /<ChevronDown className="pointer-events-none absolute [^"]*right-3 size-4[^"]*forced-colors:text-\[CanvasText\]"/, "高对比度下箭头跟着系统的字色，看得出点得开");
  const pill = read("src/components/ui/select-pill.tsx");
  assert.match(pill, /<ChevronDown className="pointer-events-none absolute right-3 size-4 /);
});

test("换语言的按钮全站一个样子：登录、注册、404、条款和账号页都是那颗药丸，调用处不再各写各的宽度和圆角", () => {
  const switcher = read("src/components/layout/language-switcher.tsx");
  assert.match(switcher, /: "w-auto rounded-\(--radius-pill\) border border-border bg-card /);
  for (const file of ["src/app/(auth)/layout.tsx", "src/components/layout/brand-bar.tsx", "src/components/platform/account-rows.tsx"]) {
    assert.match(read(file), /<LanguageSwitcher variant="inline" \/>/, file);
  }
});

test("忘记密码：申请太频繁被挡住时，和「现在发不了邮件」一样给出联系邮箱，三种语言都有", () => {
  const form = read("src/components/auth/forgot-password-form.tsx");
  assert.match(form, /setLimited\(code === "RATE_LIMITED"\);/);
  assert.match(form, /\{limited \? <AuthNotice>\{helpBefore\}\{mailTo\}\{helpAfter\}<\/AuthNotice> : null\}/);
  for (const locale of LOCALES) assert.match(getPasswordResetCopy(locale).forgot.limitHelp, /\{contact\}/, locale);
});
