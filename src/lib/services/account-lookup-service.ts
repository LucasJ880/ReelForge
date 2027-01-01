import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * 按邮箱找账号，不分大小写（登录、找回密码、注册查重、隐私脚本共用）。
 *
 * 注册与找回密码一直用小写，登录却按原样去查：手机键盘把首字母自动大写，人就再也登不进去。
 * 早年和脚本建的账号里还有带大写的，所以只把输入改成小写不够，按这个顺序找：
 *   1. 与输入一字不差的那个——库里同时有 Jane@ 和 jane@ 时各进各的；
 *   2. 小写写法（注册存的就是它）；
 *   3. 忽略大小写后唯一的那个；有两个以上就当没找到，宁可不认也不替人挑一个。
 */

type AccountClient = Pick<PrismaClient, "adminUser">;

export function normalizeAccountEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * 不分大小写的邮箱条件。用 in 而不是 equals：Prisma 把 equals + insensitive 编成 ILIKE，邮箱里的下划线会当通配符，
 * a_b@ 就认成 axb@ 的账号；in 编成 lower(email) = lower(输入)，没有这个问题。
 */
export function sameEmail(email: string) {
  return { in: [normalizeAccountEmail(email)], mode: "insensitive" } satisfies Prisma.StringFilter;
}

export async function findAccountByEmail<S extends Prisma.AdminUserSelect>(
  email: string,
  select: S,
  client: AccountClient = db,
): Promise<Prisma.AdminUserGetPayload<{ select: S }> | null> {
  type Row = Prisma.AdminUserGetPayload<{ select: S }>;
  for (const spelling of new Set([email.trim(), normalizeAccountEmail(email)])) {
    const row = await client.adminUser.findUnique({ where: { email: spelling }, select });
    if (row) return row as Row;
  }
  const rows = await client.adminUser.findMany({ where: { email: sameEmail(email) }, select, take: 2 });
  return rows.length === 1 ? (rows[0] as Row) : null;
}

/** 注册查重：大小写不同也算同一个邮箱，不然会给同一个人建出第二个账号。 */
export async function emailHasAccount(email: string, client: AccountClient = db): Promise<boolean> {
  return (await client.adminUser.findFirst({ where: { email: sameEmail(email) }, select: { id: true } })) !== null;
}
