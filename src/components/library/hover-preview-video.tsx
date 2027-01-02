"use client";

import { useRef } from "react";

/** 墙上的一格：鼠标移上去静音放，移开回到开头。只是给看的，名字和链接在外面那一层。 */
export function HoverPreviewVideo({ src, poster }: { src: string; poster?: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  function play() {
    void ref.current?.play().catch(() => undefined);
  }

  function reset() {
    if (!ref.current) return;
    ref.current.pause();
    ref.current.currentTime = 0;
  }

  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload="none"
      tabIndex={-1}
      aria-hidden
      onPointerEnter={play}
      onPointerLeave={reset}
      className="size-full object-cover"
    />
  );
}
