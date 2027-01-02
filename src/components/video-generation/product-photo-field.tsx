"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { ImagePlus, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reveal } from "@/components/ui/reveal";
import { StoredPicture } from "@/components/ui/stored-picture";
import { photoCanRetry, photoRoom, type PhotoNews, type PhotoSlot, type ProductPhotos } from "@/components/video-generation/use-product-photos";
import type { Locale } from "@/i18n/config";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { formatNumber, plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { PRODUCT_IMAGES_USED, PRODUCT_PHOTO_ACCEPT, type PhotoProblem } from "@/lib/create/product-photo";
import { MAX_UPLOAD_BYTES } from "@/lib/upload/upload-policy";
import { cn } from "@/lib/utils";

/** 大按钮差照片时把焦点带到「添加商品照片」；照片还在传就滚到这一格 */
export const ADD_PHOTOS_ID = "create-add-photos";
export const PHOTOS_ID = "create-photos";

interface PhotoCopy {
  title: string;
  add: string;
  addHint: string;
  /** 只在电脑上说 */
  dropHint: string;
  addMore: string;
  count: string;
  onlyFirst: string;
  sending: string;
  slow: string;
  offline: string;
  photo: string;
  remove: string;
  removeFile: string;
  retry: string;
  small: string;
  dark: string;
  leftOut: PluralForms;
  lost: PluralForms;
  missing: string;
  use: string;
  privacy: string;
  added: PluralForms;
  removed: string;
  /** 这几种有自己的说法；别的用全站那一套 */
  problems: Partial<Record<PhotoProblem, string>>;
}

const COPY: Record<Locale, PhotoCopy> = {
  "en-US": {
    title: "Product photos",
    add: "Add product photos",
    addHint: "Up to {max}. Front, side and a close-up work best. One product per video.",
    dropHint: " Drop them anywhere on this page, or paste.",
    addMore: "Add more",
    count: "{count} of {max}",
    onlyFirst: "The first {max} photos are used.",
    sending: "{done} of {total} photos in",
    slow: "Still trying to send photo {n}. Check your connection.",
    offline: "You’re offline. Your photos will keep uploading once you’re back online.",
    photo: "Product photo {n} of {total}",
    remove: "Remove product photo {n}",
    removeFile: "Remove {name}",
    retry: "Try again",
    small: "Photo {n} is small ({px} px). A sharper photo gives a better video.",
    dark: "Photo {n} is very dark. A brighter photo gives a better video.",
    leftOut: { one: "{max} photos are used, so {n} was left out.", other: "{max} photos are used, so {n} were left out." },
    lost: { one: "{n} photo hadn’t finished uploading. Add it again.", other: "{n} photos hadn’t finished uploading. Add them again." },
    missing: "Add at least one photo of your product. Your video is made from it.",
    use: "Your photos are only used to make your videos. Use photos you have the right to use.",
    privacy: "How we handle them",
    added: { one: "{n} photo added.", other: "{n} photos added." },
    removed: "Photo removed. {count} of {max}.",
    problems: {
      FILE_EMPTY: "This file is empty, so it probably didn’t download completely. Choose it again or pick another photo.",
      FILE_TOO_LARGE: "This file is over {mb} MB. Try a smaller version.",
    },
  },
  "fr-CA": {
    title: "Photos du produit",
    add: "Ajouter des photos du produit",
    addHint: "{max} au plus. De face, de côté et de près, c’est l’idéal. Un seul produit par vidéo.",
    dropHint: " Déposez-les n’importe où sur cette page, ou collez-les.",
    addMore: "En ajouter",
    count: "{count} sur {max}",
    onlyFirst: "Les {max}\u00a0premières photos servent à la vidéo.",
    sending: "Photos reçues\u00a0: {done} sur {total}",
    slow: "L’envoi de la photo {n} se poursuit. Vérifiez votre connexion.",
    offline: "Vous êtes hors ligne. L’envoi des photos reprendra au retour de la connexion.",
    photo: "Photo du produit {n} sur {total}",
    remove: "Retirer la photo du produit {n}",
    removeFile: "Retirer {name}",
    retry: "Réessayer",
    small: "La photo {n} est petite ({px}\u00a0px). Une photo plus nette donne une meilleure vidéo.",
    dark: "La photo {n} est très sombre. Une photo plus claire donne une meilleure vidéo.",
    leftOut: {
      one: "{max}\u00a0photos servent à la vidéo\u00a0: {n} a été laissée de côté.",
      other: "{max}\u00a0photos servent à la vidéo\u00a0: {n} ont été laissées de côté.",
    },
    lost: {
      one: "{n}\u00a0photo n’était pas encore téléversée; ajoutez-la de nouveau.",
      other: "{n}\u00a0photos n’étaient pas encore téléversées; ajoutez-les de nouveau.",
    },
    missing: "Ajoutez au moins une photo de votre produit. La vidéo est créée à partir de vos photos.",
    use: "Vos photos servent seulement à créer vos vidéos. N’utilisez que des photos que vous avez le droit d’utiliser.",
    privacy: "Ce que nous en faisons",
    added: { one: "{n}\u00a0photo ajoutée.", other: "{n}\u00a0photos ajoutées." },
    removed: "Photo retirée. {count} sur {max}.",
    problems: {
      FILE_EMPTY: "Ce fichier est vide\u00a0: il n’a sans doute pas été téléchargé au complet. Choisissez-le de nouveau, ou choisissez une autre photo.",
      FILE_TOO_LARGE: "Ce fichier dépasse {mb}\u00a0Mo. Essayez une version plus légère.",
    },
  },
  "zh-CN": {
    title: "商品照片",
    add: "添加商品照片",
    addHint: "最多 {max} 张。正面、侧面、细节各来一张最好；一条视频只放一款商品。",
    dropHint: "拖到这一页的任何地方，或者直接粘贴。",
    addMore: "再加几张",
    count: "{count} / {max} 张",
    onlyFirst: "只会用到前 {max} 张。",
    sending: "已传好 {done} / {total} 张",
    slow: "第 {n} 张还在传，检查一下网络。",
    offline: "网络断了。连上之后照片会接着传。",
    photo: "商品照片 {n}，共 {total} 张",
    remove: "移除商品照片 {n}",
    removeFile: "移除 {name}",
    retry: "重试",
    small: "第 {n} 张偏小（{px} 像素）。换一张更清楚的，片子会更好。",
    dark: "第 {n} 张很暗。换一张亮一点的，片子会更好。",
    leftOut: { other: "一条视频用 {max} 张，多出的 {n} 张没有收下。" },
    lost: { other: "有 {n} 张照片当时还没传完，重新加一下。" },
    missing: "先加至少一张商品照片：片子里的商品是照着它做的。",
    use: "照片只用来做你的视频。只用你有权使用的照片。",
    privacy: "我们怎么处理照片",
    added: { other: "{n} 张照片传好了。" },
    removed: "已移除一张，现在 {count} / {max} 张。",
    problems: {
      FILE_EMPTY: "这个文件是空的，多半没下载完整。重新选一次，或者换一张。",
      FILE_TOO_LARGE: "这个文件超过 {mb} MB，压缩一下再传。",
    },
  },
};

/** 刚传好、刚去掉一张：给整页那一处读屏提示念的话。 */
export function photoNewsText(news: PhotoNews, locale: Locale): string {
  const copy = COPY[locale];
  return news.kind === "added"
    ? plural(locale, news.count, copy.added)
    : interpolate(copy.removed, { count: news.left, max: PRODUCT_IMAGES_USED });
}

function problemText(problem: PhotoProblem, locale: Locale): string {
  const own = COPY[locale].problems[problem];
  if (own) return interpolate(own, { mb: formatNumber(locale, MAX_UPLOAD_BYTES / (1024 * 1024)) });
  return problem === "FILE_EMPTY" ? "" : CUSTOMER_ERROR_COPY[locale][problem];
}

const online = {
  subscribe(changed: () => void) {
    window.addEventListener("online", changed);
    window.addEventListener("offline", changed);
    return () => {
      window.removeEventListener("online", changed);
      window.removeEventListener("offline", changed);
    };
  },
  now: () => navigator.onLine,
  onServer: () => true,
};

/**
 * 放商品照片的地方：空着时是一整块能点、能拖进来的纸；放了照片就是一排图，每张看得到进度。
 * 坏的那张单独写明原因、能单独再试，不影响别的；能用但多半拍不好的（太小、太暗）只提醒一句。
 */
export function ProductPhotoField({
  photos,
  locale,
  disabled,
  missing,
  lostPhotos = 0,
  dragOver = false,
}: {
  photos: ProductPhotos;
  locale: Locale;
  disabled: boolean;
  /** 按了大按钮、差的正是照片 */
  missing: boolean;
  /** 草稿接回来时没传完、得重新加的张数 */
  lostPhotos?: number;
  /** 正拖着文件在页面上：亮起来，告诉她放这里 */
  dragOver?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isOnline = useSyncExternalStore(online.subscribe, online.now, online.onServer);
  const copy = COPY[locale];
  const { slots } = photos;
  const failed = slots.filter((slot) => slot.problem);
  const shown = slots.filter((slot) => !slot.problem);
  const fromDevice = shown.filter((slot) => slot.previewUrl);
  const full = photoRoom(slots) === 0;
  const noteId = "create-photos-note";
  const number = (slot: PhotoSlot) => shown.indexOf(slot) + 1;

  /// 「去掉」「再试一次」按完自己就没了：焦点交给「加照片」，不掉回页面最上面
  const focusAdd = () => reveal(ADD_PHOTOS_ID, { focus: true, block: "nearest" });
  const pick = () => inputRef.current?.click();
  /// 放进第一张照片（或者唯一的一张没传上去），「加照片」是换了一颗按钮：焦点原来在它身上的接到新的那颗上，一次放满了就接到照片上。
  /// 不滚动；人在别处、页面自己放回草稿时都不动他
  const empty = shown.length === 0;
  const addHadFocus = useRef(false);
  useEffect(() => {
    if (addHadFocus.current && document.activeElement === document.body) (document.getElementById(ADD_PHOTOS_ID) ?? listRef.current)?.focus({ preventScroll: true });
  }, [empty]);

  return (
    <section
      id={PHOTOS_ID}
      aria-labelledby="create-photos-title"
      data-testid="create-photos"
      className="scroll-mt-24 space-y-3"
      onFocus={(event) => {
        addHadFocus.current = event.target.id === ADD_PHOTOS_ID;
      }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="create-photos-title" className="text-subhead font-semibold text-foreground">{copy.title}</h2>
        {shown.length > 0 ? (
          <p className="shrink-0 text-meta tabular-nums text-muted-foreground">
            {interpolate(copy.count, { count: Math.min(shown.length, PRODUCT_IMAGES_USED), max: PRODUCT_IMAGES_USED })}
          </p>
        ) : null}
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

      {empty ? (
        <button
          type="button"
          id={ADD_PHOTOS_ID}
          disabled={disabled}
          aria-describedby={missing ? noteId : undefined}
          onClick={pick}
          className={cn(
            "flex min-h-44 w-full flex-col pair:min-h-80 items-center justify-center gap-2 rounded-(--radius-card) border border-dashed bg-surface px-6 py-8 text-center transition-colors duration-fast ease-out hover:border-border-bright hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none",
            dragOver ? "border-accent bg-accent-soft" : missing ? "border-danger" : "border-border-strong",
          )}
        >
          <ImagePlus className="size-6 text-muted-foreground" aria-hidden />
          <span className="text-subhead font-semibold text-foreground">{copy.add}</span>
          <span className="max-w-[44ch] text-pretty text-meta text-muted-foreground">
            {interpolate(copy.addHint, { max: PRODUCT_IMAGES_USED })}
            <span className="hidden desk:inline">{copy.dropHint}</span>
          </span>
        </button>
      ) : (
        <ul ref={listRef} tabIndex={-1} aria-labelledby="create-photos-title" className="grid grid-cols-3 gap-2 outline-none sm:grid-cols-6 pair:grid-cols-3 pair:gap-3">
          {shown.map((slot, index) => (
            <PhotoTile
              key={slot.key}
              slot={slot}
              locale={locale}
              label={interpolate(copy.photo, { n: index + 1, total: shown.length })}
              removeLabel={interpolate(copy.remove, { n: index + 1 })}
              unused={index >= PRODUCT_IMAGES_USED}
              disabled={disabled}
              onRemove={() => {
                photos.remove(slot.key);
                focusAdd();
              }}
            />
          ))}
          {full ? null : (
            <li>
              <button
                type="button"
                id={ADD_PHOTOS_ID}
                disabled={disabled}
                onClick={pick}
                className={cn("flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-(--radius-lg) border border-dashed bg-surface px-1 text-center text-meta font-medium text-muted-foreground transition-colors duration-fast ease-out hover:border-border-bright hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none", dragOver ? "border-accent bg-accent-soft" : "border-border-strong")}
              >
                <ImagePlus className="size-5" aria-hidden />
                {copy.addMore}
              </button>
            </li>
          )}
        </ul>
      )}

      {/* 空着也占一行：进度来了又走，下面的东西不跟着跳 */}
      <div className="min-h-[1lh] space-y-1.5 text-pretty text-meta">
        {missing ? <p id={noteId} role="alert" className="text-danger">{copy.missing}</p> : null}
        {photos.uploading ? (
          <p className="tabular-nums text-muted-foreground" data-testid="photos-sending">
            {isOnline
              ? interpolate(copy.sending, { done: fromDevice.filter((slot) => slot.asset).length, total: fromDevice.length })
              : copy.offline}
          </p>
        ) : null}
        {isOnline
          ? shown.filter((slot) => slot.slow && !slot.asset).map((slot) => (
              <p key={slot.key} role="status" className="text-gold" data-testid="photo-slow">{interpolate(copy.slow, { n: number(slot) })}</p>
            ))
          : null}
        {shown.filter((slot) => slot.concern).map((slot) => (
          <p key={slot.key} className="text-gold" data-testid="photo-concern">
            {slot.concern!.kind === "small"
              ? interpolate(copy.small, { n: number(slot), px: formatNumber(locale, slot.concern!.px) })
              : interpolate(copy.dark, { n: number(slot) })}
          </p>
        ))}
        {shown.length > PRODUCT_IMAGES_USED ? <p className="text-gold">{interpolate(copy.onlyFirst, { max: PRODUCT_IMAGES_USED })}</p> : null}
        {photos.leftOut > 0 ? (
          <p role="status" className="text-gold">{interpolate(plural(locale, photos.leftOut, copy.leftOut), { max: PRODUCT_IMAGES_USED })}</p>
        ) : null}
        {lostPhotos > 0 ? <p className="text-gold" data-testid="photos-lost">{plural(locale, lostPhotos, copy.lost)}</p> : null}
      </div>

      {failed.length > 0 ? (
        <ul role="alert" data-testid="photo-failures" className="divide-y divide-border border-y border-border">
          {failed.map((slot) => (
            <li key={slot.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-meta">
              <p className="min-w-0 flex-1 basis-48">
                <span className="block truncate font-medium text-foreground">{slot.fileName}</span>
                <span className="block text-pretty text-danger">{problemText(slot.problem!, locale)}</span>
              </p>
              <div className="flex shrink-0 items-center gap-1">
                {photoCanRetry(slot) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    aria-label={`${copy.retry} · ${slot.fileName}`}
                    onClick={() => {
                      photos.retry([slot.key]);
                      focusAdd();
                    }}
                  >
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
                  onClick={() => {
                    photos.remove(slot.key);
                    focusAdd();
                  }}
                >
                  <X aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="text-pretty text-meta text-muted-foreground">
        {copy.use}{" "}
        <Link href="/privacy" className="whitespace-nowrap rounded-(--radius-sm) underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {copy.privacy}
        </Link>
      </p>
    </section>
  );
}

function PhotoTile({
  slot,
  locale,
  label,
  removeLabel,
  unused,
  disabled,
  onRemove,
}: {
  slot: PhotoSlot;
  locale: Locale;
  label: string;
  removeLabel: string;
  /** 排在第 6 张之后：用不上 */
  unused: boolean;
  disabled: boolean;
  onRemove: () => void;
}) {
  const uploading = slot.asset === null;
  const picture = slot.previewUrl ?? slot.asset?.url;
  return (
    <li className="relative aspect-square overflow-hidden rounded-(--radius-lg) border border-border bg-sunken">
      {picture ? (
        <StoredPicture
          src={picture}
          alt={label}
          fill
          sizes="(min-width: 1180px) 12rem, (min-width: 640px) 16vw, 33vw"
          className={cn("object-cover", (uploading || unused) && "opacity-50")}
        />
      ) : null}
      {uploading ? (
        <span
          role="progressbar"
          aria-label={label}
          aria-valuenow={slot.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="absolute inset-x-2 bottom-2 flex items-center gap-1.5"
        >
          <span className="h-1 flex-1 overflow-hidden rounded-(--radius-pill) bg-surface">
            <span className="block h-full bg-primary transition-[width] duration-base ease-out motion-reduce:transition-none" style={{ width: `${slot.progress}%` }} />
          </span>
          <span className="rounded-(--radius-sm) bg-surface px-1 text-meta tabular-nums text-foreground">
            {formatNumber(locale, slot.progress / 100, { style: "percent" })}
          </span>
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
          <span className="flex size-6 items-center justify-center rounded-(--radius-pill) bg-surface text-foreground shadow-(--shadow-card)">
            <X className="size-3.5" aria-hidden />
          </span>
        </button>
      )}
    </li>
  );
}
