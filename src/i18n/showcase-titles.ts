import type { Locale } from "./config";

/**
 * 成品库里那几条样片的名字，键是订单 id（见 showcase-allowlist.ts）。
 *
 * 样片每个账号都看得到，库里存的却是当初的中文标题：魁北克的新商家第一次打开成品库，满屏都是看不懂的字；
 * 那些标题还自称「爆款广告」，没有数据能证明。所以三种语言的名字都从这里取，只说片子里有什么，不改库里的记录。
 * 新加的样片没写在这里就照库里的标题显示（有测试提醒）。别超过 TITLE_MAX_WIDTH（约 22 个汉字 / 44 个字母），超了会被截断。
 */
export const SHOWCASE_TITLES: Readonly<Record<string, Record<Locale, string>>> = {
  cmr8j6ge70001linzcmvaoilf: {
    "zh-CN": "窗帘：奶油色的卧室",
    "en-US": "Curtains: a bedroom in cream tones",
    "fr-CA": "Rideaux\u00a0: une chambre aux tons crème",
  },
  cmr8j6se9000clinztc4wrw2w: {
    "zh-CN": "遮光窗帘：卧室大变样",
    "en-US": "Blackout curtains: a bedroom makeover",
    "fr-CA": "Rideaux occultants\u00a0: une chambre transformée",
  },
  cmr8j70vt000nlinz3xffsqur: {
    "zh-CN": "窗帘：清晨不再刺眼",
    "en-US": "Curtains: no more morning glare",
    "fr-CA": "Rideaux\u00a0: fini le soleil aveuglant du matin",
  },
  cmr8j7baz000ylinzcnwkuxq0: {
    "zh-CN": "白纱帘：一屋子柔光",
    "en-US": "White sheers: soft light in the room",
    "fr-CA": "Voilages blancs\u00a0: une lumière toute douce",
  },
  cmr8j7imr0019linzg7sk5tbq: {
    "zh-CN": "窗帘：通顶的玻璃门",
    "en-US": "Curtains for floor-to-ceiling glass doors",
    "fr-CA": "Rideaux pour portes vitrées pleine hauteur",
  },
};
