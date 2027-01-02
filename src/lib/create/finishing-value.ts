import type { CaptionPosition, CaptionStyle } from "@/types/video-generation";

/**
 * 压在画面上面的那几样：字幕、右上角 Logo、片尾落款、「AI 生成」小字、发到哪里。
 * 创作页（开拍前）和成片页（做好之后免费改）用同一份；草稿和「再做一条」的预填（服务端）存的也是这个形状，
 * 所以类型放在 lib 这边，组件那边（finishing-value.ts）转出去。
 */
export interface FinishingValue {
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
  cornerLogo: boolean;
  signoffEnabled: boolean;
  signoffBrand: string;
  signoffCta: string;
  /** 落款的品牌名上方带不带 Logo */
  signoffLogo: boolean;
  aiLabel: boolean;
  /** null = TikTok、Reels、Shorts 通用的竖屏 */
  platform: "douyin" | null;
}
