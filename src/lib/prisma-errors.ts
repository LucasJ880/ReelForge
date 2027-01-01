import { Prisma } from "@prisma/client";

/// 放在单独的小文件里：登录模块也要用，不能为了一个判断把供应商代码带进每个页面。

/**
 * 表还没建（生产库还没跑到那个迁移）。
 * 账号的导出和删除只认这一种：读写不了必须报错停下，不能当成「没有这个人的数据」。
 */
export function isAbsentTableError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

/// 应用的数据库账号没有权限：Prisma 不给错误码，只在文字里带着
const TABLE_DENIED = /code: "42501", message: "permission denied for table ([^"]+)"/;
const deniedTables = new Set<string>();

/**
 * 靠这张新表的功能还没开通：表没建、缺列，或者应用的数据库账号没有权限读写它。
 * 调用方据此只停这一个功能，别的照常。没权限是上线时漏了一步，不会自己好：每张表记一条日志。
 */
export function isMissingTableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2021" || error.code === "P2022";
  const table = error instanceof Prisma.PrismaClientUnknownRequestError ? TABLE_DENIED.exec(error.message)?.[1] : undefined;
  if (!table) return false;
  if (!deniedTables.has(table)) {
    deniedTables.add(table);
    console.error(`[db] 应用的数据库账号没有权限读写表 ${table}，用到它的功能先停着；怎么授权见 docs/DEPLOYMENT.md 第 3 节`);
  }
  return true;
}

/** 撞了唯一键：两个请求同时写同一条。 */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
