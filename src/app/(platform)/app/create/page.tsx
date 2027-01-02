import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { FinishingBrand } from "@/components/finishing/finishing-value";
import { CreateStudio } from "@/components/video-generation/create-studio";
import type { UsedUp } from "@/components/video-generation/create-notices";
import { getCapabilities } from "@/lib/services/capability-status-service";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { db } from "@/lib/db";
import { loadCreateRetryPrefill } from "@/lib/services/create-retry-prefill-service";
import { productProfilePrompt } from "@/lib/contracts/product-profile";
import { parseBusinessProfile } from "@/lib/services/onboarding-service";
import { loadCreateShortcutsOrNone, loadProductProfilePrefill } from "@/lib/services/product-profile-service";
import { DEFAULT_CREATE_OPTIONS, knownSpokenLanguage, type CreateOptions } from "@/lib/create/create-draft";
import { productPhotoAsset, type StoredPhoto } from "@/lib/create/product-photo";
import { SIZE_LANGUAGE, stripProductSize } from "@/lib/create/product-size";
import { detectHookAngle, HOOK_ANGLE_IDS, stripHookAngle } from "@/lib/create/hook-angles";
import { libraryHeadline } from "@/lib/library/display-title";
import { MediaAssetNotFoundError, MediaAssetTypeError, resolveOwnedImageAssets } from "@/lib/services/media-asset-service";
import { readMachineVideoTaskPrefill } from "@/lib/services/machine-video-task-service";
import { countFinished, loadVideoQuota } from "@/lib/services/exchange-readings";
import type { Locale } from "@/i18n/config";
import { getServerLocale } from "@/i18n/server";
import { listShopBrands } from "@/lib/services/workspace-brand-package-service";
import { directorStyle } from "@/lib/video-generation/director-line-policy";
import { guessSpokenLanguage } from "@/lib/video-generation/spoken-language";
import { isQuotaExemptSession } from "@/lib/services/quota-service";
import { readStoryboardRoundsLeft } from "@/lib/video-generation/storyboard-limits";
import { listPendingStoryboardsForUser } from "@/lib/video-generation/storyboard-service";
import { workspaceNavTitle } from "@/components/exchange/page-header";

/// 等着的脚本数到这么多为止（页面上只叫得出一份的名字，多了就给一条去成品库的链接）
const WAITING_COUNTED = 50;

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
    retry?: string;
    /// 换个开头再做一条（成片详情页带过来）：只和 retry 一起生效
    hook?: string;
    /// 换一种语言再做一条（成片详情页「做一条法语版」）：台词语言 en-CA / fr-CA / zh-CN，只和 retry 一起生效
    lang?: string;
    /// `go=1`（和 retry 一起：到了就自己开始写脚本，只一次）不在这里读：页面看的是打开那一刻地址里还有没有它（lib/create/arrival.ts）
    machineTask?: string;
    /// 拍这件存好的商品（商品页 / 创作页「从一件商品开始」带过来）：带入它的照片、名字、卖点和尺寸
    product?: string;
    /// 接着做一份脚本：它的 id；1 = 最近没走完的那一份。脚本开着的时候一直留在地址里
    resume?: string;
  }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?from=/app/create");
  const userId = session.user.id;
  const [{ styleTemplate, prompt, retry, hook, lang, machineTask, product, resume }, locale] = await Promise.all([
    searchParams,
    getServerLocale(),
  ]);
  const [shopBrands, quota, capabilities, finishedCount, waiting, workspace] = await Promise.all([
    listShopBrands(userId),
    /// 读失败不吞成空数据（RF-012）：交给本路由的 error.tsx
    loadVideoQuota(userId),
    /// C4：能力状态（纯 DTO）交给客户端——写不了脚本时页面据此如实说明。永不抛出。
    getCapabilities(),
    countFinished(userId).catch(() => 0),
    /// 还没开拍的脚本：空白页上提一句
    listPendingStoryboardsForUser(userId, WAITING_COUNTED),
    db.workspace.findUnique({ where: { ownerId: userId }, select: { name: true, businessProfile: true } }),
  ]);
  if (resume === "1") redirect(waiting[0] ? `/app/create?resume=${encodeURIComponent(waiting[0].id)}` : "/app/create");

  /// 成品库「再做一条」：按属主读回原订单的商品照片、描述和设置（别人的订单当作不存在）。
  const retryPrefill = retry ? await loadCreateRetryPrefill(retry, userId) : null;
  /// 商品档案：按属主读（别人的、归档的当作不存在）。和「再做一条」同时带时以再做一条为准。
  const productPrefill = product && !retryPrefill ? await loadProductProfilePrefill(userId, product) : null;
  const machinePrefill =
    machineTask && !retryPrefill && !productPrefill ? await readMachineVideoTaskPrefill(userId, machineTask) : null;
  const blank = !retryPrefill && !machinePrefill && !productPrefill;
  /// 「从一件商品开始」：只在空白页上用得着。存好的商品在前，不够四格再用最近拍过、还没存的补上；同一张照片只出现一次
  const shortcuts = blank && !resume ? await loadCreateShortcutsOrNone(userId) : [];
  const products = shortcuts
    .filter((shortcut, index) => shortcuts.findIndex((other) => other.thumbnailUrl === shortcut.thumbnailUrl) === index)
    .map((shortcut) => ({
      id: `${shortcut.kind}:${shortcut.id}`,
      href: shortcut.kind === "product"
        ? `/app/create?product=${encodeURIComponent(shortcut.id)}`
        : `/app/create?retry=${encodeURIComponent(shortcut.id)}`,
      /// 商品用它的名字；拍过的一单用当时描述的第一句（去掉我们补的「开头方向」和「尺寸」那两行）
      title: shortcut.kind === "product" ? shortcut.title : libraryHeadline(stripProductSize(stripHookAngle(shortcut.title))),
      thumbnailUrl: absoluteAssetUrl(shortcut.thumbnailUrl),
    }));

  const photos =
    retryPrefill?.productAssets
    ?? productPrefill?.productAssets
    ?? (machinePrefill ? await loadMachineTaskPhotos(userId, machinePrefill.assetIds) : []);
  const profile = parseBusinessProfile(workspace?.businessProfile);
  const described =
    retryPrefill?.prompt
    || (productPrefill ? productPrompt(productPrefill, locale) : "")
    || machinePrefill?.prompt
    || prompt
    /// 第一条视频：注册时写的那句「卖什么」先放进描述里
    || (finishedCount === 0 && waiting.length === 0 ? profile.oneLiner : null)
    || "";
  /// Logo 和落款只认商家自己存的品牌（新视频用的那个在前），不拿 Aivora 备好的：
  /// 10-28 的「保温杯配窗帘厂 Logo」就是别人的品牌被默认带上了
  const brands: FinishingBrand[] = shopBrands.map((entry) => ({
    id: entry.id,
    name: entry.name,
    brandName: entry.brandName,
    cta: entry.closingLine ?? "",
    logoUrl: entry.logo?.url ?? null,
    logoAssetId: entry.logo?.assetId ?? null,
    isDefault: entry.isDefault,
  }));
  const ownBrand = brands[0] ?? null;
  /// 点名要换的语言盖过那条片原来的。旧脚本和口播稿本来就不带过来：那是上一种语言的话
  const newLanguage = retryPrefill ? knownSpokenLanguage(lang) : null;
  const options: CreateOptions = {
    ...DEFAULT_CREATE_OPTIONS,
    /// 60 秒已经下线：以前的 60 秒片再做一条，按 30 秒来
    durationSec: (retryPrefill?.durationSec ?? machinePrefill?.durationSec ?? 15) === 15 ? 15 : 30,
    aspectRatio: retryPrefill?.aspectRatio ?? machinePrefill?.aspectRatio ?? "9:16",
    styleTemplateId: directorStyle(styleTemplate)?.id ?? retryPrefill?.styleTemplateId ?? null,
    spokenLanguage: newLanguage ?? retryPrefill?.spokenLanguage ?? machinePrefill?.spokenLanguage ?? null,
    /// 换个开头再做一条；没点名要的，认出旧描述末尾带着的那句「开头怎么拍」。都放进单独那一格，描述里只留商家自己的话
    openingAngle: (retryPrefill && HOOK_ANGLE_IDS.find((id) => id === hook)) || detectHookAngle(described),
    voiceoverScript: newLanguage ? "" : retryPrefill?.voiceoverScript ?? machinePrefill?.voiceoverScript ?? "",
    /// 存过品牌的店，新片一开始就带片尾落款；右上角 Logo 等他自己开
    signoffEnabled: ownBrand !== null,
    signoffBrand: ownBrand?.brandName ?? "",
    signoffCta: ownBrand?.cta ?? "",
    /// 照着一条成片再做：它画面上加的那几样原样带来
    ...retryPrefill?.finishing,
    /// 换了语言就是发到别处去的另一条：抖音的版式、那边要求的「AI 生成」小字都不跟过去
    ...(newLanguage ? { platform: null, aiLabel: false } : null),
  };
  const origin = resume
    ? `resume:${resume}`
    : retryPrefill
      ? `retry:${retryPrefill.orderId}:${hook ?? ""}${newLanguage ? `:${newLanguage}` : ""}`
      : productPrefill
        ? `product:${productPrefill.id}`
        : machinePrefill
          ? `machine:${machineTask}`
          : styleTemplate || prompt
            ? `start:${styleTemplate ?? ""}:${(prompt ?? "").slice(0, 80)}`
            : "blank";
  /// 内部账号不限量：什么都不说
  const scripts = isQuotaExemptSession(session) ? null : await readStoryboardRoundsLeft(userId);
  const usedUpKind = quota.limit > 0 && quota.used >= quota.limit ? "videos" : quota.filmingUsedUp ? "filming" : scripts?.left === 0 ? "scripts" : null;
  const today = new Date();
  const usedUp: UsedUp | null = usedUpKind && {
    kind: usedUpKind,
    limit: usedUpKind === "scripts" ? scripts!.limit : quota.limit,
    newOn: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)).toISOString(),
  };
  return (
    <div data-route-state="ready">
      <CreateStudio
        /// 只换查询参数时 Next 不会重建页面：换一个入口就是一张新表单，不然点了商品卡什么都不变
        key={origin}
        userId={userId}
        origin={origin}
        initial={{
          prompt: resume ? "" : stripHookAngle(described),
          photos: resume ? [] : photos.map((photo, index) => productPhotoAsset({ ...photo, url: absoluteAssetUrl(photo.url) }, index)),
          options,
        }}
        loadedFrom={resume ? null : productPrefill ? { kind: "product", name: productPrefill.name } : retryPrefill ? { kind: "film", newLanguage: newLanguage !== null } : null}
        /// 任务已经有一份脚本：直接接着做那一份，不另写
        machineTaskId={machinePrefill && !machinePrefill.storyboardRunId ? machineTask! : null}
        resumeRunId={machinePrefill?.storyboardRunId ?? resume ?? null}
        products={products}
        waitingCount={waiting.filter((entry) => entry.id !== resume).length}
        scripts={scripts}
        waitingScripts={waiting.filter((entry) => entry.id !== resume).slice(0, 1).map((entry) => ({ id: entry.id, title: libraryHeadline(stripProductSize(stripHookAngle(entry.prompt))) }))}
        brands={brands}
        shopName={workspace?.name ?? ""}
        capabilities={capabilities}
        usage={quota.limit > 0 ? { used: quota.used, limit: quota.limit } : null}
        usedUp={usedUp}
        /// 「联系我们」的邮箱：服务端取值、以 props 传下去（客户端不读环境变量；审计 A7）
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
