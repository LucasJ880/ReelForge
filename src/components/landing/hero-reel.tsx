"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { Locale } from "@/i18n/config";

/** phoneVideo 是裁好的手机小文件；不给就所有屏幕都用 video。 */
export type HeroReelScene = { video: string; phoneVideo?: string; poster: string; label: string };

const TOGGLE_LABEL: Record<Locale, { pause: string; play: string }> = {
  "en-US": { pause: "Pause the background video", play: "Play the background video" },
  "fr-CA": { pause: "Mettre la vidéo d'arrière-plan en pause", play: "Lire la vidéo d'arrière-plan" },
  "zh-CN": { pause: "暂停背景视频", play: "播放背景视频" },
};

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function onMotionPreferenceChange(notify: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

/**
 * 首页第一幕和登录页左半屏的背景视频：静音，放完一镜交叉淡入下一镜。
 *  - 系统要求减少动态时不自动播放；谁都可以随时按右下角的按钮停掉（一直在动的画面必须给停的办法）。
 *  - 只挂已经放过的和接下来这一镜；滚出屏幕就停，没露过面（窄屏的登录页把整块藏掉）连片子都不下载。
 */
export function HeroReel({ scenes, sceneLabel }: { scenes: readonly HeroReelScene[]; sceneLabel: string }) {
  const toggleLabel = TOGGLE_LABEL[useI18n().locale];
  const stage = useRef<HTMLDivElement>(null);
  const videos = useRef<Array<HTMLVideoElement | null>>([]);
  /// 放到第几镜，一直往上加，取余就是当前这一镜
  const [turn, setTurn] = useState(0);
  const [onScreen, setOnScreen] = useState(false);
  /// 访客按过按钮就听访客的，没按过听系统设置
  const [choice, setChoice] = useState<boolean | null>(null);
  const reduced = useSyncExternalStore(onMotionPreferenceChange, () => window.matchMedia(REDUCED_MOTION).matches, () => false);

  const active = turn % scenes.length;
  const wanted = choice ?? !reduced;
  const playing = wanted && onScreen;

  useEffect(() => {
    if (!stage.current) return;
    /// 点「看样片」会把下一节正好滚到屏幕顶端，两条边贴着也算相交：往里缩一像素才停得下来
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { rootMargin: "-1px" });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    videos.current.forEach((video, index) => {
      if (!video) return;
      if (index !== active || !playing) return video.pause();
      /// 省电模式会拒绝自动播放：按钮要跟着变成「播放」，不能画面停着还写「暂停」
      video.play().catch((error: DOMException) => {
        if (error.name === "NotAllowedError") setChoice(false);
      });
    });
  }, [turn, active, playing]);

  return (
    <>
      {scenes.slice(0, turn + 2).map((scene, index) => (
        <video
          key={scene.video}
          ref={(node) => {
            videos.current[index] = node;
          }}
          className="show-hero-video"
          data-active={index === active}
          poster={scene.poster}
          muted
          playsInline
          preload={onScreen ? "metadata" : "none"}
          aria-hidden={index !== active}
          aria-label={scene.label}
          onEnded={() => setTurn((current) => current + 1)}
        >
          <source src={scene.video} media={scene.phoneVideo ? "(min-width: 641px)" : undefined} type="video/mp4" />
          {scene.phoneVideo ? <source src={scene.phoneVideo} type="video/mp4" /> : null}
        </video>
      ))}
      <div ref={stage} className="show-hero-scrim" aria-hidden />
      <div className="show-reel-bar">
        <span>{sceneLabel}</span>
        <button
          type="button"
          className="show-glass"
          data-shape="icon"
          aria-label={wanted ? toggleLabel.pause : toggleLabel.play}
          onClick={() => setChoice(!wanted)}
        >
          {wanted ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
      </div>
    </>
  );
}
