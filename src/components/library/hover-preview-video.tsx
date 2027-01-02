"use client";

import { useState, type ReactNode } from "react";

/**
 * 墙上的一格：平时只有封面（children），鼠标移上来才去取片子，静音放，移开就收。只是给看的，名字和链接在外面那一层。
 * 手指点下去是要打开这一页，不放片。
 */
export function HoverPreviewVideo({ src, children }: { src: string; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  return (
    <span
      className="absolute inset-0"
      onPointerEnter={(event) => setHovered(event.pointerType === "mouse")}
      onPointerLeave={() => setHovered(false)}
    >
      {children}
      {hovered ? (
        <video src={src} autoPlay muted loop playsInline tabIndex={-1} aria-hidden className="absolute inset-0 size-full object-cover" />
      ) : null}
    </span>
  );
}
