"use client";

import { useEffect, useRef } from "react";
import type { LandingFilm } from "@/lib/config/landing-media";

/// 露出四成才算「在看」：手机横滑时只放正中那条
const IN_VIEW = 0.4;

/**
 * 样片：滚进屏幕自己放（静音、循环），滚出去就停；没进屏幕之前只下载封面，不下载片子。
 * 播放条用浏览器自带的，能停、能拖、能全屏。访客按了停就不再替他放；系统要求减少动态时等他自己点。
 */
export function ShowFilm({ film, label }: { film: LandingFilm; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let stopped = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scrolledAway = false;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio >= IN_VIEW) {
          if (!stopped) void video.play().catch(() => undefined);
        } else if (!video.paused) {
          scrolledAway = true;
          video.pause();
        }
      },
      { threshold: IN_VIEW },
    );
    const onPause = () => {
      stopped = !scrolledAway;
      scrolledAway = false;
    };
    const onPlay = () => {
      stopped = false;
    };
    observer.observe(video);
    video.addEventListener("pause", onPause);
    video.addEventListener("play", onPlay);
    return () => {
      observer.disconnect();
      video.removeEventListener("pause", onPause);
      video.removeEventListener("play", onPlay);
    };
  }, []);

  return (
    <video
      ref={ref}
      className="show-film"
      src={film.video}
      poster={film.poster}
      width={film.width}
      height={film.height}
      controls
      muted
      loop
      playsInline
      preload="none"
      aria-label={label}
    />
  );
}
