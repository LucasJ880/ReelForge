import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/exchange/page-header";
import { StatusTick } from "@/components/exchange/status-tick";
import { DouyinPublishKit } from "@/components/library/douyin-publish-kit";
import { DOUYIN_KIT_COPY as copy } from "@/i18n/douyin-kit-copy";
import { getServerLocale } from "@/i18n/server";
import { brandEndCardEntryEnabledFor } from "@/lib/brand/brand-end-card-policy";
import { isDouyinMatrixAccount } from "@/lib/brand/douyin-matrix-access";
import { DOUYIN_PLATFORM, DOUYIN_TITLE_MAX } from "@/lib/contracts/douyin-publish-kit";
import { libraryDisplayTitle } from "@/lib/library/display-title";
import { buildFilmPost } from "@/lib/library/post-text";
import { getUnifiedLibraryItem } from "@/lib/services/unified-library-service";
import { loadShopBrand } from "@/lib/services/workspace-brand-package-service";
import {
  loadDouyinKitContext,
  toKitRegistration,
} from "@/lib/services/douyin-publish-kit-service";
import {
  getActivePlatformPublish,
  PublishRegistrationUnavailableError,
} from "@/lib/services/publish-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${copy.title} · Aivora` };

/**
 * 抖音发布包（成品库 → 成片 → 抖音发布包）：一条已成片的单条视频发抖音要用的全部东西。
 * 左边是原成片，右边三段：标题正文话题 → 导出素材（发布版成片 + 封面）→ 发布登记。
 * 只对本人的成片开放（样片、还没成片的都 404）。矩阵账号判定在这里做完，面板只拿布尔值。
 * 只有中文界面有这一页；别的语言送回成片页，那里有「发布这条片」。
 */
export default async function DouyinPublishKitPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const { id } = await params;
  if (!session?.user?.id) redirect(`/login?from=/app/library/${id}/douyin`);
  const locale = await getServerLocale();
  if (locale !== "zh-CN") redirect(`/app/library/${id}`);
  const context = await loadDouyinKitContext(session.user.id, id);
  if (!context) notFound();
  const matrixAccount = await isDouyinMatrixAccount(session.user.id);
  const endCard = brandEndCardEntryEnabledFor({ matrixAccount });

  /// 迁移没跑（列不存在）时登记停用，文案与素材照常——不让一个缺列把整页打成 500
  let registrationAvailable = true;
  let registration = null;
  try {
    const row = await getActivePlatformPublish(context.briefId, DOUYIN_PLATFORM);
    registration = row ? toKitRegistration(row) : null;
  } catch (err) {
    if (!(err instanceof PublishRegistrationUnavailableError)) throw err;
    registrationAvailable = false;
  }

  /// 从成片页那份发布文案起头：开头那句当标题，其余当正文，话题去掉 #
  const [film, brand] = await Promise.all([getUnifiedLibraryItem(session.user.id, id), loadShopBrand(session.user.id).catch(() => null)]);
  const signature = film?.signoff?.enabled ? { brandName: film.signoff.brandName, cta: film.signoff.cta ?? null } : brand && { brandName: brand.brandName, cta: brand.closingLine };
  const post = film
    ? buildFilmPost({ ...film.speech, brandName: signature?.brandName ?? null, cta: signature?.cta ?? null, productName: film.product?.name ?? null, description: film.description })
    : null;
  const [opening = "", ...rest] = post?.caption.split("\n\n") ?? [];
  const starter = post
    ? {
        title: Array.from(opening).slice(0, DOUYIN_TITLE_MAX).join(""),
        body: rest.join("\n\n"),
        hashtags: post.hashtags.map((tag) => tag.slice(1)).join(" "),
      }
    : null;

  return (
    <div className="x-stack min-w-0">
      <Button render={<Link href={`/app/library/${id}`} />} variant="ghost" size="sm" className="self-start">
        <ArrowLeft aria-hidden />
        {copy.back}
      </Button>
      <PageHeader
        title={copy.title}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusTick entity="publish" state={registration ? "logged" : "unlogged"} locale={locale} />
            <span className="min-w-0 break-words">{libraryDisplayTitle(context.title)}</span>
          </span>
        }
        subtitle={copy.subtitle}
        primaryAction={null}
      />

      <section className="grid min-w-0 gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 justify-center lg:sticky lg:top-6">
          <video
            controls
            playsInline
            preload="metadata"
            poster={context.thumbnailUrl ?? undefined}
            src={context.cleanVideoUrl}
            className="max-h-[46svh] w-auto max-w-full rounded-(--radius-lg) sm:max-h-[60vh]"
          />
        </div>
        <DouyinPublishKit
          orderId={context.orderId}
          locale={locale}
          copy={copy}
          matrixAccount={endCard}
          registration={registration}
          registrationAvailable={registrationAvailable}
          starter={starter}
        />
      </section>
    </div>
  );
}
