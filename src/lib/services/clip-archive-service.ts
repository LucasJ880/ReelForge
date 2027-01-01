import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { ownBlobPublicHost } from "@/lib/providers/openai-vision-inline";

/** 要不要存：只存别人那边的 http(s) 地址，已经在自己存储里的不再存一遍。 */
export function needsArchive(url: string, ownHost = ownBlobPublicHost()): boolean {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return false;
  return new URL(url).hostname !== ownHost;
}

/**
 * 拍好的原片存一份到自己的存储，把这一段的地址换成自己的。
 *
 * 供应商的链接能留多久没有保证，而换字幕、换落款、合成没成再来一次，都要重新取一次原片：
 * 链接一失效，这些就都做不了，要修只能花钱重新生成。搭合成的便车存：文件那时已经在本地，也已经确认是完整的。
 * 存不成只记日志：这一次的成片照常，下一次合成再存。
 */
export async function archiveSourceClip(clip: {
  finalVideoId: string;
  url: string;
  filePath: string;
}): Promise<void> {
  if (!needsArchive(clip.url)) return;
  try {
    const { getStorageProvider } = await import("@/lib/storage");
    /// 文件名跟着原地址走：同一个原片重复存是同一个文件，换了原片就是另一个，不会拿到旧缓存
    const name = createHash("sha256").update(clip.url).digest("hex").slice(0, 24);
    const stored = await getStorageProvider().uploadBuffer("renders", await readFile(clip.filePath), {
      key: `source-clips/${clip.finalVideoId}/${name}.mp4`,
      access: "public",
      contentType: "video/mp4",
      overwrite: true,
    });
    /// 带着原地址改：这一段同时被重做换掉了就不动它
    await db.videoJob.updateMany({
      where: { finalVideoId: clip.finalVideoId, outputVideoUrl: clip.url },
      data: { outputVideoUrl: stored.url },
    });
  } catch (error) {
    console.warn("[stitch] source clip not copied to our storage", {
      finalVideoId: clip.finalVideoId,
      error: error instanceof Error ? error.name : "error",
    });
  }
}
