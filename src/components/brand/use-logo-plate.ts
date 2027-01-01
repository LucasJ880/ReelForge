"use client";

import { useEffect, useState } from "react";
import { signoffLogoPlate, type SignoffLogoPlate } from "@/lib/video-generation/brand-signoff";

const LOOK_AT_PX = 128;

/** 和合成器同一条规则看 Logo 的像素；浏览器不让读这张图（跨站）就当普通 Logo。 */
function plateOf(image: HTMLImageElement): SignoffLogoPlate {
  const scale = Math.min(1, LOOK_AT_PX / Math.max(image.naturalWidth, image.naturalHeight, 1));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return "light";
  try {
    context.drawImage(image, 0, 0, width, height);
    return signoffLogoPlate(context.getImageData(0, 0, width, height).data);
  } catch {
    return "light";
  }
}

/** 这张 Logo 在片尾会垫白色还是深色的底板；还没看清之前是 null。 */
export function useLogoPlate(url: string): SignoffLogoPlate | null {
  const [seen, setSeen] = useState<{ url: string; plate: SignoffLogoPlate } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (current) setSeen({ url, plate: plateOf(image) });
    };
    image.src = url;
    return () => {
      current = false;
    };
  }, [url]);
  return seen?.url === url ? seen.plate : null;
}

/** 页面上摆 Logo 的小方块用哪种底：跟着片尾的底板走。工作台是黑的，一律垫深色的话，多数深色 Logo 会看不见。 */
export function useLogoTile(url: string): string {
  return useLogoPlate(url) === "light" ? "bg-foreground" : "bg-(--brand-tile)";
}
