/**
 * 出方案降级的客户面提示（2026-10-29）：只告诉商家这次哪一步 AI 没用上、画面可能差在哪；
 * 原因原文（供应商报错）只进方案 JSON 与运维日志，不给商家看。只引类型：客户端组件也从这里取文案。
 */
import type { Locale } from "@/i18n/config";
import type { PlanningStage } from "@/types/video-generation";

const ISSUE_CODE_PREFIX = "planning_degraded_";

const NOTICES: Record<Locale, Record<PlanningStage, string>> = {
  "en-US": {
    creative_brief: "AI couldn't draft the creative direction this time, so the opening and selling points come straight from your description.",
    visual_reference: "AI couldn't look at your uploaded photos this time, so the product is described from file names only and may not match your photos.",
    consistency_bible: "AI couldn't set one consistent look for the person, place and product this time, so a generic one is used and shots may not match each other.",
    segment_prompts: "AI couldn't write the detailed shot plan this time, so a standard template is used.",
    shot_cards: "AI couldn't plan how to shoot each frame this time, so frames follow a standard rhythm and actions may not carry over between shots. Redo any frame you don't like before approving.",
    story_english: "AI couldn't translate your description for the video model this time, so your original wording is used and the video may follow it less closely.",
    presenter_reference: "AI couldn't load your presenter photo this time, so the first frame was drawn without it and the person may not match your photo.",
    frame_prompt: "AI couldn't take in everything asked of one frame this time: the instructions were too long and got shortened, so it may miss some details. Redo any frame you don't like before approving.",
    director_script: "AI couldn't finish the full shot script this time, so the video is made frame by frame and the pacing will be slower. Cancel and try again later for the fast-cut version.",
  },
  "fr-CA": {
    creative_brief: "Cette fois, l'IA n'a pas pu trouver d'angle créatif\u00a0: l'ouverture et les arguments viennent directement de votre description.",
    visual_reference: "Cette fois, l'IA n'a pas pu regarder vos photos\u00a0: le produit est décrit d'après le nom des fichiers et pourrait ne pas ressembler à vos photos.",
    consistency_bible: "Cette fois, l'IA n'a pas pu fixer l'allure de la personne, du lieu et du produit\u00a0: elle utilise une description générale, et les plans pourraient mal s'accorder.",
    segment_prompts: "Cette fois, l'IA n'a pas pu écrire le détail des plans\u00a0: un modèle standard est utilisé.",
    shot_cards: "Cette fois, l'IA n'a pas pu prévoir chaque image\u00a0: elles suivent un rythme standard, et les gestes pourraient ne pas s'enchaîner d'un plan à l'autre. Refaites celles qui ne vous plaisent pas avant d'approuver.",
    story_english: "Cette fois, l'IA n'a pas pu traduire votre description pour le modèle vidéo\u00a0: vos mots sont utilisés tels quels, et la vidéo pourrait s'en éloigner un peu.",
    presenter_reference: "Cette fois, l'IA n'a pas pu ouvrir la photo de la personne choisie\u00a0: la première image a été faite sans elle, et la personne pourrait être différente.",
    frame_prompt: "Cette fois, l'IA n'a pas pu tenir compte de tout pour l'une des images\u00a0: les consignes étaient trop longues et ont été raccourcies, alors il peut manquer des détails. Refaites celles qui ne vous plaisent pas avant d'approuver.",
    director_script: "Cette fois, l'IA n'a pas pu terminer le scénario plan par plan\u00a0: la vidéo est faite image par image, et le rythme sera plus lent. Annulez et réessayez plus tard pour avoir la version rapide.",
  },
  "zh-CN": {
    creative_brief: "这次 AI 没写成创意方向，开场和卖点直接取自你的描述。",
    visual_reference: "这次 AI 没看成你上传的图，商品只能按文件名来描述，画面里的商品可能和实拍有出入。",
    consistency_bible: "这次 AI 没写成人物、场景和商品的统一设定，改用通用设定，镜头之间可能不够一致。",
    segment_prompts: "这次 AI 没写成详细的镜头安排，改用通用模板。",
    shot_cards: "这次 AI 没写成每一帧的拍法，分镜按通用节奏出图，前后镜头的动作可能接不上。确认前可以重做不满意的帧。",
    story_english: "这次 AI 没把你的描述译成英文，出片时直接用了原话，画面对描述的理解可能会差一些。",
    presenter_reference: "这次 AI 没拿到你选的出镜人物照片，第一帧没带人物参考，出镜的人可能和照片不一样。",
    frame_prompt: "这次 AI 画其中一帧时，画面要求太长被截短了，这一帧可能漏掉部分要求。确认前可以重做不满意的帧。",
    director_script: "这次 AI 没能写出完整的镜头脚本，改用了按故事分帧的常规做法：镜头节奏会慢一些。想要快节奏的版本，可以取消这一轮稍后再试。",
  },
};

/** 一步一句。质量评审存进方案 JSON 的那一份固定写英文，不跟界面语言走。 */
export function planningDegradationNotice(stage: PlanningStage, locale: Locale): string {
  return NOTICES[locale][stage];
}

/** 质量评审里这类提醒的 code：一步一个。 */
export function planningDegradationIssueCode(stage: PlanningStage): string {
  return `${ISSUE_CODE_PREFIX}${stage}`;
}

/** 质量评审 code → 是哪一步降级；不是这类提醒 → null。 */
export function planningStageFromIssueCode(code: string): PlanningStage | null {
  if (!code.startsWith(ISSUE_CODE_PREFIX)) return null;
  const stage = code.slice(ISSUE_CODE_PREFIX.length);
  return Object.hasOwn(NOTICES["en-US"], stage) ? (stage as PlanningStage) : null;
}
