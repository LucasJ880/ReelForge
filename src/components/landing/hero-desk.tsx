"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { Locale } from "@/i18n/config";
import { LANDING_HERO, type Season } from "@/lib/config/landing-media";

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
 * 首页第一屏和登录页左半屏：窗边的一张木桌，窗外是雪还是绿树跟着季节走。桌上叠着一条毛毯，旁边的手机里放着用 Aivora 给它做的广告。
 * 照片是 AI 画的，广告也是 AI 出的，两件事都写在画面边上。
 *  - 片子铺在照片里那块手机屏幕上，位置写在 globals.css 的 .show-phone，换了照片要重新量。照片里的屏幕印着第一帧，片子放不了画面也完整。
 *  - 系统要求减少动态时不自动播放，屏幕上摆一张带字幕的定格；谁都可以随时按那颗按钮停掉。
 *  - 滚出屏幕就停；没露过面连片子都不下载。
 */
export function HeroDesk({
  alt,
  note,
  season,
  lazy = false,
}: {
  /** 画面里有什么，给读屏用 */
  alt: string;
  note: string;
  season: Season;
  /** 登录页：窄屏上整块藏掉，藏着就不下载照片 */
  lazy?: boolean;
}) {
  const { locale } = useI18n();
  const toggle = TOGGLE[locale];
  const film = LANDING_HERO.film[locale];
  const picture = LANDING_HERO.picture[season];
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  /// 访客按过按钮就听访客的，没按过听系统设置
  const [choice, setChoice] = useState<boolean | null>(null);
  const [broken, setBroken] = useState(false);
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
      <div ref={stage} className="show-desk">
        <div className="show-desk-scene">
          <picture>
            <source type="image/avif" srcSet={picture.avif} />
            {/* 首屏最大的一张图，已经压好，不再过图片服务 */}
            <img src={picture.jpg} alt={alt} {...(lazy ? { loading: "lazy" } : { fetchPriority: "high" })} />
          </picture>
          <div className="show-phone">
            <video
              ref={video}
              src={film.video}
              poster={reduced ? film.poster : undefined}
              muted
              loop
              playsInline
              preload={onScreen ? "metadata" : "none"}
              hidden={broken}
              onError={() => setBroken(true)}
              aria-hidden
            />
          </div>
        </div>
      </div>
      <div className="show-reel-bar">
        <span>{note}</span>
        {broken ? null : (
          <button
            type="button"
            className="show-button"
            data-shape="icon"
            aria-label={wanted ? toggle.pause : toggle.play}
            onClick={() => setChoice(!wanted)}
          >
            {wanted ? <Pause className="size-4" fill="currentColor" aria-hidden /> : <Play className="size-4" fill="currentColor" aria-hidden />}
          </button>
        )}
      </div>
      {/* 没有脚本就放不了片子：露出照片里印着的第一帧，不留一颗按了没反应的按钮 */}
      <noscript>
        <style>{".show-phone video, .show-reel-bar button { display: none }"}</style>
      </noscript>
    </>
  );
}
