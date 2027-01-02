import type { Locale } from "@/i18n/config";

/** Logo 这一格会说的几种毛病：文件本身的（传之前就看得出来）、传不上去的、存的时候查出来的。 */
export type LogoProblem = "type" | "heic" | "empty" | "tooLarge" | "tooManyPixels" | "unreadable" | "animated" | "upload";

export interface BrandCopy {
  title: string;
  subtitle: string;
  brandName: string;
  closingLine: string;
  closingLineHint: string;
  closingLineExample: string;
  /** 字数：{count} / {max} */
  count: string;
  logo: string;
  logoFormats: string;
  logoOptional: string;
  uploadLogo: string;
  replaceLogo: string;
  removeLogo: string;
  uploading: string;
  logoProblems: Record<LogoProblem, string>;
  problems: { brand_missing: string; brand_too_long: string; cta_too_long: string };
  save: string;
  saved: string;
  newVideo: string;
  backToScript: string;
  failed: string;
  discard: string;
  discardTitle: string;
  discardBody: string;
  discardConfirm: string;
  keepEditing: string;
  remove: string;
  removeTitle: string;
  removeBody: string;
  removeConfirm: string;
  removed: string;
  cancel: string;
  previewEmpty: string;
  /** 预览里垫的是商家自己的画面时说一声；垫样片时不说 */
  previewOwnScene: string;
  /** 好几个品牌时才出现的那几样 */
  brands: string;
  addAnother: string;
  newBrand: string;
  listName: string;
  useForNewVideos: string;
  usedForNewVideos: string;
}

export const BRAND_COPY: Record<Locale, BrandCopy> = {
  "en-US": {
    title: "Your brand",
    subtitle: "Save your name, a closing line and your logo once. Every new video can end with them.",
    brandName: "Brand name",
    closingLine: "Closing line",
    closingLineHint: "What people should do next. Optional.",
    closingLineExample: "Order at mapleandclay.ca",
    count: "{count} / {max}",
    logo: "Logo",
    logoFormats: "PNG, JPG or WebP. If you have an SVG or PDF, export it as a PNG first.",
    logoOptional: "Optional. You can add it later.",
    uploadLogo: "Upload logo",
    replaceLogo: "Replace",
    removeLogo: "Remove logo",
    uploading: "Uploading your logo",
    logoProblems: {
      type: "We can’t use this format. Choose a PNG, JPG or WebP file.",
      heic: "This is an iPhone HEIC photo, which we can’t read. Take a screenshot of it and upload that, or export it as a PNG.",
      empty: "This file is empty. Choose another one.",
      tooLarge: "This file is too big. Try a smaller version.",
      tooManyPixels: "This picture is too large. Export it at 4000 px or smaller.",
      unreadable: "We can’t open this file. It may be damaged. Export your logo again and upload that.",
      animated: "This logo moves. Upload a still version.",
      upload: "Your logo didn’t upload. Check your internet and try again.",
    },
    problems: {
      brand_missing: "Enter your brand name.",
      brand_too_long: "This name is too long for the end card. It can have up to {n} characters.",
      cta_too_long: "This line is too long for the end card. It can have up to {n} characters.",
    },
    save: "Save",
    saved: "Saved. Your next videos will end with this card, unless you switch it off. Videos you already have stay as they are.",
    newVideo: "New video",
    backToScript: "Back to your script",
    failed: "That didn’t save. Try again.",
    discard: "Discard changes",
    discardTitle: "Discard your changes?",
    discardBody: "What you typed here will be lost.",
    discardConfirm: "Discard",
    keepEditing: "Keep editing",
    remove: "Remove this brand",
    removeTitle: "Remove {name}?",
    removeBody: "It will no longer be offered for new videos. Videos you already have stay as they are.",
    removeConfirm: "Remove",
    removed: "Removed.",
    cancel: "Cancel",
    previewEmpty: "Enter a brand name to see the end card.",
    previewOwnScene: "On the opening frame of your newest video",
    brands: "Your brands",
    addAnother: "Add another brand",
    newBrand: "New brand",
    listName: "Name in your list",
    useForNewVideos: "Use this brand for new videos",
    usedForNewVideos: "Used for new videos",
  },
  "fr-CA": {
    title: "Votre marque",
    subtitle: "Enregistrez une fois votre nom, une phrase de fin et votre logo. Chaque nouvelle vidéo peut se terminer ainsi.",
    brandName: "Nom de la marque",
    closingLine: "Phrase de fin",
    closingLineHint: "Ce que les gens devraient faire ensuite. Facultatif.",
    closingLineExample: "Commandez sur mapleandclay.ca",
    count: "{count} / {max}",
    logo: "Logo",
    logoFormats: "PNG, JPG ou WebP. Si vous avez un SVG ou un PDF, exportez-le d’abord en PNG.",
    logoOptional: "Facultatif. Vous pourrez l’ajouter plus tard.",
    uploadLogo: "Téléverser le logo",
    replaceLogo: "Remplacer",
    removeLogo: "Retirer le logo",
    uploading: "Téléversement du logo en cours",
    logoProblems: {
      type: "Ce format n’est pas pris en charge. Choisissez un fichier PNG, JPG ou WebP.",
      heic: "C’est une photo HEIC d’iPhone, que nous ne pouvons pas lire. Faites-en une capture d’écran et téléversez-la, ou exportez-la en PNG.",
      empty: "Ce fichier est vide. Choisissez-en un autre.",
      tooLarge: "Ce fichier est trop volumineux. Essayez une version plus légère.",
      tooManyPixels: "Cette image est trop grande. Exportez-la à 4000\u00a0px ou moins.",
      unreadable: "Impossible d’ouvrir ce fichier\u00a0: il est peut-être endommagé. Exportez votre logo de nouveau, puis téléversez-le.",
      animated: "Ce logo est animé. Téléversez une version fixe.",
      upload: "Votre logo n’a pas été téléversé. Vérifiez votre accès Internet, puis réessayez.",
    },
    problems: {
      brand_missing: "Entrez le nom de votre marque.",
      brand_too_long: "Ce nom est trop long pour la carte de fin. Il peut avoir jusqu’à {n}\u00a0caractères.",
      cta_too_long: "Cette phrase est trop longue pour la carte de fin. Elle peut avoir jusqu’à {n}\u00a0caractères.",
    },
    save: "Enregistrer",
    saved: "C’est enregistré. Vos prochaines vidéos se termineront par cette carte de fin, sauf si vous la désactivez. Celles que vous avez déjà restent telles quelles.",
    newVideo: "Nouvelle vidéo",
    backToScript: "Retour à votre scénario",
    failed: "L’enregistrement n’a pas fonctionné. Réessayez.",
    discard: "Annuler les modifications",
    discardTitle: "Annuler vos modifications?",
    discardBody: "Ce que vous avez entré ici sera perdu.",
    discardConfirm: "Annuler les modifications",
    keepEditing: "Continuer à modifier",
    remove: "Retirer cette marque",
    removeTitle: "Retirer {name}?",
    removeBody: "Elle ne sera plus proposée pour vos prochaines vidéos. Celles que vous avez déjà restent telles quelles.",
    removeConfirm: "Retirer",
    removed: "La marque est retirée.",
    cancel: "Annuler",
    previewEmpty: "Entrez le nom de la marque pour voir la carte de fin.",
    previewOwnScene: "Sur l’image d’ouverture de votre plus récente vidéo",
    brands: "Vos marques",
    addAnother: "Ajouter une autre marque",
    newBrand: "Nouvelle marque",
    listName: "Nom dans votre liste",
    useForNewVideos: "Utiliser cette marque pour les nouvelles vidéos",
    usedForNewVideos: "Pour les nouvelles vidéos",
  },
  "zh-CN": {
    title: "你的品牌",
    subtitle: "品牌名、结尾那句话和 Logo 存一次，新视频的结尾就能带上。",
    brandName: "品牌名",
    closingLine: "结尾那句话",
    closingLineHint: "想让看的人接下来做什么。可以不填。",
    closingLineExample: "微信搜「林家布艺」",
    count: "{count} / {max}",
    logo: "Logo",
    logoFormats: "PNG、JPG 或 WebP。手里是 SVG 或 PDF 的话，先导出成 PNG。",
    logoOptional: "可以先空着，以后再补。",
    uploadLogo: "上传 Logo",
    replaceLogo: "换一张",
    removeLogo: "拿掉 Logo",
    uploading: "Logo 正在上传",
    logoProblems: {
      type: "这种格式用不了，换 PNG、JPG 或 WebP 文件。",
      heic: "这是 iPhone 的 HEIC 照片，我们读不了。打开它截个图、传截图，或者导出成 PNG。",
      empty: "这个文件是空的，换一个。",
      tooLarge: "文件太大了，换小一点的。",
      tooManyPixels: "这张图太大了，导出成 4000 像素以内的再传。",
      unreadable: "这个文件打不开，可能存坏了。把 Logo 重新导出一次再传。",
      animated: "这张 Logo 会动，传一张不动的。",
      upload: "Logo 没传上去，检查一下网络再试。",
    },
    problems: {
      brand_missing: "填一下品牌名。",
      brand_too_long: "品牌名太长，片尾放不下。最多 {n} 个字。",
      cta_too_long: "这句话太长，片尾放不下。最多 {n} 个字。",
    },
    save: "保存",
    saved: "存好了。之后的新视频会带上这个片尾落款，不想要可以关掉。已经做好的视频不变。",
    newVideo: "新建视频",
    backToScript: "回到刚才的脚本",
    failed: "没存上，再试一次。",
    discard: "不改了",
    discardTitle: "放弃刚才的修改？",
    discardBody: "这里填的内容不会保留。",
    discardConfirm: "放弃修改",
    keepEditing: "接着改",
    remove: "移除这个品牌",
    removeTitle: "移除「{name}」？",
    removeBody: "新视频不会再带上它，已经做好的视频不变。",
    removeConfirm: "移除",
    removed: "已移除。",
    cancel: "取消",
    previewEmpty: "填了品牌名，这里就能看到片尾落款。",
    previewOwnScene: "用的是你最新一条视频的开场画面",
    brands: "你的品牌",
    addAnother: "再加一个品牌",
    newBrand: "新品牌",
    listName: "在列表里叫什么",
    useForNewVideos: "新视频用这个品牌",
    usedForNewVideos: "新视频在用",
  },
};
