"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { DESCRIPTION_ID } from "@/components/video-generation/description-field";
import { photoCanRetry, useProductPhotos } from "@/components/video-generation/use-product-photos";
import type { Locale } from "@/i18n/config";
import { typedBeforeReady } from "@/lib/create/arrival";
import {
  clearCreateDraft,
  finishingOf,
  loadCreateDraft,
  loadLastChoices,
  saveCreateDraft,
  saveLastChoices,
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

/**
 * 创作页的表单。商家动过手之后，每改一下就存进这台设备上这个入口自己的草稿：刷新、后退、关掉再打开都还在，
 * 别的标签页里的另一条不受影响。
 */
export function useCreateForm({
  userId,
  origin: openedAt,
  initial,
  locale,
  keepDraft,
  startsFromLast,
}: {
  userId: string;
  /** 从哪个入口开始的：空白页、某件商品、某条「再做一条」、接着做某份脚本 */
  origin: string;
  /** 这个入口一打开时的样子：空白，或者带着商品图和描述 */
  initial: CreateFormContent;
  locale: Locale;
  /** 表单里的东西还算草稿：脚本写出来之后它跟着脚本走，不再存 */
  keepDraft: boolean;
  /** 没有草稿时，从上一条片定下的语言、时长、画幅和画面上加什么开始（照着某条成片再做的不用：那条片的设置已经带来了） */
  startsFromLast: boolean;
}) {
  const [origin, setOrigin] = useState(openedAt);
  const [prompt, setPrompt] = useState(initial.prompt);
  const [options, setOptions] = useState(initial.options);
  const [touched, setTouched] = useState(false);
  const [restored, setRestored] = useState(false);
  const [opened, setOpened] = useState(false);
  /// 上一条片用的台词语言
  const [lastLanguage, setLastLanguage] = useState<SpokenLanguage | null>(null);
  /// AI 改写之前商家自己写的那段；再动一个字就不留了
  const [ownWords, setOwnWords] = useState<string | null>(null);
  /// 「重新开始」之前的样子；再动一下就不留了
  const [cleared, setCleared] = useState<CreateFormContent | null>(null);
  const touch = useCallback(() => {
    setTouched(true);
    setCleared(null);
  }, []);
  const photos = useProductPhotos(initial.photos, touch);
  const unfinishedPhotos = photos.slots.filter((slot) => !slot.asset && (slot.problem === null || photoCanRetry(slot))).length;
  /// 草稿接回来时，有几张照片当时还没传完
  const [lostPhotos, setLostPhotos] = useState(0);
  const [restoredPhotoCount, setRestoredPhotoCount] = useState(initial.photos.length);

  useEffect(() => {
    if (!touched || !keepDraft) return;
    saveCreateDraft(deviceStorage(), userId, origin, {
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
  }, [keepDraft, options, origin, photos.assets, prompt, touched, unfinishedPhotos, userId]);

  /** 整张表单换上这份内容。 */
  function replaceContent(content: CreateFormContent) {
    setPrompt(content.prompt);
    setOptions(content.options);
    setOwnWords(null);
    photos.replace(content.photos);
  }

  /// 服务端渲染时看不到这台设备上存的东西：打开之后再接回来。不算商家动手
  const onOpen = useEffectEvent(() => {
    const storage = deviceStorage();
    const last = loadLastChoices(storage, userId);
    setLastLanguage(last?.spokenLanguage ?? null);
    const draft = loadCreateDraft(storage, userId, origin);
    /// 要在这第一个 effect 里读描述框：下一次渲染 React 就把空的状态写回去了
    const box = document.getElementById(DESCRIPTION_ID);
    const typed = typedBeforeReady({
      value: box instanceof HTMLTextAreaElement ? box.value : null,
      initialPrompt: initial.prompt,
      draftPrompt: draft?.prompt ?? null,
    });
    if (draft) {
      replaceContent({
        prompt: draft.prompt,
        photos: draft.photos.map(productPhotoAsset),
        options: { ...draft.options, signoffBrand: draft.options.signoffBrand || initial.options.signoffBrand },
      });
      setRestored(true);
      setLostPhotos(draft.unfinishedPhotos);
      setRestoredPhotoCount(draft.photos.length);
    } else if (last && startsFromLast) {
      setOptions((current) => ({
        ...current,
        durationSec: last.durationSec,
        aspectRatio: last.aspectRatio,
        ...last.finishing,
        /// 落款的字以这家店现在存的品牌为准；上次手写的只在没存品牌时接着用
        signoffBrand: current.signoffBrand || last.finishing.signoffBrand,
        signoffCta: current.signoffCta || last.finishing.signoffCta,
      }));
    }
    if (typed !== null) {
      setPrompt(typed);
      touch();
    }
    setOpened(true);
  });
  useEffect(() => onOpen(), []);

  /** 草稿用完了（已经写成脚本、已经拿去出片）：去掉，也不再存。 */
  function forget() {
    setTouched(false);
    setRestored(false);
    clearCreateDraft(deviceStorage(), userId, origin);
  }

  function write(next: string) {
    setPrompt(next);
    setOwnWords(null);
    touch();
  }

  function choose(patch: Partial<CreateOptions>) {
    setOptions((current) => ({ ...current, ...patch }));
    touch();
  }

  const spokenLanguage = options.spokenLanguage ?? lastLanguage ?? guessSpokenLanguage(prompt, locale);

  return {
    prompt,
    photos,
    options,
    /** 现在会用的台词语言：这条选过的 → 上一条用的 → 按描述猜 */
    spokenLanguage,
    /** 这台设备上存的东西已经放回表单了 */
    opened,
    /** 草稿是刚接回来的 */
    restored,
    /** 当时还没传完、得重新加的照片有几张；商家又加了照片就不再提 */
    lostPhotos: photos.slots.length > restoredPhotoCount ? 0 : lostPhotos,
    /** 一个字没写、一张图没放 */
    empty: prompt.trim() === "" && photos.slots.length === 0,
    /** AI 改写过、商家还没再动：能把自己原来那段放回去 */
    rewritten: ownWords !== null,
    /** 刚点过「重新开始」、还没再动：能反悔 */
    canUndoStartOver: cleared !== null,
    touch,
    write,
    choose,
    forget,
    /** AI 写好的一段换进来；`before` 有字 = 是照着商家的话改写的，留着好放回去 */
    rewrite(next: string, before: string) {
      setPrompt(next);
      /// 连着润色两次，留着的还是商家自己最早写的那段，不是 AI 的第一稿
      setOwnWords((kept) => kept ?? (before.trim() ? before : null));
      touch();
    },
    putOwnWordsBack() {
      if (ownWords !== null) write(ownWords);
    },
    /** 接着做一份脚本：表单换成它当初提交的内容。不是草稿，不往设备上存 */
    load: replaceContent,
    /** 换一条做：表单回到空白页的样子（选项留着） */
    clear() {
      replaceContent({ prompt: "", photos: [], options });
      setOrigin("blank");
      setTouched(false);
      setRestored(false);
      setCleared(null);
    },
    /** 回到这个入口刚打开时的样子，草稿也去掉。 */
    startOver() {
      const before = { prompt, photos: photos.assets, options };
      replaceContent(initial);
      forget();
      setCleared(before);
    },
    undoStartOver() {
      if (!cleared) return;
      replaceContent(cleared);
      touch();
    },
    /** 这份脚本不要了，回去改描述：表单里的内容从此是空白页的草稿 */
    continueAsBlank() {
      setOrigin("blank");
      touch();
    },
    /** 这条片交出去了：它定下的几样，下一条从这里开始 */
    rememberChoices(language: SpokenLanguage) {
      saveLastChoices(deviceStorage(), userId, {
        spokenLanguage: language,
        durationSec: options.durationSec,
        aspectRatio: options.aspectRatio,
        finishing: finishingOf(options),
      });
    },
  };
}
