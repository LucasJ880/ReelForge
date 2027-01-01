"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FilmPageCopy } from "@/i18n/film-page-copy";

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
  filename: string;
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

function ShareButton({ videoUrl, filename, copy, download, downloadInstead }: ShareVideoButtonProps) {
  const supported = useSyncExternalStore(noChanges, canShareVideo, () => false);
  const file = useRef<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!supported) return downloadInstead;

  async function share() {
    setBusy(true);
    setMessage(null);
    try {
      if (!file.current) {
        const response = await fetch(videoUrl);
        if (!response.ok) throw new Error(`video ${response.status}`);
        file.current = new File([await response.blob()], filename, { type: MP4 });
      }
      await navigator.share({ files: [file.current] });
    } catch (error) {
      const reason = error instanceof DOMException ? error.name : "";
      /// AbortError = 商家自己关掉了分享面板；NotAllowedError = 取片太久，浏览器不再把这次点击当成本人操作——片已经取好，再点一次就行
      if (reason !== "AbortError") setMessage(reason === "NotAllowedError" && file.current ? copy.tapAgain : copy.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" disabled={busy} onClick={() => void share()} data-testid="share-video">
        {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Share2 aria-hidden />}
        {busy ? copy.preparing : copy.action}
      </Button>
      {download}
      <p role="status" className="basis-full text-meta text-muted-foreground empty:hidden">{message}</p>
    </>
  );
}
