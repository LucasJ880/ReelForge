"use client";

import { useRef } from "react";
import { ImagePlus, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldNote } from "@/components/video-generation/create-fields";
import { reveal } from "@/components/ui/reveal";
import { photoCanRetry, photoRoom, type PhotoSlot, type ProductPhotos } from "@/components/video-generation/use-product-photos";
import type { Locale } from "@/i18n/config";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { formatNumber, plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { MAX_PRODUCT_IMAGES, PRODUCT_IMAGES_USED, PRODUCT_PHOTO_ACCEPT } from "@/lib/create/product-photo";
import { cn } from "@/lib/utils";

/** 大按钮差照片时把焦点带到「添加商品图」；照片还在传就滚到这一格 */
export const ADD_PHOTOS_ID = "create-add-photos";
export const PHOTOS_ID = "create-photos";

interface PhotoCopy {
  title: string;
  count: string;
  hint: string;
  /** 放多了：后面几张用不上，如实说 */
  onlyFirst: string;
  addFirst: string;
  addMore: string;
  uploading: string;
  photo: string;
  remove: string;
  removeFile: string;
  retry: string;
  retryAll: string;
  failed: PluralForms;
  othersFine: string;
  leftOut: PluralForms;
  rights: string;
  missing: string;
  pending: string;
}

const ZH: PhotoCopy = {
  title: "商品图",
  count: "{count} / {max} 张",
  hint: "至少一张。正面、侧面、细节各来一张最好；一条视频只放一款商品，混着放 AI 会把它们拼在一起。",
  onlyFirst: "只会用到前 {max} 张。用不上的可以先移除，后面的会往前补。",
  addFirst: "添加商品图",
  addMore: "再加几张",
  uploading: "已传好 {done} / {total} 张",
  photo: "商品图 {n}，共 {total} 张",
  remove: "移除商品图 {n}",
  removeFile: "移除 {name}",
  retry: "重试",
  retryAll: "这几张再试一次",
  failed: { other: "有 {n} 张没传上去。" },
  othersFine: "其余的都在。",
  leftOut: { other: "商品图最多 {max} 张，多出的 {n} 张没有收下。" },
  rights: "只用你有权使用的照片，照片里有人也要得到对方同意。",
  missing: "先加至少一张商品照片：片子里的商品是照着它做的。",
  pending: "照片还在上传，等传完再点一次就行。",
};

const EN: PhotoCopy = {
  title: "Product photos",
  count: "{count} of {max}",
  hint: "Add at least one. Front, side and a close-up work best. One product per video.",
  onlyFirst: "Only the first {max} photos are used. Remove any you don't need and the next ones move up.",
  addFirst: "Add product photos",
  addMore: "Add more",
  uploading: "{done} of {total} photos uploaded",
  photo: "Product photo {n} of {total}",
  remove: "Remove product photo {n}",
  removeFile: "Remove {name}",
  retry: "Try again",
  retryAll: "Try these again",
  failed: { one: "{n} photo didn't upload.", other: "{n} photos didn't upload." },
  othersFine: "The other photos are fine.",
  leftOut: { one: "You can use up to {max} photos. {n} was left out.", other: "You can use up to {max} photos. {n} were left out." },
  rights: "Only use photos you have the right to use. Anyone you can recognize in them must have agreed.",
  missing: "Add at least one photo of your product. Your video is made from it.",
  pending: "Your photos are still uploading. Press the button again when they're done.",
};

const FR: PhotoCopy = {
  title: "Photos du produit",
  count: "{count} sur {max}",
  hint: "Ajoutez-en au moins une. De face, de côté et de près, c'est l'idéal. Un seul produit par vidéo.",
  onlyFirst: "Seules les {max}\u00a0premières photos servent. Retirez celles dont vous n'avez pas besoin, et les suivantes prendront leur place.",
  addFirst: "Ajouter des photos du produit",
  addMore: "En ajouter",
  uploading: "Photos téléversées\u00a0: {done} sur {total}",
  photo: "Photo du produit {n} sur {total}",
  remove: "Retirer la photo du produit {n}",
  removeFile: "Retirer {name}",
  retry: "Réessayer",
  retryAll: "Tout réessayer",
  failed: { one: "{n}\u00a0photo n'a pas été téléversée.", other: "{n}\u00a0photos n'ont pas été téléversées." },
  othersFine: "Les autres sont bien là.",
  leftOut: {
    one: "Vous pouvez utiliser jusqu'à {max}\u00a0photos. {n} a été laissée de côté.",
    other: "Vous pouvez utiliser jusqu'à {max}\u00a0photos. {n} ont été laissées de côté.",
  },
  rights: "N'utilisez que des photos que vous avez le droit d'utiliser, avec l'accord des personnes qu'on y voit.",
  missing: "Ajoutez au moins une photo de votre produit. La vidéo est créée à partir de vos photos.",
  pending: "Vos photos sont encore en cours de téléversement. Appuyez de nouveau quand elles seront prêtes.",
};

const COPY: Record<Locale, PhotoCopy> = { "en-US": EN, "fr-CA": FR, "zh-CN": ZH };

/**
 * 商品照片这一格：每张传好就出现，传的时候看得到进度，坏的那张单独列出来、能单独再试，不影响别的。
 */
export function ProductPhotoField({
  photos,
  locale,
  disabled,
  missing,
}: {
  photos: ProductPhotos;
  locale: Locale;
  disabled: boolean;
  /** 按了大按钮、差的正是照片：还没加 / 还在传 */
  missing: "none" | "pending" | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const copy = COPY[locale];
  const { slots } = photos;
  const failed = slots.filter((slot) => slot.problem);
  const shown = slots.filter((slot) => !slot.problem);
  const fromDevice = shown.filter((slot) => slot.previewUrl);
  const done = fromDevice.filter((slot) => slot.asset).length;
  const full = photoRoom(slots) === 0;
  const retryable = failed.filter(photoCanRetry);
  const noteId = "create-photos-note";

  /// 「去掉」「再试一次」按完自己就没了：焦点交给「加照片」，不掉回页面最上面
  const focusAdd = () => reveal(ADD_PHOTOS_ID, { focus: true, block: "nearest" });
  function remove(key: string) {
    photos.remove(key);
    focusAdd();
  }
  function retry(again: PhotoSlot[]) {
    photos.retry(again.map((slot) => slot.key));
    focusAdd();
  }

  return (
    <div id={PHOTOS_ID} role="group" aria-labelledby="create-photos-title" data-testid="streamlined-product-assets" className="scroll-mt-24 space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="create-photos-title" className="text-meta font-medium text-muted-foreground">{copy.title}</h2>
        <p className="shrink-0 text-meta tabular-nums text-tertiary">
          {interpolate(copy.count, { count: shown.length, max: MAX_PRODUCT_IMAGES })}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={PRODUCT_PHOTO_ACCEPT}
        multiple
        disabled={disabled || full}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          photos.add(files);
        }}
      />
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(6rem,1fr))]">
        {shown.map((slot, index) => (
          <PhotoTile
            key={slot.key}
            slot={slot}
            locale={locale}
            label={interpolate(copy.photo, { n: index + 1, total: shown.length })}
            removeLabel={interpolate(copy.remove, { n: index + 1 })}
            disabled={disabled}
            onRemove={() => remove(slot.key)}
          />
        ))}
        {full ? null : (
          <li className={shown.length === 0 ? "col-span-full" : undefined}>
            <button
              type="button"
              id={ADD_PHOTOS_ID}
              disabled={disabled}
              aria-describedby={noteId}
              onClick={() => inputRef.current?.click()}
              className={cn(
                "flex w-full flex-col items-center justify-center gap-1.5 rounded-(--radius-md) border border-dashed px-2 text-center text-meta font-medium text-muted-foreground transition-colors duration-fast ease-out hover:border-(--accent-line) hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                shown.length === 0 ? "h-24 text-body" : "aspect-square",
                missing === "none" ? "border-danger" : "border-border-strong",
              )}
            >
              <ImagePlus className="size-5" aria-hidden />
              {shown.length === 0 ? copy.addFirst : copy.addMore}
            </button>
          </li>
        )}
      </ul>

      {/* 进度念出来，也看得见 */}
      <p role="status" className={cn("text-meta tabular-nums text-accent", !photos.uploading && "sr-only")}>
        {photos.uploading ? interpolate(copy.uploading, { done, total: fromDevice.length }) : ""}
      </p>

      {failed.length > 0 ? (
        <div className="space-y-2 rounded-(--radius-md) border border-danger bg-danger-soft px-3 py-2" role="alert" data-testid="photo-upload-failures">
          <p className="text-meta font-medium text-danger">
            {plural(locale, failed.length, copy.failed)}
            {shown.length > 0 ? ` ${copy.othersFine}` : ""}
          </p>
          <ul className="divide-y divide-border">
            {failed.map((slot) => (
              <li key={slot.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-meta">
                <p className="min-w-0 flex-1 basis-48">
                  <span className="block truncate font-medium text-foreground">{slot.fileName}</span>
                  <span className="block text-pretty text-muted-foreground">{CUSTOMER_ERROR_COPY[locale][slot.problem!]}</span>
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  {photoCanRetry(slot) ? (
                    <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => retry([slot])}>
                      <RefreshCw aria-hidden />
                      {copy.retry}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    aria-label={interpolate(copy.removeFile, { name: slot.fileName })}
                    onClick={() => remove(slot.key)}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {retryable.length > 1 ? (
            <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => retry(retryable)}>
              <RefreshCw aria-hidden />
              {copy.retryAll}
            </Button>
          ) : null}
        </div>
      ) : null}
      {photos.leftOut > 0 ? (
        <p role="status" className="text-meta text-gold">{interpolate(plural(locale, photos.leftOut, copy.leftOut), { max: MAX_PRODUCT_IMAGES })}</p>
      ) : null}

      {missing ? (
        <FieldNote id={noteId} tone="error">{missing === "none" ? copy.missing : copy.pending}</FieldNote>
      ) : shown.length > PRODUCT_IMAGES_USED ? (
        <FieldNote id={noteId} tone="warning">{interpolate(copy.onlyFirst, { max: PRODUCT_IMAGES_USED })}</FieldNote>
      ) : (
        <FieldNote id={noteId}>{copy.hint}</FieldNote>
      )}
      <p className="text-pretty text-meta text-tertiary">{copy.rights}</p>
    </div>
  );
}

function PhotoTile({
  slot,
  locale,
  label,
  removeLabel,
  disabled,
  onRemove,
}: {
  slot: PhotoSlot;
  locale: Locale;
  label: string;
  removeLabel: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const uploading = slot.asset === null;
  return (
    <li className="relative aspect-square overflow-hidden rounded-(--radius-md) border border-border bg-sunken">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={slot.previewUrl ?? slot.asset?.url}
        alt={label}
        loading="lazy"
        className={cn("size-full object-cover", uploading && "opacity-40")}
      />
      {uploading ? (
        <span
          role="progressbar"
          aria-label={label}
          aria-valuenow={slot.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-foreground"
        >
          <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
          <span className="text-meta tabular-nums">{formatNumber(locale, slot.progress / 100, { style: "percent" })}</span>
        </span>
      ) : null}
      {/* 手指按得准的是整个 44px，看得见的只有里面那一小块 */}
      {disabled ? null : (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="absolute right-0 top-0 flex size-11 items-start justify-end p-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex size-6 items-center justify-center rounded-(--radius-sm) bg-overlay text-foreground">
            <X className="size-3.5" aria-hidden />
          </span>
        </button>
      )}
    </li>
  );
}
