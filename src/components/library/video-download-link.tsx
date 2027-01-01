import { getDownloadUrl } from "@vercel/blob";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

type VideoDownloadLinkProps = {
  videoUrl: string;
  label: string;
  filename: string;
  /** 手机上能直接分享时，下载退成次要按钮 */
  variant?: "default" | "outline";
};

export function getCustomerDownloadUrl(videoUrl: string): string {
  return getDownloadUrl(videoUrl);
}

export function VideoDownloadLink({ videoUrl, label, filename, variant = "default" }: VideoDownloadLinkProps) {
  return (
    <Button
      render={
        <a
          href={getCustomerDownloadUrl(videoUrl)}
          download={filename}
        />
      }
      variant={variant}
    >
      <Download aria-hidden />
      {label}
    </Button>
  );
}
