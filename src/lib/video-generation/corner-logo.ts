/**
 * 右上角 Logo 的版式（大小、位置、怎么画）和顶部字幕从哪一行排起。纯函数、不引服务端模块：
 * 合成器和页面上的预览用的是同一份，预览才和成片对得上。
 */
import { aiBadgeBottom, aiBadgeGeometry } from "@/lib/compliance/ai-generated-badge";
import { VERTICAL_SAFE_ZONE } from "@/lib/video-generation/platform-safe-zone";

/**
 * 角标 Logo 的大小与位置（像素）。接近方形的图形标占竖片宽度的 12%，带字的横排标最宽占 28%；哪种都不比方形的高
 *（顶部字幕从它下面排起，高了字幕就压到商品上）。宽和高始终照图自己的比例：高到顶了宽跟着收，不把图拉扁。
 * 尺寸取偶数，所以在放得下的几种取法里挑比例差得最少的。竖片贴着安全区的上角（平台顶部的页签和右侧的按钮都盖不到），
 * 横片与方片小一号、离边近一些。x / y 是 Logo 左上角。
 */
export function cornerLogoGeometry(
  width: number,
  height: number,
  position: "top-right" | "top-left" = "top-right",
  /// Logo 图自己的宽高比（宽 ÷ 高）；缺省按方形图标
  logoAspect = 1,
): { logoWidth: number; logoHeight: number; x: number; y: number } {
  const portrait = height > width;
  const even = (value: number) => Math.max(2, 2 * Math.round(value / 2));
  const side = even(width * 0.122 * (portrait ? 1 : 0.62));
  const widest = logoAspect >= 1.6 ? even(width * 0.28 * (portrait ? 1 : 0.62)) : side;
  const tallest = Math.min(side, even(widest / logoAspect));
  /// 先定高再算宽、先定宽再算高，各往上往下取一次偶数：比例差在 1.5% 以内的里面挑最大的，都不在就挑差得最少的
  const evenBelowAndAbove = (value: number) => [Math.floor, Math.ceil].map((round) => Math.max(2, 2 * round(value / 2)));
  const sizes = [
    ...[tallest, tallest - 2].flatMap((tall) => evenBelowAndAbove(tall * logoAspect).map((wide) => [wide, tall])),
    ...evenBelowAndAbove(tallest * logoAspect).flatMap((wide) => evenBelowAndAbove(wide / logoAspect).map((tall) => [wide, tall])),
  ].filter(([wide, tall]) => wide <= widest && tall >= 2 && tall <= tallest) as Array<[number, number]>;
  const off = ([wide, tall]: [number, number]) => Math.abs(wide / tall / logoAspect - 1);
  const close = sizes.filter((size) => off(size) <= 0.015);
  const [logoWidth, logoHeight] =
    (close.length > 0 ? close.sort((a, b) => b[0] * b[1] - a[0] * a[1]) : sizes.sort((a, b) => off(a) - off(b)))[0] ?? [2, 2];
  const left = Math.round(width * (portrait ? VERTICAL_SAFE_ZONE.leftRatio : 0.03));
  const right = Math.round(width * (portrait ? VERTICAL_SAFE_ZONE.rightRatio : 0.03));
  const y = Math.round(height * (portrait ? VERTICAL_SAFE_ZONE.topRatio : 0.05));
  return { logoWidth, logoHeight, x: position === "top-left" ? left : width - logoWidth - right, y };
}

/**
 * 角标怎么画：luma = 白底深色线稿，越深越不透明；alpha = 透明底的图形或字，按它自己的透明度取形状（这两种都染成一个颜色）；
 * original = 照原来的颜色放。
 */
export type CornerLogoMask = "luma" | "alpha" | "original";

/**
 * 看像素定角标怎么画（RGBA，一格四个数，一行 width 格）。染成一个颜色之后还认得出来的才染：填满颜色的圆徽章、
 * 底色不是白的方图，字和图案都在色块里面，染完只剩一块白，所以照原来的颜色放。
 */
export function cornerLogoMask(rgba: ArrayLike<number>, width: number): CornerLogoMask {
  const height = Math.floor(rgba.length / 4 / width);
  const channel = (x: number, y: number, c: number) => rgba[(y * width + x) * 4 + c]!;
  const colours = [0, 1, 2];
  let clear = 0;
  let outline = 0;
  let inside = 0;
  let rim = 0;
  let whiteRim = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = channel(x, y, 3);
      if (alpha < 128) clear += 1;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        rim += 1;
        if (colours.every((c) => channel(x, y, c) >= 240)) whiteRim += 1;
      }
      /// 隔一格比：边缘多半有一格过渡色，挨着比会把一条边看淡
      for (const [nextX, nextY] of [[x + 2, y], [x, y + 2]] as const) {
        if (nextX >= width || nextY >= height) continue;
        const nextAlpha = channel(nextX, nextY, 3);
        if (alpha < 128 !== nextAlpha < 128) outline += 1;
        else if (Math.min(alpha, nextAlpha) >= 250 && colours.some((c) => Math.abs(channel(x, y, c) - channel(nextX, nextY, c)) > 48)) inside += 1;
      }
    }
  }
  /// 透明底：里面的线条有外轮廓的一半长，染成一色就丢了要紧的东西。两种颜色的字不算，字和字之间本来就是透明的
  if (clear > width * height * 0.002) return inside > outline * 0.5 ? "original" : "alpha";
  return whiteRim >= rim * 0.9 ? "luma" : "original";
}

/** 左上的「AI 生成」角标、右上的 Logo 占到画面多高的地方：顶部字幕从它们下面排起。 */
export function topCornersBottom(args: {
  badge: Parameters<typeof aiBadgeGeometry>[0] | null;
  cornerLogoAspect: number | null | undefined;
  width: number;
  height: number;
}): number {
  const bottoms: number[] = [];
  if (args.badge) {
    bottoms.push(aiBadgeBottom(aiBadgeGeometry(args.badge)));
  }
  if (args.cornerLogoAspect) {
    const { y, logoHeight } = cornerLogoGeometry(args.width, args.height, "top-right", args.cornerLogoAspect);
    bottoms.push(y + logoHeight);
  }
  return bottoms.length > 0 ? Math.max(...bottoms) + Math.round(args.height * 0.01) : 0;
}
