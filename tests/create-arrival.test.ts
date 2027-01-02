/**
 * 打开创作页的那一刻听地址的，不听服务端带来的属性（2027-01-02 真浏览器里：做完一条 → 「换个开头再做一条」→ 不要那份脚本 →
 * 去成品库 → 后退，页面没人点就又写了一份脚本、画了两张画面，白用掉这个月的一份）。
 * 缘由：页面用 history.replaceState 改地址，Next 却替每条历史记录留着当初的服务端属性。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { startsByItself, typedBeforeReady, wantedRun } from "../src/lib/create/arrival";
import { renderCreatePage, textOf } from "./helpers/create-page";

const ARRIVED = { addressSaysGo: true, started: false, last: "nothing", wanted: null, canWrite: true } as const;

test("后退回来不会自己写脚本：只有地址里这会儿还写着 go=1 才开始，而且只一次", () => {
  assert.equal(startsByItself(ARRIVED), true);
  /// 后退：属性还是当初带 go=1 的那一份，地址里已经没有了
  assert.equal(startsByItself({ ...ARRIVED, addressSaysGo: false }), false);
  assert.equal(startsByItself({ ...ARRIVED, started: true }), false);
  assert.equal(startsByItself({ ...ARRIVED, canWrite: false }), false, "照片没带过来就不开始，等她补");
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  /// 要不要开始只问地址；开始的那一刻把它从地址里拿掉（别的参数留着）。没有存着的记号，也不再有 autoStart 这个属性
  assert.match(studio, /const addressSaysGo = address\.get\("go"\) === "1";/);
  assert.match(studio, /autoStarted\.current = true;\s+dropFromAddress\("go"\);\s+void writeScript\(true\);/);
  assert.equal(studio.split("writeScript(true)").length - 1, 1, "自己开始只有这一个口子");
  assert.doesNotMatch(studio + readFileSync("src/app/(platform)/app/create/page.tsx", "utf8"), /autoStart\b/);
});

test("别的等着的脚本不碍着开始；上次那一次可能还在写、点名要接着做一份时不开始", () => {
  assert.equal(startsByItself({ ...ARRIVED, last: "round" }), true);
  assert.equal(startsByItself({ ...ARRIVED, last: "writing" }), false);
  assert.equal(startsByItself({ ...ARRIVED, last: "filmed" }), false);
  assert.equal(startsByItself({ ...ARRIVED, last: "closed" }), false);
  assert.equal(startsByItself({ ...ARRIVED, last: "round", wanted: "run-1" }), false);
});

test("后退到一份开着的脚本：属性里没点名，地址里写着 ?resume= → 打开那一份，不是一张空表单", () => {
  assert.equal(wantedRun(null, "run-7"), "run-7");
  assert.equal(wantedRun("run-1", "run-7"), "run-1");
  assert.equal(wantedRun(null, null), null);
  const back = renderCreatePage("en-US", { resumeRunId: null }, "/app/create?resume=run-7");
  assert.match(textOf(back), /Opening your script…/);
  assert.doesNotMatch(back, /data-testid="create-form"/);
  assert.match(renderCreatePage("en-US", { resumeRunId: null }), /data-testid="create-form"/);
  const studio = readFileSync("src/components/video-generation/create-studio.tsx", "utf8");
  assert.match(studio, /wantedRunId: wanted,\s+script: wanted \? null : script\.stored\(\),\s+film: wanted \? storedFilmOrder\(userId, wanted\) : null,/);
  assert.match(studio, /case "round":[^\n]*\n[^\n]*\n\s+if \(wanted && run === null\) \{/);
});

/// 慢手机上：描述框先出来、打得进字，几秒后页面活过来，把框清空了
test("页面活过来之前打进描述框的字留着；存着的草稿里有描述时草稿说了算；没打字就什么都不动", () => {
  assert.equal(typedBeforeReady({ value: "Lavender soap, $9", initialPrompt: "", draftPrompt: null }), "Lavender soap, $9");
  assert.equal(typedBeforeReady({ value: "Lavender soap, $9", initialPrompt: "", draftPrompt: "  " }), "Lavender soap, $9", "草稿里只有照片、没有描述");
  assert.equal(typedBeforeReady({ value: "Lavender soap, $9", initialPrompt: "", draftPrompt: "Saved words" }), null);
  assert.equal(typedBeforeReady({ value: "Mug.", initialPrompt: "Mug.", draftPrompt: null }), null, "带来的描述没动过");
  assert.equal(typedBeforeReady({ value: "", initialPrompt: "Mug.", draftPrompt: null }), "", "把带来的描述删空了，也是她动过的");
  assert.equal(typedBeforeReady({ value: null, initialPrompt: "", draftPrompt: null }), null);
  const form = readFileSync("src/components/video-generation/use-create-form.ts", "utf8");
  const open = form.slice(form.indexOf("const onOpen = useEffectEvent("), form.indexOf("useEffect(() => onOpen(), []);"));
  /// 要在放回草稿之前读：放回草稿的那几下一调，框里的字就保不住了；留下的字当作她打的，照常存进草稿
  assert.ok(open.indexOf("document.getElementById(DESCRIPTION_ID)") < open.indexOf("replaceContent("));
  assert.match(open, /if \(typed !== null\) \{\s+setPrompt\(typed\);\s+touch\(\);\s+\}\s+setOpened\(true\);/);
  assert.doesNotMatch(readFileSync("src/components/video-generation/description-field.tsx", "utf8"), /readOnly/);
});
