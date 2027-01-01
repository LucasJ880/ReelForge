import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

/**
 * 接口说「不行」的时候必须带错误码（2027-01-01）。
 *
 * 界面有三种语言，失败的话由界面按 `code` / `reason` 说（src/i18n/error-copy.ts）；答复里那句中文只给日志和机器调用方看。
 * 只回一句话、不回码的接口，页面要么把中文原样摆给说法语的商家，要么什么都说不出来。
 * 这里读每个拼 JSON 答复的文件：说了出错的话、或者带着中文，就得有码。
 */

/// 没有界面在读的答复：定时任务、合成机器、合作方同步、机器凭证。
/// 这些可以只回一句英文；中文照样要带码
const NO_SCREEN = /^src\/(?:app\/api\/(?:cron|internal\/stitch|videos|performance)\/|lib\/machine-auth\.ts$)/u;

const has = (object: ts.ObjectLiteralExpression, name: string) => object.properties.some((property) => property.name?.getText() === name);
const saysWhatWentWrong = (object: ts.ObjectLiteralExpression) => has(object, "error") || has(object, "message");

/** 一个表达式里最外层的那几个对象：三元的两边、函数调用里传进去的都算。 */
function outermostObjects(node: ts.Node): ts.ObjectLiteralExpression[] {
  if (ts.isObjectLiteralExpression(node)) return [node];
  const found: ts.ObjectLiteralExpression[] = [];
  ts.forEachChild(node, (child) => void found.push(...outermostObjects(child)));
  return found;
}

/** 自己写了 code，或者展开了一个带 code 的对象（`...customerApiError({ code, … })`）。 */
function carriesCode(object: ts.ObjectLiteralExpression): boolean {
  return has(object, "code")
    || object.properties.some((property) => ts.isSpreadAssignment(property) && outermostObjects(property.expression).some(carriesCode));
}

function saysChinese(node: ts.Node): boolean {
  const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : "";
  return /\p{Script=Han}/u.test(text) || (ts.forEachChild(node, (child) => saysChinese(child) || undefined) ?? false);
}

function answersWithoutCode(file: string, code: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const answers = new Set<ts.ObjectLiteralExpression>();
  const visit = (node: ts.Node): void => {
    /// 直接交出去的：NextResponse.json({ … })
    if (ts.isCallExpression(node) && /Response\.json$/u.test(node.expression.getText())) node.arguments.slice(0, 1).flatMap(outermostObjects).forEach((object) => answers.add(object));
    /// 先拼好再交出去的：{ ok: false, error: … }
    if (ts.isObjectLiteralExpression(node) && saysWhatWentWrong(node) && node.properties.some((property) => property.getText() === "ok: false")) answers.add(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...answers]
    .filter((answer) => !carriesCode(answer) && (saysChinese(answer) || (saysWhatWentWrong(answer) && !NO_SCREEN.test(file))))
    .map((answer) => `${file}:${source.getLineAndCharacterOfPosition(answer.getStart()).line + 1} ${answer.getText().replace(/\s+/gu, " ").slice(0, 120)}`);
}

test("每个接口说「不行」的时候都带错误码，中文不会单独发出去", () => {
  const answering = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((name) => `src/${name}`)
    .filter((file) => file.endsWith(".ts") && readFileSync(file, "utf8").includes("Response.json("));
  assert.ok(answering.length > 50 && answering.includes("src/app/api/products/route.ts"), "文件清单没读到");
  assert.deepEqual(answering.flatMap((file) => answersWithoutCode(file, readFileSync(file, "utf8"))), []);
});

test("这条检查自己认得出没带码的答复，也不误伤带了码的", () => {
  const caught = (code: string, file = "src/app/api/example/route.ts") => answersWithoutCode(file, code).length;
  const cron = "src/app/api/cron/example/route.ts";

  assert.equal(caught('NextResponse.json({ error: "找不到该视频" }, { status: 404 })'), 1);
  assert.equal(caught("NextResponse.json({ error: err.message }, { status: 500 })"), 1, "把原始报错递出去也算");
  assert.equal(caught('NextResponse.json({ ok: true, hint: "先传一张商品图" })'), 1, "成功的答复里夹一句中文也算");
  assert.equal(caught('Response.json(gone ? { code: "NOT_FOUND", error: "没了" } : { error: `第 ${n} 段没了` })'), 1);
  assert.equal(caught('const body = { ok: false, error: "没了" }; return NextResponse.json(body);'), 1);
  assert.equal(caught('NextResponse.json({ error: "internal" })', cron), 0, "定时任务没有界面");
  assert.equal(caught('NextResponse.json({ error: "没跑完" })', cron), 1);

  assert.equal(caught('NextResponse.json({ code: "NOT_FOUND", error: "没了" })'), 0);
  assert.equal(caught('NextResponse.json({ ...customerApiError({ code: "NOT_FOUND", message: "没了" }), details })'), 0);
  assert.equal(caught('NextResponse.json(customerApiError({ code, message: "没了" }), { status: 404 })'), 0);
  assert.equal(caught("NextResponse.json({ ok: true /* 注释不算 */, run })"), 0);
});
