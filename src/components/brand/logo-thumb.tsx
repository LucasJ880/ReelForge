"use client";

import { useLogoTile } from "@/components/brand/use-logo-plate";
import { cn } from "@/lib/utils";

/** 开关旁边的小 Logo：让商家看清片子上用的是哪一张。 */
export function LogoThumb({ url }: { url: string }) {
  const tile = useLogoTile(url);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className={cn("h-8 w-auto max-w-24 shrink-0 rounded-(--radius-sm) object-contain p-1", tile)} />
  );
}
