"use client";

import { SubtitleDownloadLink } from "@/components/library/subtitle-download-link";
import { useFileName } from "@/components/library/use-file-name";
import { VideoDownloadLink } from "@/components/library/video-download-link";

type Dated = {
  /** 文件名里服务端定的那一截（名字、语言、片长），和这条片是哪一刻做的：哪一天由浏览器按商家的时区接上 */
  fileStem: string;
  madeAt: string;
  label: string;
};

/** 成片页上的下载：文件名带着商家自己那边的日期。 */
export function DatedVideoDownload({ videoUrl, variant, ...file }: Dated & { videoUrl: string; variant?: "default" | "outline" }) {
  return <VideoDownloadLink videoUrl={videoUrl} filename={`${useFileName(file.fileStem, file.madeAt)}.mp4`} label={file.label} variant={variant} />;
}

export function DatedSubtitleDownload({ subtitleFileUrl, ...file }: Dated & { subtitleFileUrl: string }) {
  return <SubtitleDownloadLink subtitleFileUrl={subtitleFileUrl} filename={`${useFileName(file.fileStem, file.madeAt)}.srt`} label={file.label} />;
}
