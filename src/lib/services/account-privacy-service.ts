import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { isDemoAccountEmail } from "@/lib/demo-account";
import { isMissingTableError } from "@/lib/prisma-errors";
import { ownBlobPublicHost } from "@/lib/providers/openai-vision-inline";
import { deleteStoredFiles, listStoredFiles } from "@/lib/storage/stored-files";
import { sameEmail } from "./account-lookup-service";
import {
  ACCOUNT_RECORDS,
  CONTACT_RECORDS,
  SENT_INQUIRIES,
  type ContactPoint,
  type PersonalRecord,
} from "./account-privacy-records";
import { writeSessionCutoff } from "./session-cutoff-service";

/**
 * 隐私政策承诺的「导出」和「删除」。只给运维脚本用（scripts/ops/export-account.ts、erase-account.ts），没有接口。
 * 怎么处理一条请求、留下什么、为什么，见 docs/ops/privacy-requests.md。
 *
 * 删除 = 停用账号、删掉存储里的文件、清空各行里的个人内容。数据库的行一条都不删（CLAUDE.md §4：业务数据只归档），
 * 剩下编号、日期、状态、用量和成本，认不出是谁。
 */

/** 给操作的人看的拒绝理由，脚本原样打印。 */
export class PrivacyRequestError extends Error {}

export const ERASED_TEXT = "[erased]";

/** 三选一。 */
export interface PrivacyRequest {
  email?: string;
  phone?: string;
  userId?: string;
}

const ACCOUNT_COLUMNS = {
  id: true,
  email: true,
  name: true,
  role: true,
  subscriptionTier: true,
  termsAcceptedAt: true,
  termsVersion: true,
  disabledAt: true,
  createdAt: true,
} satisfies Prisma.AdminUserSelect;

type Account = Prisma.AdminUserGetPayload<{ select: typeof ACCOUNT_COLUMNS }>;
type Row = Record<string, unknown>;

interface PersonalTable {
  record: Omit<PersonalRecord<never>, "where">;
  where: object;
  rows: Row[];
}

export interface PersonalData {
  account: Account | null;
  contact: ContactPoint;
  tables: PersonalTable[];
}

export interface FileStore {
  host: string | null;
  list(folder: string): Promise<string[]>;
  remove(pathnames: string[]): Promise<void>;
}

export function ownFileStore(): FileStore {
  return { host: ownBlobPublicHost(), list: listStoredFiles, remove: deleteStoredFiles };
}

interface TableClient {
  findMany(args: object): Promise<Row[]>;
  update(args: object): Promise<unknown>;
  updateMany(args: object): Promise<unknown>;
}

function tableClient(client: object, model: Prisma.ModelName): TableClient {
  return (client as Record<string, TableClient>)[`${model[0].toLowerCase()}${model.slice(1)}`];
}

// ── 找 ──────────────────────────────────────────────────────

async function findAccount({ userId, email }: PrivacyRequest): Promise<Account | null> {
  if (userId) {
    const account = await db.adminUser.findUnique({ where: { id: userId }, select: ACCOUNT_COLUMNS });
    if (!account) throw new PrivacyRequestError("没有这个编号的账号。");
    return account;
  }
  if (!email) return null;
  const accounts = await db.adminUser.findMany({ where: { email: sameEmail(email) }, select: ACCOUNT_COLUMNS });
  if (accounts.length > 1) {
    throw new PrivacyRequestError(
      `这个邮箱有 ${accounts.length} 个账号（只差大小写），先弄清是哪一个，再用 --user-id 指明：${accounts.map(({ id }) => id).join("、")}`,
    );
  }
  return accounts[0] ?? null;
}

async function loadTables<Who>(records: PersonalRecord<Who>[], who: Who): Promise<PersonalTable[]> {
  const tables: PersonalTable[] = [];
  for (const record of records) {
    try {
      const where = await record.where(who);
      tables.push({ record, where, rows: await tableClient(db, record.model).findMany({ where }) });
    } catch (error) {
      /// 新表在生产上可能还没建：没有表就没有他的数据
      if (!isMissingTableError(error)) throw error;
    }
  }
  return tables;
}

/** 重新读一遍同一个人。删完之后用来核对：账号按编号找（邮箱那时已经换掉），询盘和申请按原来的联系方式找。 */
export async function reloadPersonalData({ account, contact }: Omit<PersonalData, "tables">): Promise<PersonalData> {
  const tables = [
    ...(account ? await loadTables(ACCOUNT_RECORDS, account.id) : []),
    ...(await loadTables(CONTACT_RECORDS, contact)),
  ];
  return { account, contact, tables: tables.filter(({ rows }) => rows.length > 0) };
}

/** 这个邮箱（或电话）名下的全部：账号、账号里的东西，还有他以访客身份留下的询盘和申请。 */
export async function collectPersonalData(request: PrivacyRequest): Promise<PersonalData> {
  const account = await findAccount(request);
  const data = await reloadPersonalData({
    account,
    contact: { email: request.email ?? account?.email ?? null, phone: request.phone ?? null },
  });
  if (!account && data.tables.length === 0) throw new PrivacyRequestError("没有找到账号，也没有找到询盘或申请。");
  return data;
}

function rowsOf(data: PersonalData, model: Prisma.ModelName): Row[] {
  return data.tables.filter(({ record }) => record.model === model).flatMap(({ rows }) => rows);
}

function pick(row: Row, columns: string[]): Row {
  return Object.fromEntries(columns.filter((column) => column in row).map((column) => [column, row[column]]));
}

/** 行里还提到哪些别处的地址、各几个：供应商的临时链接、他自己的网站。不在我们的存储里，删不了，让操作的人知道。 */
export function otherHosts(data: PersonalData, ownHost: string | null): Array<[host: string, count: number]> {
  const counts = new Map<string, number>();
  for (const [, other] of JSON.stringify(data.tables.map(({ rows }) => rows)).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (other !== ownHost) counts.set(other, (counts.get(other) ?? 0) + 1);
  }
  return [...counts].sort(([, left], [, right]) => right - left);
}

/** 里面提到的、放在我们自己存储里的文件地址。提到不等于是他的，见 findStoredFiles。 */
function storedAddresses(rows: unknown[], host: string | null): string[] {
  if (!host) return [];
  const address = new RegExp(`https://${host.replaceAll(".", "\\.")}/[^\\s"'\\\\?#<>]+`, "g");
  return JSON.stringify(rows).match(address) ?? [];
}

/// 手打的文字里可能有写坏的百分号，解不开就按原样，不能让一句话挡住整次删除
function pathnameOf(address: string): string {
  const pathname = address.slice(address.indexOf("/", "https://".length) + 1);
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

// ── 导出 ────────────────────────────────────────────────────

/** 给客户的那一份：他自己的内容和日期、状态。内部的提示词、方案、报错和成本不在里面。 */
export function buildExport(data: PersonalData, now: Date, host: string) {
  const sections = data.tables.flatMap(({ record, rows }) => {
    const columns = [...(record.give ?? []), ...(record.show ?? [])];
    if (columns.length === 0) return [];
    return [[record.label, rows.map((row) => pick(row, ["id", "createdAt", "status", ...columns]))] as const];
  });
  return {
    exportedAt: now,
    account: data.account && pick(data.account, ["email", "name", "createdAt", "subscriptionTier", "termsAcceptedAt", "termsVersion"]),
    records: Object.fromEntries(sections),
    files: [...new Set(storedAddresses(sections.flatMap(([, rows]) => rows), host))],
  };
}

// ── 删除 ────────────────────────────────────────────────────

/** 他给哪些商家留过询盘。询盘是商家收的、我们代存：我们这边清掉之后要告诉他们，他们手上可能还有一份。 */
export async function businessesToTell(data: PersonalData): Promise<Array<{ name: string; email: string }>> {
  const inquiries = data.tables.filter(({ record }) => record.label === SENT_INQUIRIES).flatMap(({ rows }) => rows);
  const workspaces = await db.workspace.findMany({
    where: { id: { in: inquiries.map(({ workspaceId }) => String(workspaceId)) }, ownerId: { not: data.account?.id } },
    select: { name: true, owner: { select: { email: true } } },
  });
  return workspaces.map(({ name, owner }) => ({ name, email: owner.email }));
}

/// 清扫器保证没做完的片子 12 小时内有个结果；一天没动过的是早年留下的死记录，不会再有人去碰，不算在做
const STILL_MOVING_MS = 24 * 60 * 60 * 1000;

/** 现在不能删的理由；空 = 可以。 */
export function erasureBlockers(data: PersonalData, host: string | null, now = new Date()): string[] {
  if (!data.account) return [];
  const blockers: string[] = [];
  if (data.account.role !== "CUSTOMER" || isDemoAccountEmail(data.account.email)) {
    blockers.push("这是内部账号或演示账号，不是客户的，这个脚本不碰。");
  }
  if (rowsOf(data, "WorkspaceBrandPackage").some((brand) => brand.isGlobal)) {
    blockers.push("这个账号名下有全站共用的品牌包，删了别人就用不了，先把它移走。");
  }
  const moving = ({ updatedAt }: Row) => now.getTime() - (updatedAt as Date).getTime() < STILL_MOVING_MS;
  const parts = rowsOf(data, "VideoJob");
  const filming = parts.filter((part) => moving(part) && ["QUEUED", "PAUSED", "RUNNING"].includes(String(part.status)));
  const assembling = rowsOf(data, "FinalVideo").filter((film) => {
    if (!moving(film)) return false;
    const own = parts.filter((part) => part.finalVideoId === film.id);
    const waiting = film.status === "PENDING" && own.length > 0 && own.every((part) => part.status === "SUCCEEDED");
    return film.status === "STITCHING" || waiting;
  });
  if (filming.length + assembling.length > 0) {
    blockers.push(
      `还有没做完的片子（${filming.length} 段在拍，${assembling.length} 条在合成）。等它们结束再来，或者请客户自己取消；系统最迟 12 小时会收尾。`,
    );
  }
  if (!host) blockers.push("没有配置存储密钥（BLOB_READ_WRITE_TOKEN），删不了文件。先清了行就再也找不到文件了。");
  return blockers;
}

/// 每条片每次合成都写进新的文件夹，行里只记着最近两次；发布素材根本不进库。所以除了行里提到的，还要按文件夹列一遍。
/// 现在还在写的路径由 tests/account-privacy.test.ts 和写文件的地方核对；其余几个是下线的功能留下的，
/// 代码已经没有了、文件还在：旧合成器（final-videos/、broll/、-brand-overlay）、商品图、图文配图。
function fileFolders(data: PersonalData, userId: string): string[] {
  const films = rowsOf(data, "FinalVideo");
  const briefs = rowsOf(data, "VideoBrief");
  return [
    `renders/storyboards/${userId}/`,
    `renders/content-posts/${userId}/`,
    `renders/product-images/${userId}/`,
    `uploads/product-images/${userId}/`,
    ...films.flatMap(({ id }) => [
      `renders/final-videos/${id}/`,
      `renders/final-videos/${id}-brand-overlay/`,
      `renders/source-clips/${id}/`,
      `renders/broll/${id}/`,
      `final-videos/${id}/`,
    ]),
    ...briefs.flatMap(({ id }) => [`renders/douyin-kits/${id}/`, `renders/final-videos/douyin-kit-${id}/`]),
    /// 重新套过品牌的每一版：编号后面还跟着时间，按开头找
    ...[...briefs, ...rowsOf(data, "VideoJob")].map(({ id }) => `renders/final-videos/brand-${id}-`),
  ];
}

const LIST_AT_ONCE = 10;
/// 首页和模板页的公开素材也在同一个存储里，任何情况下都不删
const SHARED_FOLDERS = ["renders/marketing/", "renders/template-samples/"];

/**
 * 他的文件（路径）：own 要删；unsure 是他的记录里提到、但说不准是不是他的，不删，交给人看。
 * 询盘和申请不带文件。
 */
export async function findStoredFiles(
  data: PersonalData,
  store = ownFileStore(),
): Promise<{ own: string[]; unsure: string[] }> {
  const { account } = data;
  if (!account) return { own: [], unsure: [] };

  const mentionedIn = (rows: Row[]) => storedAddresses(rows, store.host).map(pathnameOf);
  const claimed = new Set(data.tables.flatMap(({ record, rows }) => mentionedIn(rows.map((row) => pick(row, record.files ?? [])))));
  /// 登记在别人名下的文件不是他的，哪怕他的记录里用过
  const mine = new Set(rowsOf(data, "MediaAsset").map(({ id }) => id));
  const registered = await db.mediaAsset.findMany({
    where: { storageKey: { in: [...claimed] } },
    select: { id: true, storageKey: true },
  });
  for (const { id, storageKey } of registered) if (!mine.has(id)) claimed.delete(storageKey);

  const folders = fileFolders(data, account.id);
  for (let start = 0; start < folders.length; start += LIST_AT_ONCE) {
    const listed = await Promise.all(folders.slice(start, start + LIST_AT_ONCE).map((folder) => store.list(folder)));
    for (const pathname of listed.flat()) claimed.add(pathname);
  }

  const own = [...claimed].filter((pathname) => !SHARED_FOLDERS.some((folder) => pathname.startsWith(folder)));
  const mentioned = new Set(data.tables.flatMap(({ rows }) => mentionedIn(rows)));
  return { own: own.sort(), unsure: [...mentioned].filter((pathname) => !own.includes(pathname)).sort() };
}

function erasedColumns(record: PersonalTable["record"]): string[] {
  return [...(record.give ?? []), ...(record.clear ?? [])];
}

function columnOf(model: Prisma.ModelName, column: string) {
  const table = Prisma.dmmf.datamodel.models.find(({ name }) => name === model);
  const field = table?.fields.find(({ name }) => name === column);
  if (!table || !field) throw new Error(`unknown column ${model}.${column}`);
  return { ...field, unique: field.isUnique || table.uniqueFields.some((group) => group.includes(column)) };
}

/// 空值照数据库的定义来：能空的置空；不能空的文字写上 [erased]，看得出是抹掉的而不是漏填的，不许重名的再带上编号
function erasedValue(model: Prisma.ModelName, column: string, rowId: string): unknown {
  const { isList, isRequired, type, unique } = columnOf(model, column);
  if (isList) return [];
  if (type === "Json") return isRequired ? {} : Prisma.DbNull;
  if (!isRequired) return null;
  return unique ? `${ERASED_TEXT} ${rowId}` : ERASED_TEXT;
}

function isErased(value: unknown): boolean {
  if (typeof value === "string") return value.startsWith(ERASED_TEXT);
  return value === null || (typeof value === "object" && Object.keys(value as object).length === 0);
}

/** 还留着个人内容的行数。删除前 = 要清的行数；删除后重新读一遍，应该是 0。 */
export function rowsWithPersonalContent({ record, rows }: PersonalTable): number {
  return rows.filter((row) => erasedColumns(record).some((column) => !isErased(row[column]))).length;
}

/** 先锁账号，再删文件，最后清行：文件的地址只记在行里，反过来做的话中途断了就再也找不到它们。断在哪一步都可以重跑。 */
export async function erasePersonalData(
  data: PersonalData,
  files: string[],
  store = ownFileStore(),
  now = new Date(),
): Promise<void> {
  const { account } = data;
  if (account) {
    await db.adminUser.update({
      where: { id: account.id },
      data: {
        disabledAt: account.disabledAt ?? now,
        disabledReason: `privacy-erasure ${now.toISOString().slice(0, 10)}`,
        hashedPassword: await bcrypt.hash(randomBytes(32).toString("base64url"), 10),
      },
    });
    await writeSessionCutoff(db, account.id, now).catch((error: unknown) => {
      if (!isMissingTableError(error)) throw error;
    });
  }
  await store.remove(files);

  await db.$transaction(
    async (tx) => {
      for (const { record, where, rows } of data.tables) {
        const columns = erasedColumns(record);
        if (columns.length === 0) continue;
        const table = tableClient(tx, record.model);
        const erased = (rowId: string) => ({
          ...Object.fromEntries(columns.map((column) => [column, erasedValue(record.model, column, rowId)])),
          ...(record.archive ? { [record.archive]: now } : {}),
        });
        /// 有不许重名的列就逐行改，其余整表一次
        if (columns.some((column) => columnOf(record.model, column).unique)) {
          for (const { id } of rows) await table.update({ where: { id }, data: erased(String(id)) });
        } else {
          await table.updateMany({ where, data: erased("") });
        }
      }
      if (account) {
        await tx.adminUser.update({
          where: { id: account.id },
          data: {
            email: `erased-${account.id}@erased.invalid`,
            name: null,
            stripeCustomerId: null,
            stripeSubscriptionId: null,
          },
        });
      }
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}
