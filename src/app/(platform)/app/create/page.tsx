import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { StudioReadings } from "@/components/video-generation/create-extras";
import { StreamlinedVideoStudio } from "@/components/video-generation/streamlined-video-studio";
import { getCapabilities } from "@/lib/services/capability-status-service";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { loadCreateRetryPrefill } from "@/lib/services/create-retry-prefill-service";
import { productProfilePrompt } from "@/lib/contracts/product-profile";
import { loadCreateShortcutsOrNone, loadProductProfilePrefill } from "@/lib/services/product-profile-service";
import { DEFAULT_CREATE_OPTIONS, knownSpokenLanguage, type CreateOptions } from "@/lib/create/create-draft";
import { productPhotoAsset, type StoredPhoto } from "@/lib/create/product-photo";
import { SIZE_LANGUAGE, stripProductSize } from "@/lib/create/product-size";
import { detectHookAngle, HOOK_ANGLE_IDS, stripHookAngle } from "@/lib/create/hook-angles";
import { MediaAssetNotFoundError, MediaAssetTypeError, resolveOwnedImageAssets } from "@/lib/services/media-asset-service";
import { readMachineVideoTaskPrefill } from "@/lib/services/machine-video-task-service";
import { countFinished, loadExchangeReadings, loadProductionCounts, loadVideoQuota } from "@/lib/services/exchange-readings";
import type { Locale } from "@/i18n/config";
import { getServerLocale } from "@/i18n/server";
import { listWorkspaceBrandPackagesForUser } from "@/lib/services/workspace-brand-package-service";
import { DIRECTOR_DESCRIPTION_MAX, directorStyle } from "@/lib/video-generation/director-line-policy";
import { guessSpokenLanguage } from "@/lib/video-generation/spoken-language";
import { workspaceNavTitle } from "@/components/exchange/workspace-page";

/** 浏览器标签页的标题：跟导航名走（之前每一页都是同一句英文站名，开几个标签分不清） */
export async function generateMetadata() {
  return { title: `${workspaceNavTitle("create", await getServerLocale())} · Aivora` };
}

export default async function PlatformCreatePage({
  searchParams,
}: {
  searchParams: Promise<{
    styleTemplate?: string;
    prompt?: string;
    guide?: string;
    retry?: string;
    /// 换个开头再做一条（成片详情页带过来）：只和 retry 一起生效
    hook?: string;
    /// 换一种语言再做一条（成片详情页「做一条法语版」）：台词语言 en-CA / fr-CA / zh-CN，只和 retry 一起生效
    lang?: string;
    machineTask?: string;
    /// 拍这件存好的商品（商品页 / 创作页「接着拍」带过来）：带入它的商品图、名字、卖点和尺寸
    product?: string;
    /// 成品库「回创作页继续」带过来：1 = 最近没走完的那一轮，其余 = 那一轮的 id（失败的那一轮也直接带回来）
    resume?: string;
  }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/create");
  const userId = session.user.id;
  const [{ styleTemplate, prompt, guide, retry, hook, lang, machineTask, product, resume }, locale] = await Promise.all([
    searchParams,
    getServerLocale(),
  ]);
  const [brandPackages, readings, capabilities, finishedCount] = await Promise.all([
    listWorkspaceBrandPackagesForUser(userId),
    loadCreateReadings(userId),
    /// C4：能力状态（纯 DTO）交给客户端——写不了脚本时页面据此如实说明。永不抛出。
    getCapabilities(),
    /// 出过成片的账号不再被当成新人（只看本地记号时，换台电脑就又介绍一次）
    countFinished(userId).catch(() => 0),
  ]);
  /// 成品库「重新生成」：按属主读回原订单的产品照片与创作方向（别人的订单当作不存在）。
  const retryPrefill = retry ? await loadCreateRetryPrefill(retry, userId) : null;
  /// 商品档案：按属主读（别人的、归档的当作不存在）。和「重新生成」同时带时以重新生成为准。
  const productPrefill = product && !retryPrefill ? await loadProductProfilePrefill(userId, product) : null;
  const machinePrefill =
    machineTask && !retryPrefill && !productPrefill ? await readMachineVideoTaskPrefill(userId, machineTask) : null;
  /// 「接着拍这些商品」：只在空白创作页上用得着（带着预填进来的不查）；读不到由服务层记日志、当作没有，不拦创作
  /// 存好的商品在前，不够四格再用最近拍过、还没存的补上。
  const recentSources = retryPrefill || machinePrefill || productPrefill
    ? []
    : (await loadCreateShortcutsOrNone(userId)).map((shortcut) => ({
        id: `${shortcut.kind}:${shortcut.id}`,
        href: shortcut.kind === "product"
          ? `/app/create?product=${encodeURIComponent(shortcut.id)}`
          : `/app/create?retry=${encodeURIComponent(shortcut.id)}`,
        /// 商品用它的名字；拍过的一单用当时描述的第一行（去掉我们补的「开头方向」和「尺寸」那两行），放不下由卡片去省略
        title: shortcut.kind === "product"
          ? shortcut.title
          : Array.from(stripProductSize(stripHookAngle(shortcut.title)).split("\n")[0] ?? "").slice(0, 120).join(""),
        thumbnailUrl: absoluteAssetUrl(shortcut.thumbnailUrl),
        imageCount: shortcut.imageCount,
      }));

  const photos =
    retryPrefill?.productAssets
    ?? productPrefill?.productAssets
    ?? (machinePrefill ? await loadMachineTaskPhotos(userId, machinePrefill.assetIds) : []);
  const described = (
    retryPrefill?.prompt
    || (productPrefill ? productPrompt(productPrefill, locale) : "")
    || machinePrefill?.prompt
    || prompt
    || ""
  ).slice(0, DIRECTOR_DESCRIPTION_MAX);
  /// Logo 和落款预填只认商家自己工作区的品牌包（默认的那个优先），不拿全局包：
  /// 10-28 的「保温杯配窗帘厂 Logo」就是别人的品牌被默认带上了
  const ownBrands = brandPackages.filter((entry) => entry.scope === "workspace");
  const ownBrand = ownBrands.find((entry) => entry.isDefault) ?? ownBrands[0] ?? null;
  /// 点名要换的语言盖过那条片原来的。旧脚本和口播稿本来就不带过来：那是上一种语言的话
  const newLanguage = retryPrefill ? knownSpokenLanguage(lang) : null;
  const options: CreateOptions = {
    ...DEFAULT_CREATE_OPTIONS,
    /// 60 秒已经下线：以前的 60 秒片再做一条，按 30 秒来
    durationSec: (retryPrefill?.durationSec ?? machinePrefill?.durationSec ?? 15) === 15 ? 15 : 30,
    aspectRatio: retryPrefill?.aspectRatio ?? machinePrefill?.aspectRatio ?? "9:16",
    styleTemplateId: directorStyle(styleTemplate)?.id ?? null,
    spokenLanguage: newLanguage ?? retryPrefill?.spokenLanguage ?? machinePrefill?.spokenLanguage ?? null,
    /// 换个开头再做一条；没点名要的，认出旧描述末尾带着的那句「开头怎么拍」。都放进单独那一格，描述里只留商家自己的话
    openingAngle: (retryPrefill && HOOK_ANGLE_IDS.find((id) => id === hook)) || detectHookAngle(described),
    voiceoverScript: machinePrefill?.voiceoverScript ?? "",
    signoffBrand: ownBrand?.brandName ?? "",
    signoffCta: ownBrand?.cta ?? "",
  };
  const origin = retryPrefill
    ? `retry:${retryPrefill.orderId}:${hook ?? ""}${newLanguage ? `:${newLanguage}` : ""}`
    : productPrefill
      ? `product:${productPrefill.id}`
      : machinePrefill
        ? `machine:${machineTask}`
        : styleTemplate || prompt
          ? `start:${styleTemplate ?? ""}:${(prompt ?? "").slice(0, 80)}`
          : "blank";
  return (
    <div data-route-state="ready">
      <StreamlinedVideoStudio
        /// 只换查询参数时 Next 不会重建页面：换一个入口就是一张新表单，不然点了商品卡什么都不变
        key={origin}
        userId={userId}
        origin={origin}
        initial={{
          prompt: stripHookAngle(described),
          photos: photos.map((photo, index) => productPhotoAsset({ ...photo, url: absoluteAssetUrl(photo.url) }, index)),
          options,
        }}
        loadedFrom={productPrefill ? { kind: "product", name: productPrefill.name } : retryPrefill ? { kind: "film", newLanguage: newLanguage !== null } : null}
        /// 任务已经有一轮故事板：直接接着做那一轮，不另写一份
        machineTaskId={machinePrefill && !machinePrefill.storyboardRunId ? machineTask! : null}
        resume={machinePrefill?.storyboardRunId ?? (resume === "1" ? "latest" : resume || null)}
        recentSources={recentSources}
        brandPackages={brandPackages}
        logoUrl={ownBrand?.logoAsset?.url ?? null}
        forceOnboarding={guide === "open"}
        returningUser={finishedCount > 0}
        capabilities={capabilities}
        readings={readings}
        /// 额度用完时「联系我们」的邮箱：服务端取值、以 props 传下去（客户端不读环境变量；审计 A7）
        contactEmail={contactEmail()}
      />
    </div>
  );
}

/** 存好的商品接成一段描述。尺寸那一行和页面上手填的一样，用台词的语言写：先按商品的字猜，猜不出就按界面语言。 */
function productPrompt(product: Parameters<typeof productProfilePrompt>[0], locale: Locale): string {
  const spoken = guessSpokenLanguage(`${product.name} ${product.sellingPoints}`, locale);
  return productProfilePrompt(product, SIZE_LANGUAGE[spoken]);
}

/**
 * 行情头读数：与壳层、大屏同一口径（exchange-readings 的 DB 计数，只数本人数据、不含样片）；
 * 额度格读本月真实用量（UserUsagePeriod）对生效上限——试用账号是 3 条，不是套餐表里的 30。
 * 只把纯数字交给客户端组件（client bundle 铁律）。读失败不吞成空数据（RF-012）：交给本路由的 error.tsx。
 */
async function loadCreateReadings(userId: string): Promise<StudioReadings> {
  const [activity, production, quota] = await Promise.all([
    loadExchangeReadings(userId),
    loadProductionCounts(userId),
    loadVideoQuota(userId),
  ]);
  return {
    generating: production.generating,
    filled24h: activity.filled24h,
    quotaUsed: quota.used,
    quotaLimit: quota.limit,
    filmingUsedUp: quota.filmingUsedUp,
    successRate7d: activity.successRate7d,
  };
}

/** 机器任务带来的商品图；有一张找不到了就都不带，页面照常打开，让商家自己补。读库失败不算「找不到」，照常抛给 error.tsx。 */
async function loadMachineTaskPhotos(userId: string, assetIds: string[]): Promise<StoredPhoto[]> {
  try {
    return await resolveOwnedImageAssets({ userId, assetIds });
  } catch (error) {
    if (error instanceof MediaAssetNotFoundError || error instanceof MediaAssetTypeError) return [];
    throw error;
  }
}

function absoluteAssetUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = process.env.NEXT_PUBLIC_APP_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000");
  return new URL(url, base).toString();
}
