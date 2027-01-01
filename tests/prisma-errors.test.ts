/**
 * 「这张新表用不了」的判断（src/lib/prisma-errors.ts）。
 * 认窄了：漏建一张表、漏授一次权，成品库和登录跟着打不开。认宽了：别的数据库故障被当成「还没开通」悄悄跳过。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { isAbsentTableError, isMissingTableError, isUniqueViolation } from "../src/lib/prisma-errors";

const known = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "test" });
/// 原文照抄：拿一个没有权限的数据库角色查新表，Prisma 6.19 抛的就是这一句
const refused = (code: string, message: string) =>
  new Prisma.PrismaClientUnknownRequestError(
    `\nInvalid \`prisma.accountSetting.findUnique()\` invocation:\n\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "${code}", message: "${message}", severity: "ERROR", detail: None, column: None, hint: None }), transient: false })`,
    { clientVersion: "test" },
  );

test("没建表、缺列、没授权，都算这个功能还没开通；没授权的每张表记一条日志", (t) => {
  const logged = t.mock.method(console, "error", () => {});
  assert.equal(isMissingTableError(known("P2021")), true);
  assert.equal(isMissingTableError(known("P2022")), true);
  assert.equal(logged.mock.callCount(), 0);

  const denied = refused("42501", "permission denied for table AccountSetting");
  assert.equal(isMissingTableError(denied), true);
  assert.equal(isMissingTableError(denied), true);
  assert.equal(isMissingTableError(refused("42501", "permission denied for table VideoNotification")), true);
  assert.equal(logged.mock.callCount(), 2, "每张表一条，不刷屏");
  assert.match(String(logged.mock.calls[0]?.arguments[0]), /没有权限读写表 AccountSetting.*docs\/DEPLOYMENT\.md/);
});

test("别的故障照样是故障：断线、撞唯一键、改表结构没权限、普通报错", () => {
  for (const error of [
    known("P2002"),
    known("P1001"),
    refused("57P01", "terminating connection due to administrator command"),
    refused("42501", "must be owner of table VideoJob"),
    new Error('code: "42501", message: "permission denied for table AccountSetting"'),
    null,
  ]) assert.equal(isMissingTableError(error), false, String(error));
  assert.equal(isUniqueViolation(known("P2002")), true);
  assert.equal(isUniqueViolation(known("P2021")), false);
});

test("账号的导出和删除只认「表不存在」：没有权限、缺列都要停下来，不能漏删", () => {
  assert.equal(isAbsentTableError(known("P2021")), true);
  assert.equal(isAbsentTableError(known("P2022")), false);
  assert.equal(isAbsentTableError(refused("42501", "permission denied for table AccountSetting")), false);
});
