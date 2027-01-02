"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";

/** 在不在自己的存储里（主机名构建时由 next.config.ts 算好；没配存储的环境是空的）。 */
function inOwnStore(src: string): boolean {
  const host = process.env.AIVORA_STORE_HOST;
  return Boolean(host) && src.startsWith(`https://${host}/`);
}

/**
 * 商家的照片、画好的开场画面、成片封面：原图常有好几 MB，页面上多半只摆一小张，所以按摆出来的宽度取一张小的。
 * 宽度写在 `sizes` 里（固定大小的写 `width`、`height`），写大了就白下载。
 * 刚从本机选的照片、还指着老地址的封面、小图没取到的时候，放原图。原图也没取到才叫 `onFailed`。
 */
export function StoredPicture({
  src,
  alt,
  onFailed,
  ...rest
}: Omit<ImageProps, "src" | "unoptimized" | "onError"> & { src: string; onFailed?: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const original = failed === src || !inOwnStore(src);
  return <Image {...rest} src={src} alt={alt} unoptimized={original} onError={original ? onFailed : () => setFailed(src)} />;
}
