import type { Locale } from "@/i18n/config";

/**
 * 公开首页的媒体。大文件在生产 Blob（renders/marketing/…），小文件随仓库带（public/landing/），不走 /brand/* 静态路径。
 *
 *  - hero（首页第一幕 + 登录页左半屏）：2026-10-28 晚换成 Veo 3.1 生成的电影感商品广告镜头
 *    （1920×1080、7 秒、无声），放 landing-1028/。是 AI 画面，页面上必须标「AI 生成」；
 *    不说是用 Aivora 做的，不冒充客户实拍；不出现任何品牌、文字和人。
 *  - proof：给关联方 SunnyShutter 做的三条竖版窗帘广告，540×960、15 秒、静音版，画面里没有文字。
 *  - 「怎么做」的真实例子见文件末尾 LANDING_SCRIPT_SAMPLE。
 *
 * 纯数据、无服务端依赖：客户端组件也能引用。
 */
const BASE = "https://jke9jtodu89xlpcy.public.blob.vercel-storage.com/renders/marketing/landing-1025";
const HERO_BASE = "https://jke9jtodu89xlpcy.public.blob.vercel-storage.com/renders/marketing/landing-1028";

/// 冷暖交替：精华（冷，靛蓝光环与站点主色同调）→ 咖啡（暖）→ 香薰（暖）→ 面霜水花（冷）
const HERO_SCENES = ["serum", "coffee", "candle", "splash"] as const;
export type LandingHeroScene = (typeof HERO_SCENES)[number];

/** phoneVideo 是同一条的手机版（居中裁成 540×960）：原片一条 4–8 MB，竖屏又只看得到中间一条，用流量的人不该下整条。 */
export const LANDING_HERO_SCENES = HERO_SCENES.map((scene) => ({
  scene,
  video: `${HERO_BASE}/hero-${scene}.mp4`,
  phoneVideo: `/landing/hero-${scene}-phone.mp4`,
  poster: `${HERO_BASE}/hero-${scene}.jpg`,
}));

export type LandingFilm = { video: string; poster: string; width: number; height: number };

/// 三种开场各一条：先拍麻烦、前后对比、先看结果。文字在 growth-copy 的 showroom.samples，按同一个键取
export type LandingProof = "problem" | "before_after" | "result";

const proof = (file: string): LandingFilm => ({ video: `${BASE}/${file}.mp4`, poster: `${BASE}/${file}.jpg`, width: 540, height: 960 });

export const LANDING_PROOF_VIDEOS: ReadonlyArray<{ kind: LandingProof; film: LandingFilm }> = [
  { kind: "problem", film: proof("proof-c3-v2a1") },
  { kind: "before_after", film: proof("proof-c2-v2a2") },
  { kind: "result", film: proof("proof-c1") },
];

/**
 * 「怎么做」那一节的真实例子（2026-11-17）：我们自己的测试商品（双面绒毛毯）在导演线路上出的一条 15 秒片。
 * 两张商品图本身也是 AI 出的，页面上要写明，不能叫「实拍」。脚本文字在 growth-copy 的 scriptSample。
 *
 * 中文页放原片。英文、法文页各有一份：从原片顶部裁出 4:5（crop=540:675:0:24，中文字幕和片尾都在裁掉的那一截），
 * 再用仓库自己的 renderAssCaptions（word_by_word 样式，MarginV 抬到 260，免得被播放条压住）按镜头切换的时间，
 * 烧上 scriptSample 里的台词。改台词就得重做这两个文件。
 */
export const LANDING_SCRIPT_SAMPLE: {
  productImages: readonly string[];
  openingFrame: string;
  film: Record<Locale, LandingFilm>;
} = {
  productImages: ["/landing/blanket-input-1.jpg", "/landing/blanket-input-2.jpg"],
  openingFrame: "/landing/blanket-opening.jpg",
  film: {
    "en-US": { video: "/landing/blanket-fmcg-en.mp4", poster: "/landing/blanket-fmcg-en.jpg", width: 720, height: 900 },
    "fr-CA": { video: "/landing/blanket-fmcg-fr.mp4", poster: "/landing/blanket-fmcg-fr.jpg", width: 720, height: 900 },
    "zh-CN": { video: "/landing/blanket-fmcg.mp4", poster: "/landing/blanket-fmcg.jpg", width: 540, height: 960 },
  },
};
