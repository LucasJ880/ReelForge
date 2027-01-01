"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { photoCanRetry, useProductPhotos } from "@/components/video-generation/use-product-photos";
import type { Locale } from "@/i18n/config";
import {
  clearCreateDraft,
  draftBelongsToPage,
  loadCreateDraft,
  loadSpokenLanguageChoice,
  saveCreateDraft,
  saveSpokenLanguageChoice,
  type CreateOptions,
} from "@/lib/create/create-draft";
import { deviceStorage } from "@/lib/create/device-storage";
import { productPhotoAsset } from "@/lib/create/product-photo";
import { guessSpokenLanguage, type SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { UploadedAsset } from "@/types/video-generation";

/** 创作页上商家填的全部东西。 */
export interface CreateFormContent {
  prompt: string;
  photos: UploadedAsset[];
  options: CreateOptions;
}

/** 刚打开页面时表单里有什么：这个入口自带的内容，或者接回来的草稿。 */
export interface OpenedForm extends CreateFormContent {
  /** 这份内容已经写成的那一轮故事板；还没写过 → null */
  roundId: string | null;
}

/**
 * 创作页的表单。商家动过手之后，每改一下就存进这台设备的草稿：刷新、后退、关掉再打开都还在。
 */
export function useCreateForm({
  userId,
  origin,
  initial,
  locale,
  roundId,
}: {
  userId: string;
  /** 从哪个入口开始的（见 create-draft.ts） */
  origin: string;
  /** 这个入口一打开时的样子：空白，或者带着商品图和描述 */
  initial: CreateFormContent;
  locale: Locale;
  /** 页面上这一轮故事板：表单里的内容就是它当初提交的。跟着草稿存，下次打开才认得回这一轮 */
  roundId: string | null;
}) {
  const [prompt, setPrompt] = useState(initial.prompt);
  const [options, setOptions] = useState(initial.options);
  const [touched, setTouched] = useState(false);
  const [restored, setRestored] = useState(false);
  const [opened, setOpened] = useState<OpenedForm | null>(null);
  /// 上一条片亲手选的台词语言
  const [lastLanguage, setLastLanguage] = useState<SpokenLanguage | null>(null);
  const touch = useCallback(() => setTouched(true), []);
  const photos = useProductPhotos(initial.photos, touch);
  const unfinishedPhotos = photos.slots.filter((slot) => !slot.asset && (slot.problem === null || photoCanRetry(slot))).length;
  /// 草稿接回来时，有几张照片当时还没传完
  const [lostPhotos, setLostPhotos] = useState(0);

  useEffect(() => {
    if (!touched) return;
    saveCreateDraft(deviceStorage(), userId, {
      origin,
      roundId,
      prompt,
      photos: photos.assets.map(({ id, assetId, url, mimeType, width, height }) => ({
        id: assetId ?? id,
        url,
        mimeType,
        width: width ?? null,
        height: height ?? null,
      })),
      unfinishedPhotos,
      options,
    });
  }, [options, origin, photos.assets, prompt, roundId, touched, unfinishedPhotos, userId]);

  /** 整张表单换上这份内容。 */
  function replaceContent(content: CreateFormContent) {
    setPrompt(content.prompt);
    setOptions(content.options);
    photos.replace(content.photos);
  }

  /** 接回上一轮、撤销「重新开始」：换上之后，它就是现在的草稿。 */
  function fill(content: CreateFormContent) {
    replaceContent(content);
    touch();
  }

  /// 服务端渲染时看不到这台设备上的草稿：打开之后再接回来。不算商家动手
  const onOpen = useEffectEvent(() => {
    const storage = deviceStorage();
    setLastLanguage(loadSpokenLanguageChoice(storage, userId));
    const draft = loadCreateDraft(storage, userId);
    if (!draft || !draftBelongsToPage(draft, origin)) {
      setOpened({ ...initial, roundId: null });
      return;
    }
    const content = {
      prompt: draft.prompt,
      photos: draft.photos.map(productPhotoAsset),
      options: { ...draft.options, signoffBrand: draft.options.signoffBrand || initial.options.signoffBrand },
    };
    replaceContent(content);
    setRestored(true);
    setLostPhotos(draft.unfinishedPhotos);
    setOpened({ ...content, roundId: draft.roundId });
  });
  useEffect(() => onOpen(), []);

  /** 回到这个入口刚打开时的样子，草稿也去掉。返回原来的内容，好让商家反悔。 */
  function startOver(): CreateFormContent {
    const before = { prompt, photos: photos.assets, options };
    replaceContent(initial);
    forget();
    return before;
  }

  /** 草稿用完了（已经拿去出片）：去掉，也不再存。 */
  function forget() {
    setTouched(false);
    setRestored(false);
    clearCreateDraft(deviceStorage(), userId);
  }

  function write(next: string) {
    setPrompt(next);
    touch();
  }

  function choose(patch: Partial<CreateOptions>) {
    if (patch.spokenLanguage) {
      setLastLanguage(patch.spokenLanguage);
      saveSpokenLanguageChoice(deviceStorage(), userId, patch.spokenLanguage);
    }
    setOptions((current) => ({ ...current, ...patch }));
    touch();
  }

  return {
    prompt,
    photos,
    options,
    /** 现在会用的台词语言：这条选过的 → 上一条选过的 → 按描述猜 */
    spokenLanguage: options.spokenLanguage ?? lastLanguage ?? guessSpokenLanguage(prompt, locale),
    /** 草稿已经放回表单里了（没有草稿就是入口自带的内容）；还没轮到看 → null */
    opened,
    /** 草稿是刚接回来的 */
    restored,
    /** 当时还没传完、得重新加的照片有几张；商家又加了照片就不再提 */
    lostPhotos: photos.slots.length > (opened?.photos.length ?? 0) ? 0 : lostPhotos,
    /** 这次打开页面之后动过手 */
    touched,
    touch,
    /** 一个字没写、一张图没放 */
    empty: prompt.trim() === "" && photos.slots.length === 0,
    write,
    choose,
    fill,
    startOver,
    forget,
  };
}
