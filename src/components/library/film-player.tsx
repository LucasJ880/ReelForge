"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { Play } from "lucide-react";

const noChanges = () => () => {};

/**
 * 成片页的播放器。商家第一次看到自己的广告：先是一张干净的封面和左下角那颗白色的圆钮（和首页的样片一样），
 * 不让浏览器的播放条和它的暗影压在画面和字幕上。按了才开始放，之后交给浏览器自带的播放条，焦点留在片子上。
 * 脚本没跑起来的时候（服务端那一份）就是带播放条的普通视频。
 */
export function FilmPlayer({ src, poster, title, playLabel, fallback }: { src: string; poster?: string; title: string; playLabel: string; fallback: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const scripted = useSyncExternalStore(noChanges, () => true, () => false);
  const [started, setStarted] = useState(false);
  const waiting = scripted && !started;

  function start() {
    setStarted(true);
    video.current?.focus({ preventScroll: true });
    void video.current?.play().catch(() => undefined);
  }

  return (
    <>
      <video
        ref={video}
        aria-label={title}
        controls={!waiting}
        tabIndex={waiting ? -1 : 0}
        playsInline
        preload="metadata"
        poster={poster}
        src={src}
        /// 用别的办法开始放了（系统的快捷键、画中画）：也交给播放条
        onPlay={() => setStarted(true)}
        className="size-full object-contain"
      >
        {fallback}
      </video>
      {waiting ? (
        <button type="button" aria-label={playLabel} onClick={start} className="group/play absolute inset-0 flex cursor-pointer items-end p-4 focus-visible:outline-none" data-testid="film-play">
          <span
            aria-hidden
            className="grid size-12 place-items-center rounded-(--radius-pill) bg-surface text-foreground shadow-(--shadow-button) transition-transform duration-base ease-out group-hover/play:scale-[1.08] group-focus-visible/play:shadow-[0_0_0_6px_var(--surface)] group-focus-visible/play:outline-2 group-focus-visible/play:outline-offset-2 group-focus-visible/play:outline-foreground motion-reduce:transition-none"
          >
            <Play className="size-5" fill="currentColor" />
          </span>
        </button>
      ) : null}
    </>
  );
}
