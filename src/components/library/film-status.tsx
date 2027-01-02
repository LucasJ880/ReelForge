"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const FILM_TITLE_ID = "film-title";

/// 等了十来分钟，片子到了：播放器淡进来，播放钮最后到
function arrive() {
  const film = document.getElementById("film");
  if (!film) return;
  if (film.getBoundingClientRect().top < 0) film.scrollIntoView({ block: "start" });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "ease-out";
  film.querySelector('[data-testid="library-player"]')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing });
  film
    .querySelector('[data-testid="film-play"] span')
    ?.animate([{ opacity: 0, transform: "scale(.92)" }, { opacity: 1, transform: "scale(1)" }], { duration: 200, delay: 200, easing, fill: "backwards" });
}

/**
 * 成片页上唯一的一处「说一声」：页面开着的时候这条片换了样子（做好了、没做成、换上了新的一版、到了配字幕那一步），
 * 用一句话告诉读屏的人。原来拿着焦点的按钮要是跟着旧样子一起没了，焦点放到标题上，不掉回页面最上面。
 * `state` 变了才说，第一次打开不说。从「正在做」变成有片子的那一下，片子是迎着人出来的（平常打开页面不这样：那会耽误画面）。
 */
export function FilmStatus({ state, say }: { state: string; say: string }) {
  const [said, setSaid] = useState({ at: state, text: "" });
  if (said.at !== state) setSaid({ at: state, text: say });
  const previous = useRef(state);
  /// 画出来之前就把淡入挂上：晚一拍，片子会先硬生生闪一下
  useLayoutEffect(() => {
    if (previous.current.startsWith("making:") && state.startsWith("video:")) arrive();
  }, [state]);
  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(FILM_TITLE_ID)?.focus({ preventScroll: true });
  }, [state]);
  return <p role="status" className="sr-only" data-testid="film-status">{said.text}</p>;
}
