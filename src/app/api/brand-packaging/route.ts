/**
 * POST /api/brand-packaging — 「➕ 品牌封装」：对一条干净成片可选叠加
 * logo 角标 + 名片尾卡（自动裁掉模型假尾卡后拼接），返回 branded 成片。
 *
 * 产品决策（2026-07-20）：封装是 optional 的、按视频粒度选择；
 * SunnyShutter 走锁死 profile，其他客户传自己的 logo + 联系方式。
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { applyClientBrandPackaging } from "@/lib/video-generation/brand-packaging-service";
import { postProductionPlanSchema } from "@/lib/schemas/unified-input";
import { readBatchPostProductionFromSnapshot } from "@/lib/library/batch-post-production";
import type { PostProductionPlan } from "@/types/video-generation";
import {
  findWorkspaceBrandPackageForUser,
  listShopBrands,
  removeShopBrand,
  saveShopBrand,
} from "@/lib/services/workspace-brand-package-service";
import { canUseGlobalBrandPackages } from "@/lib/brand/global-brand-access";
import {
  fetchMediaBytes,
  isTrustedMediaUrl,
  MediaFetchError,
} from "@/lib/storage/trusted-media-url";
import { douyinKitRenderSchema } from "@/lib/contracts/douyin-publish-kit";
import {
  DouyinKitError,
  loadDouyinKitContext,
  renderDouyinKitAssets,
} from "@/lib/services/douyin-publish-kit-service";
import { isDouyinMatrixAccount } from "@/lib/brand/douyin-matrix-access";
import { assertPaidActionRateLimit } from "@/lib/services/paid-action-rate-limit";
import { rateLimitedResponse } from "@/lib/api-rate-limit";
import { CUSTOMER_ERROR_COPY, type CustomerErrorTextCode } from "@/i18n/error-copy";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";
export const maxDuration = 300;

const requestSchema = z.object({
  /** 干净原片 URL（Blob / 成片库地址）。与 videoJobId / briefId 三选一。 */
  sourceVideoUrl: z.string().url().nullish(),
  /** 批量视频：按 VideoJob 封装并把 brandedVideoUrl 落库。 */
  videoJobId: z.string().min(1).nullish(),
  /** 单条创作：按 VideoBrief 封装并把 brandedVideoUrl 落库。 */
  briefId: z.string().min(1).nullish(),
  brandPackageId: z.string().min(1).nullish(),
  clientProfileId: z.literal("sunnyshutter").nullish(),
  custom: z
    .object({
      brandName: z.string().trim().min(1).max(120),
      logoUrl: z.string().url(),
      phone: z.string().trim().max(40).nullish(),
      addressLines: z.array(z.string().trim().max(160)).max(3).optional(),
      slogan: z.string().trim().max(160).nullish(),
      cta: z.string().trim().max(160).nullish(),
      website: z.string().trim().max(160).nullish(),
    })
    .nullish(),
  includeLogo: z.boolean().optional(),
  includeEndCard: z.boolean().optional(),
  aspectRatio: z.enum(["9:16", "16:9"]).optional(),
});

/// 字数上限由服务层按片尾落款的规则查（看写的是什么字），这里只挡离谱的长度
const brandSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().max(80).nullish(),
  brandName: z.string().trim().min(1).max(120),
  closingLine: z.string().trim().max(160).nullish(),
  logoAssetId: z.string().min(1).nullish(),
  isDefault: z.boolean().optional(),
}).strict();

const removeSchema = z.object({ id: z.string().min(1) }).strict();

/// 原始报错只进日志：里面会有文件路径、合成工具的输出，客户看了也不知道该做什么。
async function customerFailure(code: CustomerErrorTextCode, status: number, reason?: string): Promise<NextResponse> {
  return NextResponse.json({ code, ...(reason ? { reason } : {}), error: CUSTOMER_ERROR_COPY[await getServerLocale()][code] }, { status });
}

/// 品牌服务抛的是内部说法；商家自己能处理的几种换成对应的码，其余按「这边出了问题」说。
/// Logo 的两种毛病另带 reason：品牌页在 Logo 那一格用自己的话说。
const SAVE_FAILURES = new Map<string, { code: CustomerErrorTextCode; reason?: string }>([
  ["owned image logo required", { code: "ASSET_MISSING" }],
  ["brand package not found", { code: "NOT_FOUND" }],
  ["Global brand packages are read-only", { code: "FORBIDDEN" }],
  ["brand text does not fit the end card", { code: "VALIDATION_FAILED" }],
  ["too many brands", { code: "VALIDATION_FAILED" }],
  ["logo unreadable", { code: "FILE_DAMAGED", reason: "LOGO_UNREADABLE" }],
  ["logo animated", { code: "FILE_TYPE_NOT_SUPPORTED", reason: "LOGO_ANIMATED" }],
  ["logo too_large", { code: "FILE_TOO_LARGE", reason: "LOGO_TOO_MANY_PIXELS" }],
]);

async function saveFailure(action: string, error: unknown): Promise<NextResponse> {
  console.error(`[brand-packaging] ${action} failed`, error);
  const known = error instanceof Error ? SAVE_FAILURES.get(error.message) : undefined;
  return customerFailure(known?.code ?? "INTERNAL_ERROR", 400, known?.reason);
}

/// 鉴权一律走 requireAuth（查库复核停用）：裸 getServerSession 只吃 jwt 回调的 5 分钟缓存，
/// 停用账号在别的实例上还能继续写品牌包、跑 ffmpeg 渲染（A4 5.1）。
export async function GET(): Promise<NextResponse> {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const session = auth.session;
  return NextResponse.json({ brands: await listShopBrands(session.user.id) });
}

export async function PUT(request: Request): Promise<NextResponse> {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const parsed = brandSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return customerFailure("VALIDATION_FAILED", 400);
  }
  try {
    const brand = await saveShopBrand({ userId: session.user.id, ...parsed.data });
    /// 存一个会动到别的（谁是新视频用的那个）：整张列表一起给回去
    return NextResponse.json({ brand, brands: await listShopBrands(session.user.id) });
  } catch (error) {
    return saveFailure("save", error);
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const parsed = removeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return customerFailure("VALIDATION_FAILED", 400);
  try {
    await removeShopBrand(auth.session.user.id, parsed.data.id);
    return NextResponse.json({ brands: await listShopBrands(auth.session.user.id) });
  } catch (error) {
    return saveFailure("remove", error);
  }
}

const MAX_SOURCE_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_LOGO_BYTES = 10 * 1024 * 1024;

/// 用户直接给的 URL 已在入口过 isTrustedMediaUrl，且不跟随重定向；
/// 库里由服务端写入的 URL 保持原来的跟随行为。
async function downloadTo(
  dir: string,
  name: string,
  url: string,
  options: { maxBytes: number; userSupplied: boolean },
): Promise<string> {
  const bytes = await fetchMediaBytes(url, {
    maxBytes: options.maxBytes,
    followRedirects: !options.userSupplied,
  });
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
}

/**
 * 抖音发布包的导出素材（封面 + 烧入「AI生成」角标的发布版成片，矩阵账号另加 Aivora 尾卡）。
 * 挂在本路由上是因为只有这个函数打包了 ffmpeg 与中文字体；逻辑全在 douyin-publish-kit-service。
 * 文案命中广告法极限词 → 422，不产出任何素材。客户端中止请求 = 取消，已有素材不动。
 */
async function renderDouyinKit(
  request: Request,
  userId: string,
  input: unknown,
): Promise<NextResponse> {
  const parsed = douyinKitRenderSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_FAILED",
        error: parsed.error.issues[0]?.message ?? "参数不合法",
      },
      { status: 400 },
    );
  }
  const context = await loadDouyinKitContext(userId, parsed.data.orderId);
  if (!context) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", error: "成片不存在、不属于当前账号，或还没有成片" },
      { status: 404 },
    );
  }
  try {
    await assertPaidActionRateLimit({ action: "douyin-kit-render", userId });
    const assets = await renderDouyinKitAssets({
      context,
      copy: parsed.data.copy,
      includeVideo: parsed.data.includeVideo,
      matrixAccount: await isDouyinMatrixAccount(userId),
      signal: request.signal,
    });
    return NextResponse.json({ ok: true, assets });
  } catch (error) {
    const limited = rateLimitedResponse(error);
    if (limited) return limited;
    if (error instanceof DouyinKitError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message, hits: error.hits },
        { status: error.code === "AD_LAW_TERMS" ? 422 : error.code === "CANCELLED" ? 499 : 500 },
      );
    }
    console.error("[brand-packaging] douyin kit failed", error);
    return NextResponse.json(
      { ok: false, code: "RENDER_FAILED", error: "发布素材生成失败，请重试" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const session = auth.session;

  const rawBody: unknown = await request.json().catch(() => null);
  if (rawBody && typeof rawBody === "object" && "douyinKit" in rawBody) {
    return renderDouyinKit(request, session.user.id, (rawBody as { douyinKit: unknown }).douyinKit);
  }

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) return customerFailure("VALIDATION_FAILED", 400);
  const body = parsed.data;
  /// SunnyShutter 锁死 profile 印的是真实客户的电话和地址，与全局品牌包同一个权限。
  if (
    body.clientProfileId === "sunnyshutter" &&
    !(await canUseGlobalBrandPackages(session.user.id))
  ) {
    return customerFailure("FORBIDDEN", 403);
  }
  /// 服务端会去抓这两个 URL：只接受 MEDIA_FETCH_HOST_ALLOWLIST 显式放行的主机（防 SSRF）。
  /// 界面从不传这两个字段，默认名单为空，等于关闭。
  if (body.sourceVideoUrl && !isTrustedMediaUrl(body.sourceVideoUrl)) {
    return customerFailure("VALIDATION_FAILED", 400);
  }
  if (body.custom?.logoUrl && !isTrustedMediaUrl(body.custom.logoUrl)) {
    return customerFailure("VALIDATION_FAILED", 400);
  }
  const selectedPackage = body.brandPackageId
    ? await findWorkspaceBrandPackageForUser(body.brandPackageId, session.user.id)
    : null;
  if (body.brandPackageId && !selectedPackage) return customerFailure("NOT_FOUND", 404);
  /// 没说用哪个品牌
  if (!selectedPackage && !body.clientProfileId && !body.custom) return customerFailure("VALIDATION_FAILED", 400);
  const targetCount = [body.sourceVideoUrl, body.videoJobId, body.briefId].filter(
    Boolean,
  ).length;
  /// 要套的片子三选一：一个没给、给了两个都不行
  if (targetCount !== 1) return customerFailure("VALIDATION_FAILED", 400);

  /// 解析封装对象：videoJobId / briefId 需校验归属并在成功后落库。
  let sourceVideoUrl = body.sourceVideoUrl ?? null;
  let persist: (brandedUrl: string) => Promise<void> = async () => {};
  /// 批次级后期（口播 / BGM / 字幕）随批次走，封装时一并烧录。
  let postProduction: PostProductionPlan | null = null;
  if (body.videoJobId) {
    const job = await db.videoJob.findFirst({
      where: { id: body.videoJobId, batchJob: { userId: session.user.id } },
      select: {
        id: true,
        status: true,
        outputVideoUrl: true,
        templateSnapshot: true,
      },
    });
    if (!job) return customerFailure("NOT_FOUND", 404);
    /// 按钮只摆在做好的片子上：还没有成片 = 页面打开之后情况变了
    if (job.status !== "SUCCEEDED" || !job.outputVideoUrl) return customerFailure("INVALID_STATE", 409);
    sourceVideoUrl = job.outputVideoUrl;
    /// 校验失败按「无后期」处理：批次仍应产出干净成片，不因后期设置损坏而卡死交付。
    const parsedPost = postProductionPlanSchema.safeParse(
      readBatchPostProductionFromSnapshot(job.templateSnapshot),
    );
    postProduction = parsedPost.success ? parsedPost.data : null;
    persist = async (brandedUrl) => {
      await db.videoJob.update({
        where: { id: job.id },
        data: { brandedVideoUrl: brandedUrl, brandedAt: new Date() },
      });
    };
  } else if (body.briefId) {
    const brief = await db.videoBrief.findFirst({
      where: {
        id: body.briefId,
        /// 下架的片不再给它的主人封装出一份新的
        takedownAt: null,
        contentAngle: {
          round: { deliveryOrder: { createdById: session.user.id } },
        },
      },
      select: {
        id: true,
        finalVideoUrl: true,
        finalVideo: { select: { stitchedVideoUrl: true } },
      },
    });
    if (!brief) return customerFailure("NOT_FOUND", 404);
    const cleanUrl = brief.finalVideo?.stitchedVideoUrl ?? brief.finalVideoUrl;
    if (!cleanUrl) return customerFailure("INVALID_STATE", 409);
    sourceVideoUrl = cleanUrl;
    persist = async (brandedUrl) => {
      await db.videoBrief.update({
        where: { id: brief.id },
        data: { brandedVideoUrl: brandedUrl, brandedAt: new Date() },
      });
    };
  }

  let workDir: string | null = null;
  try {
    await assertPaidActionRateLimit({ action: "brand-packaging", userId: session.user.id });
    workDir = mkdtempSync(join(tmpdir(), "brand-pack-"));
    const sourcePath = await downloadTo(workDir, "source.mp4", sourceVideoUrl!, {
      maxBytes: MAX_SOURCE_VIDEO_BYTES,
      userSupplied: Boolean(body.sourceVideoUrl),
    });
    const packageLogoUrl = selectedPackage?.logoAsset.url ?? body.custom?.logoUrl ?? null;
    const logoPath = packageLogoUrl
      ? await downloadTo(workDir, "logo.png", packageLogoUrl, {
          maxBytes: MAX_LOGO_BYTES,
          userSupplied: !selectedPackage,
        })
      : null;
    const selectedSunny = selectedPackage?.clientProfileId === "sunnyshutter";

    const result = await applyClientBrandPackaging({
      sourceVideoPath: sourcePath,
      clientProfileId: selectedSunny ? "sunnyshutter" : (body.clientProfileId ?? null),
      custom: selectedPackage && !selectedSunny
        ? {
            logoPath: logoPath!,
            card: {
              brandName: selectedPackage.brandName,
              slogan: selectedPackage.slogan,
              cta: selectedPackage.cta,
              phone: selectedPackage.contactLines[0] ?? null,
              addressLines: selectedPackage.contactLines.slice(1),
              website: selectedPackage.website,
              endCardStillUrl: selectedPackage.endCardAsset?.url ?? null,
            },
          }
        : body.custom
        ? {
            logoPath: logoPath!,
            card: {
              brandName: body.custom.brandName,
              slogan: body.custom.slogan ?? null,
              cta: body.custom.cta ?? null,
              phone: body.custom.phone ?? null,
              addressLines: body.custom.addressLines ?? [],
              website: body.custom.website ?? null,
            },
          }
        : undefined,
      options: {
        /// 0805 解绑：角标平台停用（显式传 true 才走）；单条 brief 的成片在
        /// 装配期已按用户选择烧好联系方式帧，交付步默认不再叠一张（双尾卡
        /// 是 0721 就踩过的坑）；批量 videoJob 的干净母片仍默认在此处补帧。
        includeLogo: body.includeLogo ?? false,
        includeEndCard: body.includeEndCard ?? !body.briefId,
        aspectRatio: body.aspectRatio ?? "9:16",
        postProduction,
      },
      outputDir: workDir,
      /// 带上成片的编号：客户要求删数据时，旧版本也按文件夹找得到（account-privacy-service.ts 的 fileFolders）
      outputId: `brand-${body.briefId ?? body.videoJobId ?? "link"}-${Date.now().toString(36)}`,
    });

    await persist(result.blobUrl);

    return NextResponse.json({
      brandedUrl: result.blobUrl,
      steps: result.steps,
      warnings: result.warnings,
    });
  } catch (error) {
    const limited = rateLimitedResponse(error);
    if (limited) return limited;
    console.error("[brand-packaging] failed", error);
    return error instanceof MediaFetchError
      ? customerFailure("STORAGE_UNAVAILABLE", 422)
      : customerFailure("INTERNAL_ERROR", 500);
  } finally {
    /// 实例会留着给下一次请求用：不删，几条片就把临时盘占满了
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  }
}
