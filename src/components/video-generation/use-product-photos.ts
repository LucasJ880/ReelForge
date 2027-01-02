"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { uploadFilesToAssets } from "@/components/personal/upload-assets";
import { CustomerFacingError } from "@/lib/api/customer-error-text";
import { MAX_PRODUCT_IMAGES, photoConcern, PRODUCT_IMAGES_USED, productPhotoProblem, type PhotoProblem } from "@/lib/create/product-photo";
import { lookAtPhoto } from "@/lib/upload/photo-look";
import type { UploadedAsset } from "@/types/video-generation";

/** 创作页的一张商品照片：传好的、正在传的、没传上去的都在同一排里，位置不变。 */
export interface PhotoSlot {
  key: string;
  /** 传好了才有 */
  asset: UploadedAsset | null;
  /** 这次打开页面时从这台设备选的：直接显示本地那张，不用把几 MB 的原图再下载回来看一眼 */
  previewUrl: string | null;
  fileName: string;
  progress: number;
  problem: PhotoProblem | null;
  /** 传了 8 秒还没有动静：还在试，先说一声 */
  slow: boolean;
  /** 能用、但做出来多半不好看：太小（带上短边的像素数）、几乎全黑 */
  concern: { kind: "small"; px: number } | { kind: "dark" } | null;
}

/** 刚发生的一件事，念给读屏听：都传好了、去掉了一张 */
export type PhotoNews = { kind: "added"; count: number } | { kind: "removed"; left: number };

/// 这么久没有一点进展，就说「还在试」；到 60 秒由上传那一层叫停（stall-watchdog）
const SLOW_AFTER_MS = 8_000;

/// 同时传两张：手机网慢时第一张也出得快，网快时一组图不用排长队
const PARALLEL_UPLOADS = 2;
/// 文件本身用不了的，再传一次也没用
const NOT_RETRYABLE: readonly PhotoProblem[] = ["FILE_HEIC", "FILE_TYPE_NOT_SUPPORTED", "FILE_TOO_LARGE", "FILE_DAMAGED", "FILE_EMPTY"];

export function photoCanRetry(slot: PhotoSlot): boolean {
  return slot.problem !== null && !NOT_RETRYABLE.includes(slot.problem);
}

/** 还能再收几张（一共用 6 张）。网断了的那张占着位子，等它重传；怎么传都用不了的（HEIC、太大）不占，腾给能用的。 */
export function photoRoom(slots: readonly PhotoSlot[]): number {
  return Math.max(0, PRODUCT_IMAGES_USED - slots.filter((slot) => slot.problem === null || photoCanRetry(slot)).length);
}

const storedSlot = (asset: UploadedAsset): PhotoSlot => ({
  key: asset.id,
  asset,
  previewUrl: null,
  fileName: asset.fileName,
  progress: 100,
  problem: null,
  slow: false,
  concern: null,
});

/**
 * 一张一张地传：传好一张就留下一张，坏一张不影响别的（以前一批里坏一张，整批都不算）。
 * `onEdit` 在商家动了照片时叫一声（加、删、传好了）。
 */
export function useProductPhotos(initial: UploadedAsset[], onEdit: () => void) {
  const [slots, setSlots] = useState<PhotoSlot[]>(() => initial.slice(0, MAX_PRODUCT_IMAGES).map(storedSlot));
  /// 放不下、没收下的张数：说一声，不默默丢掉
  const [leftOut, setLeftOut] = useState(0);
  const [news, setNews] = useState<PhotoNews | null>(null);
  const files = useRef(new Map<string, File>());
  const waiting = useRef<string[]>([]);
  const running = useRef(new Map<string, AbortController>());
  const lanes = useRef(0);
  const previews = useRef(new Map<string, string>());

  const patch = useCallback((key: string, next: Partial<PhotoSlot>) => {
    setSlots((current) => current.map((slot) => (slot.key === key ? { ...slot, ...next } : slot)));
  }, []);

  const upload = useCallback(
    async (key: string, file: File, signal: AbortSignal) => {
      try {
        const problem = await productPhotoProblem(file);
        if (problem) {
          patch(key, { problem });
          return;
        }
        const look = await lookAtPhoto(file);
        if (look === "broken") {
          patch(key, { problem: "FILE_DAMAGED" });
          return;
        }
        const concern = photoConcern(look);
        patch(key, { concern: concern === "small" ? { kind: "small", px: Math.min(look.width, look.height) } : concern && { kind: concern } });
        let slow = window.setTimeout(() => patch(key, { slow: true }), SLOW_AFTER_MS);
        try {
          const [asset] = await uploadFilesToAssets([file], {
            forceRole: "product_image",
            signal,
            onProgress: (progress) => {
              window.clearTimeout(slow);
              slow = window.setTimeout(() => patch(key, { slow: true }), SLOW_AFTER_MS);
              patch(key, { progress, slow: false });
            },
          });
          patch(key, { asset, slow: false });
          onEdit();
        } finally {
          window.clearTimeout(slow);
        }
      } catch (error) {
        /// 自己拿掉的那张不算失败
        if (!signal.aborted) patch(key, { problem: error instanceof CustomerFacingError ? error.code : "UPLOAD_FAILED", slow: false });
      }
    },
    [onEdit, patch],
  );

  /// 一条传送带：从排队的里面一张接一张地传，空了就停
  const runLane = useCallback(async () => {
    lanes.current += 1;
    for (let key = waiting.current.shift(); key !== undefined; key = waiting.current.shift()) {
      const file = files.current.get(key);
      if (!file) continue;
      const controller = new AbortController();
      running.current.set(key, controller);
      await upload(key, file, controller.signal);
      running.current.delete(key);
    }
    lanes.current -= 1;
  }, [upload]);

  const startUploads = useCallback(() => {
    while (lanes.current < PARALLEL_UPLOADS && waiting.current.length > 0) void runLane();
  }, [runLane]);

  const add = useCallback(
    (picked: File[]) => {
      if (picked.length === 0) return;
      const taken = picked.slice(0, photoRoom(slots)).map((file) => {
        const key = crypto.randomUUID();
        const previewUrl = URL.createObjectURL(file);
        files.current.set(key, file);
        previews.current.set(key, previewUrl);
        waiting.current.push(key);
        return { key, asset: null, previewUrl, fileName: file.name, progress: 0, problem: null, slow: false, concern: null };
      });
      setLeftOut(picked.length - taken.length);
      setNews(null);
      setSlots((current) => [...current, ...taken]);
      onEdit();
      startUploads();
    },
    [onEdit, slots, startUploads],
  );

  const retry = useCallback(
    (keys: string[]) => {
      for (const key of keys) {
        patch(key, { problem: null, progress: 0 });
        waiting.current.push(key);
      }
      startUploads();
    },
    [patch, startUploads],
  );

  const forget = useCallback((key: string) => {
    running.current.get(key)?.abort();
    files.current.delete(key);
    waiting.current = waiting.current.filter((entry) => entry !== key);
    const previewUrl = previews.current.get(key);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previews.current.delete(key);
  }, []);

  const remove = useCallback(
    (key: string) => {
      forget(key);
      setSlots((current) => current.filter((slot) => slot.key !== key));
      setLeftOut(0);
      setNews({ kind: "removed", left: slots.filter((slot) => slot.key !== key && !slot.problem).length });
      onEdit();
    },
    [forget, onEdit, slots],
  );

  /** 整排换掉：接回草稿、接回上一轮、重新开始。不算商家动手。 */
  const replace = useCallback(
    (assets: UploadedAsset[]) => {
      for (const key of [...files.current.keys()]) forget(key);
      setLeftOut(0);
      setNews(null);
      setSlots(assets.slice(0, MAX_PRODUCT_IMAGES).map(storedSlot));
    },
    [forget],
  );

  useEffect(() => {
    const open = previews.current;
    const uploads = running.current;
    return () => {
      for (const controller of uploads.values()) controller.abort();
      for (const url of open.values()) URL.revokeObjectURL(url);
    };
  }, []);

  const assets = useMemo(() => slots.flatMap((slot) => (slot.asset ? [slot.asset] : [])), [slots]);
  const uploading = slots.some((slot) => !slot.asset && !slot.problem);
  /// 这一批都有了结果：说一声传好了几张（坏的那几张各有各的报错）
  const fromDevice = slots.filter((slot) => slot.previewUrl && slot.asset).length;
  const wasUploading = useRef(false);
  useEffect(() => {
    if (wasUploading.current && !uploading && fromDevice > 0) setNews({ kind: "added", count: fromDevice });
    wasUploading.current = uploading;
  }, [fromDevice, uploading]);
  return { slots, assets, uploading, leftOut, news, add, retry, remove, replace };
}

export type ProductPhotos = ReturnType<typeof useProductPhotos>;
