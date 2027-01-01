/**
 * 平台界面安全区（2026-11-09 · 抖音发布包；2026-12-31 补上 TikTok / Reels / Shorts）。
 *
 * 竖版成片在信息流里会被平台界面盖住一部分：底部是账号名、文案、音乐条和行动按钮，右侧一列是
 * 头像、点赞、评论、分享，顶部是页签。字幕、落款和角标落进这些区域等于白烧。这里是「平台 → 留白」的
 * 唯一一张表，字幕烧录的边距、片尾落款、「AI 生成」角标、角标 Logo 的落点都从这里取。
 *
 * 纯数据 + 纯函数：不引任何服务端模块，客户端与服务端都能安全 import。
 */

export interface PlatformSafeZone {
  /** 顶部留白（占画面高度） */
  topRatio: number;
  /** 底部留白（占画面高度） */
  bottomRatio: number;
  /** 左侧留白（占画面宽度） */
  leftRatio: number;
  /** 右侧留白（占画面宽度） */
  rightRatio: number;
  /** 字幕和落款的左侧留白（占画面宽度）；它们的右侧留白就是 rightRatio */
  captionLeftRatio: number;
}

/** 抖音竖版信息流：底部约 20%、右侧按钮列约 14%、顶部页签约 10%；左侧没有界面。 */
export const DOUYIN_SAFE_ZONE: PlatformSafeZone = {
  topRatio: 0.1,
  bottomRatio: 0.2,
  leftRatio: 0.04,
  rightRatio: 0.14,
  captionLeftRatio: 0.04,
};

/**
 * 竖版短视频通用的一份：每条边都取几家官方广告规范里盖得最多的那一家，一条片子发到哪里都不被盖住
 * （商家多半几家都发，而且创作页缺省就是「不限平台」）。
 *   - 顶部 15%、右侧 18%：YouTube（1080×1920 里 288 / 192 像素）；底部 35%：YouTube（672 像素）和 Meta；左侧 6%：Meta；
 *   - 字幕和落款两边都留 18%，居中。TikTok 的广告模板建议画面 44% 往下只用到 780 / 1080：照着做，字幕会偏左
 *     一成多，看着像没对齐。所以只让开 885 像素以右，最长的那几行会伸进模板建议的留白里一点。
 */
export const VERTICAL_SAFE_ZONE: PlatformSafeZone = {
  topRatio: 0.15,
  bottomRatio: 0.35,
  leftRatio: 0.06,
  rightRatio: 0.18,
  captionLeftRatio: 0.18,
};

export function isDouyinPlatform(platform: string | null | undefined): boolean {
  return platform?.trim().toLowerCase() === "douyin";
}

/** 竖版成片在这个平台上的安全区；没选平台、或不是抖音，都按通用的那一份。 */
export function platformSafeZone(platform: string | null | undefined): PlatformSafeZone {
  return isDouyinPlatform(platform) ? DOUYIN_SAFE_ZONE : VERTICAL_SAFE_ZONE;
}

/** 导演方案里的安全区说明（DirectorPlan.editingPlan.safeAreaNotes）。 */
export function safeAreaNotesFor(platform: string | null | undefined): string {
  if (isDouyinPlatform(platform)) {
    return (
      "Keep captions and key product details out of the bottom 20% (Douyin caption and music bar), " +
      "the right-hand 14% (avatar / like / comment / share button column) and the top 10% (feed tabs)."
    );
  }
  return (
    "Keep captions and key product details out of the bottom 35% and the top 15% (app captions, buttons and tabs), " +
    "the right-hand 18% (button column) and the left-hand 6%."
  );
}

export interface CaptionMargins {
  marginL: number;
  marginR: number;
  marginV: number;
}

/**
 * 字幕烧录边距（ASS 坐标 = 输出分辨率）；片尾落款占的也是底部字幕这个位置。只有竖版才有界面遮挡：
 * 横版 / 方版在信息流里上下留黑，平台界面盖不到画面，用固定边距。
 *   - 底部 / 居中字幕：下边距抬到安全线之上，右边距让开按钮列；
 *   - 顶部字幕：上边距让开页签。
 */
export function captionMarginsFor(args: {
  platform?: string | null;
  width: number;
  height: number;
  position: "top" | "center" | "bottom";
}): CaptionMargins {
  const { width, height } = args;
  /// 不管有没有界面遮挡，字都不贴着画面边
  const side = Math.round((Math.min(width, height) * 80) / 1080);
  if (height <= width) return { marginL: side, marginR: side, marginV: Math.round((height * 90) / 1080) };
  const zone = platformSafeZone(args.platform);
  return {
    /// 向上取整：留白只多不少
    marginL: Math.max(side, Math.ceil(width * zone.captionLeftRatio)),
    marginR: Math.ceil(width * zone.rightRatio),
    marginV:
      args.position === "top"
        ? Math.round(height * zone.topRatio)
        : /// 安全线之上再留一点呼吸，字幕描边不贴线
          Math.ceil(height * zone.bottomRatio) + Math.round(height * 0.008),
  };
}
