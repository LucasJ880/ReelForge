"use client";

import { useEffect, useRef, useState } from "react";

export const FILM_TITLE_ID = "film-title";

/**
 * 成片页上唯一的一处「说一声」：页面开着的时候这条片换了样子（做好了、没做成、换上了新的一版、到了配字幕那一步），
 * 用一句话告诉读屏的人。原来拿着焦点的按钮要是跟着旧样子一起没了，焦点放到标题上，不掉回页面最上面。
 * `state` 变了才说，第一次打开不说。
 */
export function FilmStatus({ state, say }: { state: string; say: string }) {
  const [said, setSaid] = useState({ at: state, text: "" });
  if (said.at !== state) setSaid({ at: state, text: say });
  const previous = useRef(state);
  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(FILM_TITLE_ID)?.focus({ preventScroll: true });
  }, [state]);
  return <p role="status" className="sr-only" data-testid="film-status">{said.text}</p>;
}
