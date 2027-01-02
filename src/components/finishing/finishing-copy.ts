import type { Locale } from "@/i18n/config";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { CaptionPosition } from "@/types/video-generation";

export interface FinishingCopy {
  title: string;
  captions: { name: string; hint: string; style: string; position: string; positions: Record<CaptionPosition, string> };
  /** 存了不止一个品牌时，挑这条片用哪个 */
  brand: string;
  cornerLogo: { name: string; hint: string };
  /** 没存过 Logo：{link} 换成去「品牌」页的链接 */
  noLogo: string;
  brandPage: string;
  endCard: {
    name: string;
    hint: string;
    brandName: string;
    brandPlaceholder: string;
    brandMissing: string;
    brandTooLong: string;
    cta: string;
    ctaPlaceholder: string;
    ctaTooLong: string;
    /** 片子念的不是界面这种语言时，结尾那句话下面说一句 */
    ctaIn: Partial<Record<SpokenLanguage, string>>;
    logo: string;
  };
  aiLabel: { name: string; hint: string; douyin: string; carried: string; absent: string };
  target: { name: string; any: string; douyin: string; anyHint: string; douyinHint: string };
  /** 一行话里的几样；第一样的首字母由调用方大写 */
  carries: { captions: string; logo: string; endCard: string; endCardNamed: string; aiLabel: string; nothing: string };
  /** 两幅预览各自底下的那一行 */
  picture: { playing: string; ending: string };
}

export const FINISHING_COPY: Record<Locale, FinishingCopy> = {
  "en-US": {
    title: "On top of the picture",
    captions: {
      name: "Captions",
      hint: "Each spoken line shows in the picture while it is said.",
      style: "Style",
      position: "Position",
      positions: { bottom: "Bottom", center: "Centre", top: "Top" },
    },
    brand: "Brand",
    cornerLogo: { name: "Logo in the corner", hint: "Top right, for the whole video." },
    noLogo: "To add your logo, first save one on the {link} page.",
    brandPage: "Brand",
    endCard: {
      name: "End card",
      hint: "Your name and a closing line over the last two seconds. The video doesn’t get longer.",
      brandName: "Name on the card",
      brandPlaceholder: "e.g. Kiln & Clay",
      brandMissing: "The end card needs a name.",
      brandTooLong: "This name is too long for the end card. Try a shorter one.",
      cta: "Closing line (optional)",
      ctaPlaceholder: "e.g. See more on our profile",
      ctaTooLong: "This line is too long for the end card. Try a shorter one.",
      ctaIn: {
        "fr-CA": "This line is shown as you write it. Write it in French for this video.",
        "zh-CN": "This line is shown as you write it. Write it in Chinese for this video.",
      },
      logo: "Logo above the name",
    },
    aiLabel: {
      name: "“AI-generated” label in the picture",
      hint: "TikTok, Instagram and YouTube ask you to turn on their own AI setting when you post; the video’s page shows you where. This switch also puts a small “AI-generated” line in the top-left corner of the picture. It’s optional, and it can’t be changed once the video is made.",
      douyin: "Douyin requires it, so it is on.",
      carried: "This video carries the “AI-generated” label in the picture. That was set when it was made and can’t be changed.",
      absent: "This video has no “AI-generated” label in the picture, and one can’t be added now. When you post, turn on the app’s own AI label.",
    },
    target: {
      name: "Where you’ll post it",
      any: "TikTok, Reels or Shorts",
      douyin: "Douyin",
      anyHint: "Captions stay clear of these apps’ buttons.",
      douyinHint: "Captions sit higher, clear of Douyin’s buttons, and the “AI-generated” label is always on.",
    },
    carries: {
      captions: "captions",
      logo: "logo",
      endCard: "end card",
      endCardNamed: "end card: {name}",
      aiLabel: "“AI-generated” label",
      nothing: "Nothing on top of the picture",
    },
    picture: { playing: "While it plays", ending: "The last two seconds" },
  },
  "fr-CA": {
    title: "Par-dessus l’image",
    captions: {
      name: "Sous-titres",
      hint: "Chaque réplique s’affiche sur l’image pendant qu’elle est dite.",
      style: "Style",
      position: "Position",
      positions: { bottom: "En bas", center: "Au centre", top: "En haut" },
    },
    brand: "Marque",
    cornerLogo: { name: "Logo dans le coin", hint: "En haut à droite, pendant toute la vidéo." },
    noLogo: "Pour ajouter votre logo, enregistrez-le d’abord dans la page {link}.",
    brandPage: "Marque",
    endCard: {
      name: "Carte de fin",
      hint: "Votre nom et une phrase de fin sur les deux dernières secondes. La vidéo ne s’allonge pas.",
      brandName: "Nom sur la carte",
      brandPlaceholder: "p. ex. Savonnerie des Forges",
      brandMissing: "La carte de fin a besoin d’un nom.",
      brandTooLong: "Ce nom est trop long pour la carte de fin. Essayez plus court.",
      cta: "Phrase de fin (facultatif)",
      ctaPlaceholder: "p. ex. Voyez-en plus sur notre profil",
      ctaTooLong: "Cette phrase est trop longue pour la carte de fin. Essayez plus court.",
      ctaIn: {
        "en-CA": "Cette phrase s’affiche telle quelle. Écrivez-la en anglais pour cette vidéo.",
        "zh-CN": "Cette phrase s’affiche telle quelle. Écrivez-la en chinois pour cette vidéo.",
      },
      logo: "Logo au-dessus du nom",
    },
    aiLabel: {
      name: "Mention «\u00a0Généré par IA\u00a0» sur l’image",
      hint: "Au moment de publier, TikTok, Instagram et YouTube vous demandent d’activer leur propre mention IA; la page de la vidéo vous montre où. Cette option ajoute aussi une petite ligne «\u00a0Généré par IA\u00a0» en haut à gauche de l’image. Elle est facultative et ne se change plus une fois la vidéo créée.",
      douyin: "Douyin l’exige\u00a0: elle est activée.",
      carried: "Cette vidéo porte la mention «\u00a0Généré par IA\u00a0» sur l’image. Ce choix s’est fait à la création et ne se change plus.",
      absent: "Cette vidéo n’a pas la mention «\u00a0Généré par IA\u00a0» sur l’image, et on ne peut plus l’ajouter. Au moment de publier, activez la mention IA de l’application.",
    },
    target: {
      name: "Pour publier sur",
      any: "TikTok, Reels ou Shorts",
      douyin: "Douyin",
      anyHint: "Les sous-titres évitent les boutons de ces applications.",
      douyinHint: "Les sous-titres sont placés plus haut, hors des boutons de Douyin, et la mention «\u00a0Généré par IA\u00a0» est toujours là.",
    },
    carries: {
      captions: "sous-titres",
      logo: "logo",
      endCard: "carte de fin",
      endCardNamed: "carte de fin\u00a0: {name}",
      aiLabel: "mention «\u00a0Généré par IA\u00a0»",
      nothing: "Rien par-dessus l’image",
    },
    picture: { playing: "Pendant la vidéo", ending: "Les deux dernières secondes" },
  },
  "zh-CN": {
    title: "画面上加什么",
    captions: {
      name: "字幕",
      hint: "每句台词念到的时候出现在画面上。",
      style: "字幕样式",
      position: "字幕位置",
      positions: { bottom: "底部", center: "居中", top: "顶部" },
    },
    brand: "品牌",
    cornerLogo: { name: "右上角 Logo", hint: "整条视频都挂着。" },
    noLogo: "想带上 Logo，先到「{link}」页存一张。",
    brandPage: "品牌",
    endCard: {
      name: "片尾落款",
      hint: "最后两秒，画面上出现你的名字和结尾那句话。视频不会变长。",
      brandName: "落款的名字",
      brandPlaceholder: "例：窑与土",
      brandMissing: "片尾落款要有一个名字。",
      brandTooLong: "这个名字太长，片尾放不下，写短一点。",
      cta: "结尾那句话（选填）",
      ctaPlaceholder: "例：主页看更多",
      ctaTooLong: "这一句太长，片尾放不下，写短一点。",
      ctaIn: { "en-CA": "这句话会照原样显示。这条视频说英语，这里也用英语写。", "fr-CA": "这句话会照原样显示。这条视频说法语，这里也用法语写。" },
      logo: "名字上方带 Logo",
    },
    aiLabel: {
      name: "画面上的「AI 生成」小字",
      hint: "发的时候，TikTok、Instagram、YouTube 都会让你打开它们自己的 AI 标签，视频页上会告诉你在哪里开。打开这个开关，画面左上角还会多一行「AI 生成」小字。可开可不开，视频做好之后就改不了了。",
      douyin: "发抖音一定要带，已经打开。",
      carried: "这条视频的画面上带着「AI 生成」小字。这是生成时定的，现在改不了。",
      absent: "这条视频的画面上没有「AI 生成」小字，现在也加不上。发的时候把平台自己的 AI 标签打开。",
    },
    target: {
      name: "发到哪里",
      any: "TikTok、Reels、Shorts、小红书等",
      douyin: "抖音",
      anyHint: "字幕会避开这些 App 的按钮。",
      douyinHint: "字幕放高一点，让开抖音的按钮；画面上一直带「AI 生成」小字。",
    },
    carries: {
      captions: "字幕",
      logo: "Logo",
      endCard: "片尾落款",
      endCardNamed: "片尾落款：{name}",
      aiLabel: "「AI 生成」小字",
      nothing: "画面上什么都不加",
    },
    picture: { playing: "播放时", ending: "最后两秒" },
  },
};
