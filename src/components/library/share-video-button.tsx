"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useFileName } from "@/components/library/use-file-name";
import { Button } from "@/components/ui/button";
import type { FilmPageCopy } from "@/i18n/film-page-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { customerExceptionText } from "@/lib/api/customer-error-text";

const MP4 = "video/mp4";

/** 手机、平板，而且系统的分享面板收视频文件。电脑上下载更顺手，不摆这个按钮。 */
function canShareVideo(): boolean {
  return (
    window.matchMedia("(pointer: coarse)").matches &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [new File([""], "video.mp4", { type: MP4 })] })
  );
}

const noChanges = () => () => {};

interface ShareVideoButtonProps {
  videoUrl: string;
  /** 文件名里服务端定的那一截，和这条片是哪一刻做的（见 useFileName） */
  fileStem: string;
  madeAt: string;
  copy: FilmPageCopy["share"];
  /** 能分享时旁边的次要下载按钮 */
  download: ReactNode;
  /** 不能分享时的主按钮 */
  downloadInstead: ReactNode;
}

/**
 * 成片怎么拿走：手机上把 MP4 交给系统的分享面板（存到相册、TikTok、Instagram、信息都在里面），下载退成次要；
 * 不支持的设备就是原来的下载按钮。两种下载按钮都由服务端渲染好传进来，这里只选一个。
 * 重新合成、重拍之后换了一条片：手里那份旧文件和旧提示一起作废（key）。
 */
export function ShareVideoButton(props: ShareVideoButtonProps) {
  return <ShareButton key={props.videoUrl} {...props} />;
}

function ShareButton({ videoUrl, fileStem, madeAt, copy, download, downloadInstead }: ShareVideoButtonProps) {
  const filename = `${useFileName(fileStem, madeAt)}.mp4`;
  const supported = useSyncExternalStore(noChanges, canShareVideo, () => false);
  const { locale } = useTranslation();
  const file = useRef<File | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "tap-again">("idle");

  if (!supported) return downloadInstead;

  async function share() {
    setState("busy");
    try {
      if (!file.current) {
        const response = await fetch(videoUrl);
        if (!response.ok) throw new Error(`video ${response.status}`);
        file.current = new File([await response.blob()], filename, { type: MP4 });
      }
    } catch (error) {
      setState("idle");
      toast.error(customerExceptionText(error, locale, copy.failed));
      return;
    }
    try {
      await navigator.share({ files: [file.current] });
      setState("idle");
    } catch (error) {
      const reason = error instanceof DOMException ? error.name : "";
      /// NotAllowedError = 取片太久，浏览器不再把这次点击当成本人操作——片已经取好，再点一次就行
      setState(reason === "NotAllowedError" ? "tap-again" : "idle");
      /// AbortError = 商家自己关掉了分享面板
      if (reason !== "NotAllowedError" && reason !== "AbortError") toast.error(copy.failed);
    }
  }

  const label = { idle: copy.action, busy: copy.preparing, "tap-again": copy.tapAgain }[state];
  return (
    <>
      {/* 要说的话都写在按钮上、或者弹在屏幕上方：按钮在手机第一屏的最底下，再往下就被底部的标签栏挡住了 */}
      <Button type="button" busy={state === "busy"} onClick={() => void share()} data-testid="share-video">
        {state === "busy" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Share2 aria-hidden />}
        {label}
      </Button>
      <span role="status" className="sr-only">{state === "tap-again" ? copy.tapAgain : null}</span>
      {download}
    </>
  );
}
