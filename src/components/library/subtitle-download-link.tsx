import { getDownloadUrl } from "@vercel/blob";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

type SubtitleDownloadLinkProps = {
  subtitleFileUrl: string;
  label: string;
  filename: string;
};

/**
 * 字幕文件在存储域名上，浏览器不认跨域的 download 属性：直接链过去，手机上会打开一整页文字。
 * 和成片用同一种地址（getDownloadUrl），让存储按附件返回。
 */
export function SubtitleDownloadLink({
  subtitleFileUrl,
  label,
  filename,
}: SubtitleDownloadLinkProps) {
  return (
    <Button render={<a href={getDownloadUrl(subtitleFileUrl)} download={filename} />} variant="ghost">
      <FileText aria-hidden />
      {label}
    </Button>
  );
}
