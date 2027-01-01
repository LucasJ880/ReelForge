import { Prisma } from "@prisma/client";

/// 放在单独的小文件里：登录模块也要用，不能为了一个判断把供应商代码带进每个页面。

/** 表还没建（生产库还没跑到那个迁移）。 */
export function isMissingTableError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

/** 撞了唯一键：两个请求同时写同一条。 */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
