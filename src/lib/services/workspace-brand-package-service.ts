import { randomUUID } from "node:crypto";
import { Prisma, type MediaAsset } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { visibleBrandPackageScope } from "@/lib/brand/global-brand-access";
import { brandLogoProblem, type BrandLogoProblem } from "@/lib/media/brand-logo";
import { fetchMediaBytes } from "@/lib/storage/trusted-media-url";
import { signoffTextProblem } from "@/lib/video-generation/brand-signoff";

const MAX_LOGO_CHECK_BYTES = 25 * 1024 * 1024;

const packageInclude = {
  logoAsset: true,
  endCardAsset: true,
} as const;

export type WorkspaceBrandPackageRecord = Prisma.WorkspaceBrandPackageGetPayload<{
  include: typeof packageInclude;
}>;

export type WorkspaceBrandPackageView = {
  id: string;
  name: string;
  brandName: string;
  slogan: string | null;
  cta: string | null;
  contactLines: string[];
  website: string | null;
  clientProfileId: string | null;
  scope: "global" | "workspace";
  canEdit: boolean;
  isDefault: boolean;
  logoAsset: Pick<MediaAsset, "id" | "url" | "mimeType" | "width" | "height">;
  endCardAsset: Pick<MediaAsset, "id" | "url" | "mimeType" | "width" | "height"> | null;
};

export function workspaceBrandPackageView(
  value: WorkspaceBrandPackageRecord,
): WorkspaceBrandPackageView {
  return {
    id: value.id,
    name: value.name,
    brandName: value.brandName,
    slogan: value.slogan,
    cta: value.cta,
    contactLines: [...value.contactLines],
    website: value.website,
    clientProfileId: value.clientProfileId,
    scope: value.isGlobal ? "global" : "workspace",
    canEdit: !value.isGlobal,
    isDefault: value.isDefault,
    logoAsset: {
      id: value.logoAsset.id,
      url: value.logoAsset.url,
      mimeType: value.logoAsset.mimeType,
      width: value.logoAsset.width,
      height: value.logoAsset.height,
    },
    endCardAsset: value.endCardAsset
      ? {
          id: value.endCardAsset.id,
          url: value.endCardAsset.url,
          mimeType: value.endCardAsset.mimeType,
          width: value.endCardAsset.width,
          height: value.endCardAsset.height,
        }
      : null,
  };
}

export async function listWorkspaceBrandPackagesForUser(
  userId: string,
): Promise<WorkspaceBrandPackageView[]> {
  const rows = await db.workspaceBrandPackage.findMany({
    where: {
      isActive: true,
      OR: await visibleBrandPackageScope(userId),
    },
    include: packageInclude,
    orderBy: [
      { isGlobal: "desc" },
      { isDefault: "desc" },
      { createdAt: "desc" },
    ],
  });
  return rows.map(workspaceBrandPackageView);
}

export async function findWorkspaceBrandPackageForUser(
  packageId: string,
  userId: string,
): Promise<WorkspaceBrandPackageRecord | null> {
  return db.workspaceBrandPackage.findFirst({
    where: {
      id: packageId,
      isActive: true,
      OR: await visibleBrandPackageScope(userId),
    },
    include: packageInclude,
  });
}

export function assertWorkspaceBrandPackageMutable(
  value: { isGlobal: boolean } | null,
): void {
  if (value?.isGlobal) {
    throw new Error("Global brand packages are read-only");
  }
}

/** 存储里的这张 Logo 合成时用不用得上。取不到（存储一时不通、文件太大）不算它的错：放行，合成时自己会再看一遍。 */
async function storedLogoProblem(url: string): Promise<BrandLogoProblem | null> {
  try {
    return await brandLogoProblem(await fetchMediaBytes(url, { maxBytes: MAX_LOGO_CHECK_BYTES, followRedirects: true, timeoutMs: 15_000 }));
  } catch (error) {
    console.warn("[brand-packaging] logo could not be checked at save", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * 「你的品牌」：视频结尾和角上带的那几样——品牌名、结尾那句话、Logo（可以没有）。
 *
 * 存在两处：有 Logo 的是一行 WorkspaceBrandPackage（表里 Logo 必填）；没有 Logo 的只有两行字，
 * 记在 Workspace.businessProfile 的 `brands` 里。创作页、成片页、品牌页只读这里给出的 ShopBrand，不用管它住在哪。
 */
export type ShopBrand = {
  id: string;
  /** 有好几个品牌时列表里的叫法；只有一个时就是品牌名 */
  name: string;
  brandName: string;
  closingLine: string | null;
  logo: { assetId: string; url: string; width: number | null; height: number | null } | null;
  /** 新视频用的那一个 */
  isDefault: boolean;
};

const PROFILE_BRAND_PREFIX = "profile-";
const MAX_PROFILE_BRANDS = 24;

const profileBrandSchema = z.object({
  id: z.string().startsWith(PROFILE_BRAND_PREFIX),
  name: z.string().trim().min(1).max(80),
  brandName: z.string().trim().min(1).max(120),
  closingLine: z.string().trim().max(160).nullable(),
  isDefault: z.boolean(),
});
type ProfileBrand = z.infer<typeof profileBrandSchema>;

/** 生意档案里记着的没有 Logo 的品牌；认不出来的条目当作没有。 */
export function profileBrands(businessProfile: unknown): ProfileBrand[] {
  const raw = (businessProfile as { brands?: unknown } | null)?.brands;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = profileBrandSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

const packageBrand = (row: WorkspaceBrandPackageRecord): ShopBrand => ({
  id: row.id,
  name: row.name,
  brandName: row.brandName,
  closingLine: row.cta,
  logo: { assetId: row.logoAsset.id, url: row.logoAsset.url, width: row.logoAsset.width, height: row.logoAsset.height },
  isDefault: row.isDefault,
});

/** 两处的品牌排成一列：新视频用的那个在最前。没有标「默认」的时候，就是最前面那一个。 */
export function orderShopBrands(packages: readonly WorkspaceBrandPackageRecord[], businessProfile: unknown): ShopBrand[] {
  const all = [...packages.map(packageBrand), ...profileBrands(businessProfile).map((entry) => ({ ...entry, logo: null }))];
  const first = all.find((brand) => brand.isDefault) ?? all[0];
  return first ? [{ ...first, isDefault: true }, ...all.filter((brand) => brand !== first).map((brand) => ({ ...brand, isDefault: false }))] : [];
}

async function ownWorkspace(userId: string, client: Prisma.TransactionClient | typeof db = db) {
  const workspace = await client.workspace.findUnique({
    where: { ownerId: userId },
    select: { id: true, name: true, businessProfile: true },
  });
  if (!workspace) throw new Error("workspace not found");
  return workspace;
}

const ownPackages = (workspaceId: string) =>
  db.workspaceBrandPackage.findMany({
    where: { workspaceId, isActive: true, isGlobal: false },
    include: packageInclude,
    orderBy: { createdAt: "desc" },
  });

/** 这家店存的品牌（只有自己的，不含 Aivora 备好的）；新视频用的那个在最前。 */
export async function listShopBrands(userId: string): Promise<ShopBrand[]> {
  const workspace = await ownWorkspace(userId);
  return orderShopBrands(await ownPackages(workspace.id), workspace.businessProfile);
}

/** 新视频用的那个品牌；一个都没存过是 null。 */
export async function loadShopBrand(userId: string): Promise<ShopBrand | null> {
  return (await listShopBrands(userId))[0] ?? null;
}

/** 生意档案里别的内容（行业、城市……）原样带着，只换品牌那一项。 */
const profileWithBrands = (businessProfile: Prisma.JsonValue | null, brands: ProfileBrand[]): Prisma.InputJsonObject => ({
  ...(businessProfile && typeof businessProfile === "object" && !Array.isArray(businessProfile) ? businessProfile : {}),
  brands,
});

export async function saveShopBrand(input: {
  userId: string;
  id?: string;
  name?: string | null;
  brandName: string;
  closingLine?: string | null;
  logoAssetId?: string | null;
  /** 不给：第一个品牌自动是，改别的品牌时保持原样 */
  isDefault?: boolean;
}): Promise<ShopBrand> {
  const brandName = input.brandName.trim();
  const closingLine = input.closingLine?.trim() || null;
  if (signoffTextProblem(brandName, closingLine)) throw new Error("brand text does not fit the end card");
  const name = input.name?.trim() || brandName;

  const workspace = await ownWorkspace(input.userId);
  const inProfile = input.id?.startsWith(PROFILE_BRAND_PREFIX) ?? false;
  const existing = input.id && !inProfile
    ? await db.workspaceBrandPackage.findUnique({
        where: { id: input.id },
        select: { workspaceId: true, isGlobal: true, isActive: true, logoAssetId: true, isDefault: true },
      })
    : null;
  if (input.id && !inProfile) {
    assertWorkspaceBrandPackageMutable(existing);
    if (existing?.workspaceId !== workspace.id || !existing.isActive) throw new Error("brand package not found");
  }
  const logo = input.logoAssetId
    ? await db.mediaAsset.findFirst({ where: { id: input.logoAssetId, userId: input.userId } })
    : null;
  if (input.logoAssetId && !logo?.mimeType.startsWith("image/")) throw new Error("owned image logo required");
  /// 换了 Logo 才查：合成时读不了的图现在就说，不等片子做出来才发现落款上没有它
  const logoProblem = !logo || existing?.logoAssetId === logo.id ? null : await storedLogoProblem(logo.url);
  if (logoProblem) throw new Error(`logo ${logoProblem}`);

  return db.$transaction(async (tx) => {
    const current = await ownWorkspace(input.userId, tx);
    const stored = profileBrands(current.businessProfile);
    const previous = inProfile ? stored.find((entry) => entry.id === input.id) : null;
    if (inProfile && !previous) throw new Error("brand package not found");
    const others = stored.filter((entry) => entry.id !== input.id);
    const packagesLeft = await tx.workspaceBrandPackage.count({
      where: { workspaceId: workspace.id, isActive: true, isGlobal: false, ...(existing ? { id: { not: input.id } } : {}) },
    });
    const isDefault = input.isDefault ?? (existing?.isDefault || previous?.isDefault || packagesLeft + others.length === 0);
    if (isDefault) {
      await tx.workspaceBrandPackage.updateMany({ where: { workspaceId: workspace.id, isDefault: true }, data: { isDefault: false } });
    }
    const entry: ProfileBrand | null = logo ? null : { id: previous?.id ?? `${PROFILE_BRAND_PREFIX}${randomUUID()}`, name, brandName, closingLine, isDefault };
    const brands = [...others.map((other) => (isDefault ? { ...other, isDefault: false } : other)), ...(entry ? [entry] : [])];
    if (brands.length > MAX_PROFILE_BRANDS) throw new Error("too many brands");
    await tx.workspace.update({
      where: { id: workspace.id },
      data: { businessProfile: profileWithBrands(current.businessProfile, brands) },
    });
    if (!logo) {
      /// Logo 拿掉了：表里那一行必须有 Logo，停用它（不删），两行字改记在生意档案里
      if (existing) await tx.workspaceBrandPackage.update({ where: { id: input.id }, data: { isActive: false, isDefault: false } });
      return { ...entry!, logo: null };
    }
    /// 口号、联系方式、网站、片尾图片表单里不再有：原来存着的不动
    const data = { name, brandName, cta: closingLine, logoAssetId: logo.id, isDefault };
    const row = existing
      ? await tx.workspaceBrandPackage.update({ where: { id: input.id }, data, include: packageInclude })
      : await tx.workspaceBrandPackage.create({ data: { ...data, workspaceId: workspace.id }, include: packageInclude });
    return packageBrand(row);
  });
}

/** 移除一个品牌：有 Logo 的那一行停用（不删），只有两行字的从生意档案里拿掉。已经做好的视频不受影响。 */
export async function removeShopBrand(userId: string, id: string): Promise<void> {
  const workspace = await ownWorkspace(userId);
  if (id.startsWith(PROFILE_BRAND_PREFIX)) {
    const stored = profileBrands(workspace.businessProfile);
    if (!stored.some((entry) => entry.id === id)) throw new Error("brand package not found");
    await db.workspace.update({
      where: { id: workspace.id },
      data: { businessProfile: profileWithBrands(workspace.businessProfile, stored.filter((entry) => entry.id !== id)) },
    });
    return;
  }
  const removed = await db.workspaceBrandPackage.updateMany({
    where: { id, workspaceId: workspace.id, isActive: true, isGlobal: false },
    data: { isActive: false, isDefault: false },
  });
  if (removed.count !== 1) throw new Error("brand package not found");
}
