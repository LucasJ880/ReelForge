import type { Locale } from "@/i18n/config";
import { undrawableText } from "@/lib/video-generation/burned-text";

const COPY: Record<Locale, string> = {
  "zh-CN": "片子里显示不出来，会去掉：",
  "en-US": "Can't be shown in the video, so it is left out:",
  "fr-CA": "Ne peut pas s'afficher dans la vidéo et sera retiré\u00a0:",
};

/** 落款里写了片子的字体画不出来的字（表情符号、韩文、阿拉伯文……）：先告诉商家会去掉哪些。 */
export function UnshownText({ text, locale }: { text: string; locale: Locale }) {
  const unshown = undrawableText(text);
  if (unshown.length === 0) return null;
  return (
    <span role="status" className="mt-1.5 block text-pretty text-meta font-normal text-muted-foreground">
      {COPY[locale]} <bdi className="text-foreground">{unshown.join(" ")}</bdi>
    </span>
  );
}
