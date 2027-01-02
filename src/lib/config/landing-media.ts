import type { Locale } from "@/i18n/config";

/**
 * 公开首页的媒体。大文件在生产 Blob（renders/marketing/…），小文件随仓库带（public/landing/），不走 /brand/* 静态路径。
 *
 *  - 首屏（首页第一屏 + 登录页左半屏）：LANDING_HERO，AI 画的窗边木桌，冬天一张、其余三季一张，桌上的手机放着同一条毛毯广告的短剪。
 *    照片里不出现任何品牌和人；页面上写明照片和广告都是 AI 生成的。
 *  - proof：给关联方 SunnyShutter 做的三条竖版窗帘广告，540×960、15 秒、静音版，画面里没有文字。
 *  - 「怎么做」的真实例子见文件末尾 LANDING_SCRIPT_SAMPLE。
 *
 * 纯数据、无服务端依赖：客户端组件也能引用。
 */
const BASE = "https://jke9jtodu89xlpcy.public.blob.vercel-storage.com/renders/marketing/landing-1025";

export type LandingFilm = { video: string; poster: string; width: number; height: number };

export type Season = "winter" | "summer";

/** 窗外是什么季节：多伦多 12 月到 3 月是雪，其余月份是绿树。在服务器上算，页面打开时画面不会换一下。 */
export function torontoSeason(now = new Date()): Season {
  const month = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "numeric" }).format(now));
  return month === 12 || month <= 3 ? "winter" : "summer";
}

/**
 * 首屏。picture 是 1.791:1 的照片，两个季节里桌上的东西位置一样；手机的位置写在 globals.css 的 .show-phone，换照片要重新量。
 * film 是 LANDING_SCRIPT_SAMPLE 那条片子里的四个镜头（9 秒，能接成一圈），裁成手机屏幕的比例，字幕放大。
 */
export const LANDING_HERO: {
  picture: Record<Season, { avif: string; jpg: string }>;
  film: Record<Locale, LandingFilm>;
} = {
  picture: {
    winter: { avif: "/landing/desk-winter.avif", jpg: "/landing/desk-winter.jpg" },
    summer: { avif: "/landing/desk-summer.avif", jpg: "/landing/desk-summer.jpg" },
  },
  film: {
    "en-US": { video: "/landing/desk-en.mp4", poster: "/landing/desk-en.jpg", width: 448, height: 960 },
    "fr-CA": { video: "/landing/desk-fr.mp4", poster: "/landing/desk-fr.jpg", width: 448, height: 960 },
    "zh-CN": { video: "/landing/desk-zh.mp4", poster: "/landing/desk-zh.jpg", width: 448, height: 960 },
  },
};

/// 三种开场各一条：先拍麻烦、前后对比、先看结果。文字在 growth-copy 的 showroom.samples，按同一个键取
export type LandingProof = "problem" | "before_after" | "result";

const proof = (file: string): LandingFilm => ({ video: `${BASE}/${file}.mp4`, poster: `${BASE}/${file}.jpg`, width: 540, height: 960 });

export const LANDING_PROOF_VIDEOS: ReadonlyArray<{ kind: LandingProof; film: LandingFilm }> = [
  { kind: "problem", film: proof("proof-c3-v2a1") },
  { kind: "before_after", film: proof("proof-c2-v2a2") },
  { kind: "result", film: proof("proof-c1") },
];

/**
 * 一个真实例子（2026-11-17）：我们自己的测试商品（双面绒毛毯）在导演线路上出的一条 15 秒片，摆在「怎么做」那一节。
 * 两张商品图本身也是 AI 出的，页面上要写明，不能叫「实拍」。
 * 脚本文字在 growth-copy 的 scriptSample。
 *
 * 三种语言各一份，由原片改成（2027-01-02）：擦掉烧在画面里的中文字幕和片尾，放到 720×1280，再用仓库自己的
 * renderAssCaptions（9:16、bottom、word_by_word）按镜头切换的时间烧上 scriptSample 里的台词。改台词就得重做这三个文件。
 */
export const LANDING_SCRIPT_SAMPLE: {
  productImages: readonly string[];
  openingFrame: string;
  film: Record<Locale, LandingFilm>;
} = {
  productImages: ["/landing/blanket-input-1.jpg", "/landing/blanket-input-2.jpg"],
  openingFrame: "/landing/blanket-opening.jpg",
  film: {
    "en-US": { video: "/landing/blanket-fmcg-en.mp4", poster: "/landing/blanket-fmcg-en.jpg", width: 720, height: 1280 },
    "fr-CA": { video: "/landing/blanket-fmcg-fr.mp4", poster: "/landing/blanket-fmcg-fr.jpg", width: 720, height: 1280 },
    "zh-CN": { video: "/landing/blanket-fmcg.mp4", poster: "/landing/blanket-fmcg.jpg", width: 720, height: 1280 },
  },
};
