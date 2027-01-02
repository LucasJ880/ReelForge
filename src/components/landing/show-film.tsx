"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { LandingFilm } from "@/lib/config/landing-media";

/// 同一时刻只放一条：点了下一条，上一条停
let playing: HTMLVideoElement | null = null;

/**
 * 样片：一张封面加一颗播放按钮，访客点了才下载、才放（循环，没有声音：这几份都是去掉声音的版本）。
 * 封面是一张单独的图，快滚到才取：写在 `<video poster>` 上的话，页面一打开就会下载。
 * 开始之后换成浏览器自带的播放条，能停、能拖、能全屏；滚出屏幕就停。
 */
export function ShowFilm({ film, label, play }: { film: LandingFilm; label: string; play: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause();
    });
    const onPlay = () => {
      if (playing !== video) playing?.pause();
      playing = video;
    };
    observer.observe(video);
    video.addEventListener("play", onPlay);
    return () => {
      observer.disconnect();
      video.removeEventListener("play", onPlay);
      if (playing === video) playing = null;
    };
  }, []);

  function start() {
    setStarted(true);
    /// 按钮马上就没了：焦点交给片子，键盘接着能用播放条
    ref.current?.focus({ preventScroll: true });
    void ref.current?.play().catch(() => undefined);
  }

  return (
    <div className="show-film" style={{ aspectRatio: `${film.width} / ${film.height}` }}>
      <video
        ref={ref}
        src={film.video}
        poster={started ? film.poster : undefined}
        width={film.width}
        height={film.height}
        controls={started}
        tabIndex={started ? 0 : -1}
        muted
        loop
        playsInline
        preload="none"
        aria-label={label}
      />
      {started ? null : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={film.poster} alt="" width={film.width} height={film.height} loading="lazy" />
          <button type="button" aria-label={`${play} · ${label}`} onClick={start}>
            <span aria-hidden>
              <Play className="size-5" fill="currentColor" />
            </span>
          </button>
        </>
      )}
    </div>
  );
}
