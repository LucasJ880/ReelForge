"use client";

import type { ComponentProps, ReactNode } from "react";
import { CreateChoices } from "@/components/video-generation/create-choices";
import { DescriptionField } from "@/components/video-generation/description-field";
import { ProductPhotoField } from "@/components/video-generation/product-photo-field";
import { ProductRow, type ProductShortcut } from "@/components/video-generation/product-row";
import { StyleRow } from "@/components/video-generation/style-row";
import type { useCreateForm } from "@/components/video-generation/use-create-form";
import { WriteBar, WriteNote } from "@/components/video-generation/write-bar";
import type { Locale } from "@/i18n/config";
import type { MissingItem } from "@/lib/create/next-step";
import { cn } from "@/lib/utils";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

/**
 * 第一步：照片和描述。窄屏一栏，从上到下就是要做的顺序，按钮够不着时贴着屏幕底；
 * 宽屏（约 1180px 起）两栏：左边放照片，右边写描述、定规格和风格，按钮在右栏最后，一屏看全。
 * 写脚本的那一两分钟里表单还看得见，只是退后一步。
 */
export function StepForm({
  form,
  spokenLanguage,
  locale,
  locked,
  drafting,
  missing,
  products,
  dragOver,
  notes,
  aboveBar,
  bar,
  onDraft,
}: {
  form: ReturnType<typeof useCreateForm>;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  /** 正在写脚本：表单先不能改 */
  locked: boolean;
  drafting: boolean;
  /** 按了按钮、还差的那一项 */
  missing: MissingItem | null;
  products: readonly ProductShortcut[];
  /** 正拖着文件在页面上：放照片的地方亮起来 */
  dragOver: boolean;
  /** 表单上面的几句话：带来了什么、有脚本在等、刚清空了 */
  notes: ReactNode;
  /** 按钮上面：刚才没成的那句话 */
  aboveBar: ReactNode;
  bar: Omit<ComponentProps<typeof WriteBar>, "locale">;
  onDraft: () => void;
}) {
  const stepBack = cn("transition-opacity duration-base motion-reduce:transition-none", locked && "opacity-80");
  return (
    <div className="max-w-[44rem] space-y-8 pair:max-w-none pair:space-y-6" data-testid="create-form">
      <div className="space-y-2 text-pretty text-meta text-muted-foreground empty:hidden">{notes}</div>
      {form.empty && products.length > 0 ? <ProductRow products={products} locale={locale} /> : null}
      <div aria-busy={locked} className="grid gap-8 pair:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] pair:items-start pair:gap-14">
        <div className={stepBack}>
          <ProductPhotoField photos={form.photos} locale={locale} disabled={locked} missing={missing === "photos"} lostPhotos={form.lostPhotos} dragOver={dragOver} />
        </div>
        {/* 窄屏上这一栏自己不成盒子：贴底的那一条才能跟着整张表单走，不然一打开它就被压在底部导航下面 */}
        <div className="contents pair:block pair:space-y-6">
          <div className={cn("space-y-8 pair:space-y-6", stepBack)}>
            <DescriptionField
          value={form.prompt}
          options={form.options}
          spokenLanguage={spokenLanguage}
          locale={locale}
          locked={locked}
          drafting={drafting}
          rewritten={form.rewritten}
          missing={missing === "description"}
          onChange={form.write}
          onChoose={form.choose}
          onDraft={onDraft}
          onSubmit={bar.onWrite}
          onPutBack={form.putOwnWordsBack}
        />
            <CreateChoices options={form.options} spokenLanguage={spokenLanguage} locale={locale} disabled={locked} onChange={form.choose} />
            <StyleRow options={form.options} locale={locale} disabled={locked} onChange={form.choose} />
          </div>
          <div className="space-y-2 empty:hidden">{aboveBar}</div>
          {/* 手机上按钮在一屏以外时贴在底部导航上面，顶上一条细线；本来就看得见、或者窗口太矮时它就在原地 */}
          <div
            className={cn(
              "bottom-(--shell-tabs) z-10 -mx-(--space-4) border-t border-border bg-background px-(--space-4) py-3 sm:mx-0 sm:px-0 squat:static",
              /// 手机上放了照片才贴底：空表单时它会盖住放照片的地方
              form.photos.slots.length > 0 ? "sticky" : "desk:sticky",
            )}
          >
            <WriteBar {...bar} locale={locale} />
          </div>
          {bar.state.kind === "writing" || bar.scripts?.none ? null : <WriteNote usedUp={bar.usedUp} locale={locale} className="desk:hidden" />}
        </div>
      </div>
    </div>
  );
}
