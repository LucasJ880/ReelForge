import type { Locale } from "@/i18n/config";

/**
 * 换个开头（2026-11-10）：同一件商品换一种开场方式再拍一条，是做矩阵 / 跑量最常见的下一步。
 *
 * 选了哪一种现在单独一项交给写手（请求里的 openingAngle → DIRECTOR_OPENING_BRIEFS），direction 是给商家看的说明。
 * 以前是把 direction 补在描述末尾让写手自己找：那些旧描述还在订单和故事板里，所以认出来、去掉它的几个函数要留着，
 * 中英两种的句子也一个字不能改（改了旧描述就认不出来了）。法语是 2027-01 加的，从来没补进过描述，可以改。
 *
 * 纯函数与常量：客户端组件、脚本、测试共用，不引服务端模块。
 */
export const HOOK_ANGLES = [
  {
    id: "pain",
    "en-US": { label: "Start with the problem", direction: "Open on the hassle of not having it (one small, visible awkward moment), then bring the product in to fix it." },
    "fr-CA": { label: "Commencer par le problème", direction: "On montre d’abord ce qui cloche sans le produit (un petit moment gênant, bien visible), puis il arrive et règle le problème." },
    "zh-CN": { label: "先拍问题", direction: "开头先拍没有它时的麻烦（一个看得见的小窘境），再让商品出场解决。" },
  },
  {
    id: "result",
    "en-US": { label: "Start with the result", direction: "Make the very first shot the result after using it, then go back and show how it got there." },
    "fr-CA": { label: "Le résultat d’abord", direction: "La toute première image montre le résultat, puis on revient en arrière pour voir comment on y est arrivé." },
    "zh-CN": { label: "先看结果", direction: "开头第一个画面就是用完之后的效果，再回头交代是怎么做到的。" },
  },
  {
    id: "detail",
    "en-US": { label: "Start with a close-up", direction: "Open on a close-up of the product's most tactile detail, hold a beat, then pull back to show who is using it and where." },
    "fr-CA": { label: "Commencer par un détail", direction: "On commence par un gros plan du plus beau détail du produit, on s’y arrête un instant, puis on recule pour voir qui s’en sert, et où." },
    "zh-CN": { label: "先看细节", direction: "开头先给商品最有质感的一个细节特写，停一拍，再拉开交代是谁在什么场合用它。" },
  },
  {
    id: "contrast",
    "en-US": { label: "Before and after", direction: "Open by putting before and after side by side so the difference is obvious at a glance, then show it in use." },
    "fr-CA": { label: "Avant et après", direction: "La même scène deux fois, d’abord sans votre produit, puis avec lui. Pour la beauté et la santé, on ne compare jamais un visage ou un corps." },
    "zh-CN": { label: "先看前后对比", direction: "开头把用之前和用之后放在一起对比，一眼看出差别，再展示使用过程。" },
  },
] as const satisfies ReadonlyArray<{ id: string } & Record<Locale, { label: string; direction: string }>>;

export type HookAngleId = (typeof HOOK_ANGLES)[number]["id"];
export const HOOK_ANGLE_IDS = ["pain", "result", "detail", "contrast"] as const satisfies readonly HookAngleId[];

/// 补进过旧描述的只有这两种语言的句子
const SAVED_IN = { zh: "zh-CN", en: "en-US" } as const satisfies Record<string, Locale>;

/** 只剩引子、后面没有内容的那一行（引子后面还跟着商家自己写的字就不动）。 */
const SOAK_LEAD_IN = /(?:^|\n)[ \t]*开头钩子（[^）\n]{1,20}）[：:][ \t]*(?=\n|$)/gu;

const ALL_DIRECTIONS: readonly string[] = HOOK_ANGLES.flatMap((angle) => Object.values(SAVED_IN).map((locale) => angle[locale].direction));

/** 把描述里已经带着的「开头方向」句子都去掉（不管是哪种语言加的），还原成商家自己写的部分。 */
export function stripHookAngle(prompt: string): string {
  let text = prompt;
  for (const direction of ALL_DIRECTIONS) text = text.split(direction).join("");
  return text
    /// 压测脚本出的片，方向句前面带「开头钩子（痛点开场）：」这样的引子；句子去掉后引子也一起去掉，不留半截
    .replace(SOAK_LEAD_IN, "")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/** 描述里现在带的是哪个开头方向；没带 → null。 */
export function detectHookAngle(prompt: string): HookAngleId | null {
  for (const angle of HOOK_ANGLES) {
    if (Object.values(SAVED_IN).some((locale) => prompt.includes(angle[locale].direction))) return angle.id;
  }
  return null;
}

/// 「先看前后对比」在页面上说的话和交给写手的不一样：存着的那句不能动（旧描述靠它认），页面要多说一句不比什么
const CONTRAST_ON_PAGE: Record<Locale, string> = {
  "en-US": "The same scene twice: first without your product, then with it. For beauty and health products we never compare a face or body before and after.",
  "fr-CA": "La même scène deux fois\u00a0: d’abord sans votre produit, puis avec lui. Pour la beauté et la santé, on ne compare jamais un visage ou un corps avant et après.",
  "zh-CN": "同一个场景拍两次：先是没有它，再是有了它。美妆、健康类商品不拿脸和身体做用前用后的对比。",
};

/** 创作页上这种开头下面的那句说明。 */
export function hookAngleOnPage(angle: (typeof HOOK_ANGLES)[number], locale: Locale): string {
  /// 存着的英文句子里是直撇号，拿来认旧描述的，不能改；摆到页面上换成弯的
  return angle.id === "contrast" ? CONTRAST_ON_PAGE[locale] : angle[locale].direction.replaceAll("'", "’");
}
