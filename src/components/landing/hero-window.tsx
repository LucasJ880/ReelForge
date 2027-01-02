"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { Locale } from "@/i18n/config";
import { LANDING_HERO, type ShopSeason } from "@/lib/config/landing-media";

const TOGGLE: Record<Locale, { pause: string; play: string }> = {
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
 * 首页第一幕和登录页左半屏：傍晚的一家小店，门口是雪还是香草跟着季节走。橱窗玻璃上贴着两张商品照片，旁边的屏幕上放着用 Aivora 给它做的广告，
 * 手写的「你的照片 → 你的广告」跟着访客的语言。店和街景是 AI 画的，广告也是 AI 出的，两件事都写在画面边上。
 *  - 系统要求减少动态时不自动播放，屏幕上摆一张带字幕的定格；谁都可以随时按那颗按钮停掉。
 *  - 滚出屏幕就停；没露过面（窄屏的登录页把整块藏掉）连片子都不下载。
 * 屏幕在图里的位置写在 globals.css 的 .show-window-screen：换了图要重新量。
 */
export function HeroWindow({ alt, note, season }: { /** 画面里有什么，给读屏用 */ alt: string; note: string; season: ShopSeason }) {
  const { locale } = useI18n();
  const toggle = TOGGLE[locale];
  const film = LANDING_HERO.film[locale];
  const picture = LANDING_HERO.picture[season];
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  /// 访客按过按钮就听访客的，没按过听系统设置
  const [choice, setChoice] = useState<boolean | null>(null);
  const reduced = useSyncExternalStore(onMotionPreferenceChange, () => window.matchMedia(REDUCED_MOTION).matches, () => false);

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
    if (!playing) return video.current?.pause();
    /// 省电模式会拒绝自动播放：按钮要跟着变成「播放」，不能画面停着还写「暂停」
    video.current?.play().catch((error: DOMException) => {
      if (error.name === "NotAllowedError") setChoice(false);
    });
  }, [playing]);

  return (
    <>
      <div ref={stage} className="show-window" data-playing={playing}>
        <div className="show-window-scene">
          <picture>
            <source type="image/avif" srcSet={picture.avif} />
            {/* 首屏最大的一张图，已经压好，不再过图片服务 */}
            <img src={picture.jpg} alt={alt} fetchPriority="high" />
          </picture>
          <div className="show-window-screen">
            <video
              ref={video}
              src={film.video}
              poster={reduced ? film.poster : undefined}
              muted
              loop
              playsInline
              preload={onScreen ? "metadata" : "none"}
              aria-hidden
            />
          </div>
          {/* 玻璃上手写的两句话，画面说明（alt）里已经讲到 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LANDING_HERO.words[locale]} alt="" className="show-window-words" />
        </div>
      </div>
      <div className="show-hero-scrim" aria-hidden />
      <div className="show-reel-bar">
        <span>{note}</span>
        <button
          type="button"
          className="show-glass"
          data-shape="icon"
          aria-label={wanted ? toggle.pause : toggle.play}
          onClick={() => setChoice(!wanted)}
        >
          {wanted ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
      </div>
    </>
  );
}
