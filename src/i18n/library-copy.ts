import type { Locale } from "@/i18n/config";
import type { PluralForms } from "@/i18n/format";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 成品库那面墙上的话：搜索、筛选、四栏的名字、每一格上的动作。成片页自己的话在 film-page-copy。 */
export interface LibraryCopy {
  search: string;
  product: string;
  allProducts: string;
  language: string;
  allLanguages: string;
  /// 片里说的语言，写全称；格子上那一行用 short
  languages: Record<SpokenLanguage, { name: string; short: string }>;
  liked: string;
  found: PluralForms;
  nothingFound: string;
  showAll: string;
  making: {
    title: string;
    /// 还没轮到
    queued: string;
    filming: string;
    finishing: string;
    /// 做好的片正在重拍 / 正在换字幕、落款
    again: string;
    changing: string;
    usual: string;
    usualFinishing: string;
    open: string;
  };
  scripts: {
    title: string;
    keptDays: PluralForms;
    keptToday: string;
    continue: string;
    remove: { action: string; title: string; body: string; confirm: string; keep: string; failed: string };
  };
  finished: {
    title: string;
    more: string;
    likedMark: string;
    sample: string;
    menu: string;
    download: string;
    downloadBranded: string;
    copyPost: string;
    copied: string;
    copyFailed: string;
    open: string;
    newVersion: string;
  };
  failed: {
    title: string;
    /// 只有自己取消的、没有没做成的时候，这一栏叫什么
    titleCancelled: string;
    cancelled: string;
    notice: PluralForms;
    noneCounted: string;
    see: string;
    markSeen: string;
    markAll: string;
    markAllTitle: PluralForms;
    markAllBody: string;
    markAllKeep: string;
    markFailed: string;
    seen: string;
    showRest: PluralForms;
    change: string;
  };
  status: { updated: string };
  /// 一条视频的页面上新添的话；各个状态原有的话在 film-page-copy
  video: {
    play: string;
    check: string;
    /// 只在这一页有「重拍」那一栏时接在 check 后面
    checkRemake: string;
    postTitle: string;
    labelHow: string;
    labelInFile: string;
    ways: {
      changeCost: string;
      againCost: string;
      another: string;
      anotherCost: string;
      anotherIntro: string;
      language: string;
      opening: string;
      openingAny: string;
      write: string;
      changeFirst: string;
      nothingChanged: string;
    };
    details: { title: string; lines: string; carries: string; made: string; steps: string };
    waiting: { meanwhile: string; lines: string };
    became: { ready: string; failed: string; cancelled: string; newVersion: string };
    tooLong: string;
    pickReason: string;
    closeUnsent: { title: string; body: string; close: string; keep: string };
  };
}

const COPY: Record<Locale, LibraryCopy> = {
  "en-US": {
    search: "Search your videos",
    product: "Products",
    allProducts: "All products",
    language: "Languages",
    allLanguages: "All languages",
    languages: {
      "en-CA": { name: "English", short: "EN" },
      "fr-CA": { name: "French", short: "FR" },
      "zh-CN": { name: "Mandarin", short: "ZH" },
    },
    liked: "Liked",
    found: { one: "{n} video found", other: "{n} videos found" },
    nothingFound: "Nothing in your library matches.",
    showAll: "Show all videos",
    making: {
      title: "Being made",
      queued: "Waiting to start",
      filming: "Making the footage",
      finishing: "Adding captions",
      again: "Being remade",
      changing: "Captions and end card being changed",
      usual: "usually 10 to 15 minutes",
      usualFinishing: "a minute or two",
      open: "Follow",
    },
    scripts: {
      title: "Scripts waiting",
      keptDays: { one: "Kept {n} more day", other: "Kept {n} more days" },
      keptToday: "Kept for less than a day",
      continue: "Continue",
      remove: { action: "Remove", title: "Remove this script?", body: "Your photos are kept, and nothing was used up.", confirm: "Remove the script", keep: "Keep it", failed: "That didn’t work. Try again." },
    },
    finished: {
      title: "Finished",
      more: "Show more",
      likedMark: "Liked",
      sample: "Sample",
      menu: "More",
      download: "Download",
      downloadBranded: "Download the version with your brand",
      copyPost: "Copy post text",
      copied: "Post text copied.",
      copyFailed: "Copying didn’t work. Open the video and copy the text there.",
      open: "Open",
      newVersion: "New version being made",
    },
    failed: {
      title: "Didn’t work",
      titleCancelled: "Cancelled",
      cancelled: "Cancelled",
      notice: { one: "{n} video didn’t work.", other: "{n} videos didn’t work." },
      noneCounted: "None of these counted toward your videos this month.",
      see: "See what happened",
      markSeen: "Mark as seen",
      markAll: "Mark all as seen",
      markAllTitle: { one: "Mark {n} video as seen?", other: "Mark all {n} as seen?" },
      markAllBody: "They move to “Seen” at the end of this list. Nothing is deleted.",
      markAllKeep: "Not now",
      markFailed: "That didn’t save. Try again.",
      seen: "Seen",
      showRest: { one: "Show {n} more", other: "Show {n} more" },
      change: "Change the photos or description",
    },
    status: { updated: "Your library was updated." },
    video: {
      play: "Play the video",
      check: "Watch it to the end before you post it. Check the product’s shape, colour and logo, and every price: AI can get them wrong.",
      checkRemake: "If something is off, you can remake it further down; that doesn’t use up another video.",
      postTitle: "Text for your post",
      labelHow: "How",
      labelInFile: "The file you download carries the “AI-generated” label in the picture.",
      ways: {
        changeCost: "Free, a minute or two",
        againCost: "Free, same script, another take",
        another: "Make another",
        anotherCost: "Uses one of your videos",
        anotherIntro: "Each of these makes a new video. You see a new script first; the video then uses one of your videos this month.",
        language: "Language",
        opening: "Opening",
        openingAny: "The AI director chooses",
        write: "Write the new script",
        changeFirst: "Change the photos or description first",
        nothingChanged: "Nothing to update yet. Change something above first.",
      },
      details: { title: "Details", lines: "What it says", carries: "In the file", made: "Made", steps: "How far it got" },
      waiting: { meanwhile: "Make another while you wait", lines: "What it will say" },
      became: {
        ready: "Your video is ready.",
        failed: "This video didn’t work.",
        cancelled: "This video is cancelled.",
        newVersion: "The new version is in place.",
      },
      tooLong: "That’s {n} over the limit of {max} characters. Shorten it to send it.",
      pickReason: "Pick a reason or write a note, then send.",
      closeUnsent: { title: "Close without sending?", body: "What you wrote won’t be kept.", close: "Close", keep: "Keep writing" },
    },
  },
  "fr-CA": {
    search: "Chercher dans vos vidéos",
    product: "Produits",
    allProducts: "Tous les produits",
    language: "Langues",
    allLanguages: "Toutes les langues",
    languages: {
      "en-CA": { name: "Anglais", short: "EN" },
      "fr-CA": { name: "Français", short: "FR" },
      "zh-CN": { name: "Mandarin", short: "ZH" },
    },
    liked: "Aimées",
    found: { one: "{n}\u00a0vidéo trouvée", other: "{n}\u00a0vidéos trouvées" },
    nothingFound: "Rien ne correspond dans votre bibliothèque.",
    showAll: "Voir toutes les vidéos",
    making: {
      title: "En création",
      queued: "En attente de son tour",
      filming: "Création des plans",
      finishing: "Ajout des sous-titres",
      again: "Nouvelle version en création",
      changing: "Sous-titres et carte de fin en cours de changement",
      usual: "de 10 à 15\u00a0minutes d’habitude",
      usualFinishing: "une minute ou deux",
      open: "Suivre",
    },
    scripts: {
      title: "Scénarios en attente",
      keptDays: { one: "Conservé encore {n}\u00a0jour", other: "Conservé encore {n}\u00a0jours" },
      keptToday: "Conservé moins d’un jour encore",
      continue: "Continuer",
      remove: { action: "Retirer", title: "Retirer ce scénario?", body: "Vos photos sont conservées, et rien n’a été compté.", confirm: "Retirer le scénario", keep: "Le garder", failed: "Ça n’a pas fonctionné. Réessayez." },
    },
    finished: {
      title: "Terminées",
      more: "En voir plus",
      likedMark: "Aimée",
      sample: "Exemple",
      menu: "Plus",
      download: "Télécharger",
      downloadBranded: "Télécharger la version avec votre marque",
      copyPost: "Copier le texte de la publication",
      copied: "Texte de la publication copié.",
      copyFailed: "La copie n’a pas fonctionné. Ouvrez la vidéo et copiez le texte à partir de là.",
      open: "Ouvrir",
      newVersion: "Nouvelle version en création",
    },
    failed: {
      title: "N’ont pas fonctionné",
      titleCancelled: "Annulées",
      cancelled: "Annulée",
      notice: { one: "{n}\u00a0vidéo n’a pas fonctionné.", other: "{n}\u00a0vidéos n’ont pas fonctionné." },
      noneCounted: "Ça ne compte pas dans vos vidéos du mois.",
      see: "Voir ce qui s’est passé",
      markSeen: "Marquer comme vue",
      markAll: "Tout marquer comme vu",
      markAllTitle: { one: "Marquer {n}\u00a0vidéo comme vue?", other: "Marquer les {n}\u00a0vidéos comme vues?" },
      markAllBody: "Elles passent sous «\u00a0Déjà vues\u00a0», à la fin de cette liste. Rien n’est supprimé.",
      markAllKeep: "Pas maintenant",
      markFailed: "L’enregistrement n’a pas fonctionné. Réessayez.",
      seen: "Déjà vues",
      showRest: { one: "En afficher {n} de plus", other: "En afficher {n} de plus" },
      change: "Changer les photos ou la description",
    },
    status: { updated: "Votre bibliothèque a été mise à jour." },
    video: {
      play: "Lire la vidéo",
      check: "Avant de la publier, regardez-la jusqu’au bout\u00a0: l’IA peut se tromper sur une couleur, un détail, un prix ou un mot de votre étiquette.",
      checkRemake: "Si quelque chose cloche, vous pouvez la refaire plus bas; ça ne compte pas comme une vidéo de plus.",
      postTitle: "Texte de la publication",
      labelHow: "Comment faire",
      labelInFile: "Le fichier que vous téléchargez porte la mention «\u00a0Généré par IA\u00a0» dans l’image.",
      ways: {
        changeCost: "Gratuit, une minute ou deux",
        againCost: "Gratuit, même scénario, nouvelle prise",
        another: "En créer une autre",
        anotherCost: "Compte pour une de vos vidéos",
        anotherIntro: "Chacun de ces choix crée une nouvelle vidéo. Vous voyez d’abord un nouveau scénario; la vidéo compte ensuite dans vos vidéos du mois.",
        language: "Langue",
        opening: "Début",
        openingAny: "Au choix du réalisateur IA",
        write: "Écrire le nouveau scénario",
        changeFirst: "Changer d’abord les photos ou la description",
        nothingChanged: "Rien à mettre à jour pour l’instant. Changez d’abord un réglage ci-dessus.",
      },
      details: { title: "Détails", lines: "Ce qu’elle dit", carries: "Dans le fichier", made: "Création", steps: "Jusqu’où elle s’est rendue" },
      waiting: { meanwhile: "En créer une autre en attendant", lines: "Ce qu’elle dira" },
      became: {
        ready: "Votre vidéo est prête.",
        failed: "Cette vidéo n’a pas fonctionné.",
        cancelled: "Cette vidéo est annulée.",
        newVersion: "La nouvelle version est en place.",
      },
      tooLong: "Il y a {n}\u00a0caractères de trop (maximum\u00a0: {max}). Raccourcissez le texte pour l’envoyer.",
      pickReason: "Choisissez une raison ou écrivez une note, puis envoyez.",
      closeUnsent: { title: "Fermer sans envoyer?", body: "Ce que vous avez écrit ne sera pas conservé.", close: "Fermer", keep: "Continuer d’écrire" },
    },
  },
  "zh-CN": {
    search: "搜你的视频",
    product: "商品",
    allProducts: "全部商品",
    language: "语言",
    allLanguages: "全部语言",
    languages: {
      "en-CA": { name: "英语", short: "英语" },
      "fr-CA": { name: "法语", short: "法语" },
      "zh-CN": { name: "普通话", short: "普通话" },
    },
    liked: "满意的",
    found: { other: "找到 {n} 条" },
    nothingFound: "成品库里没有找到。",
    showAll: "看全部视频",
    making: {
      title: "正在做",
      queued: "排上了，还没开始",
      filming: "正在生成画面",
      finishing: "正在配字幕",
      again: "正在重拍",
      changing: "正在换字幕和片尾落款",
      usual: "一般 10 到 15 分钟",
      usualFinishing: "一两分钟",
      open: "看进度",
    },
    scripts: {
      title: "还没开拍的脚本",
      keptDays: { other: "还留 {n} 天" },
      keptToday: "留不到一天了",
      continue: "接着做",
      remove: { action: "移除", title: "不要这份脚本了？", body: "照片都还在，也没有用掉条数。", confirm: "移除脚本", keep: "留着", failed: "没移除成，再试一次。" },
    },
    finished: {
      title: "做好了",
      more: "再看一些",
      likedMark: "满意",
      sample: "样片",
      menu: "更多",
      download: "下载",
      downloadBranded: "下载带品牌的那一版",
      copyPost: "复制发布文案",
      copied: "发布文案复制好了。",
      copyFailed: "没复制上。点开这条视频，在那里复制。",
      open: "打开",
      newVersion: "新的一版正在做",
    },
    failed: {
      title: "没做成",
      titleCancelled: "取消了的",
      cancelled: "已取消",
      notice: { other: "有 {n} 条没做成。" },
      noneCounted: "没做成的都不算条数。",
      see: "看看怎么回事",
      markSeen: "看过了",
      markAll: "全部看过了",
      markAllTitle: { other: "这 {n} 条都标成看过了？" },
      markAllBody: "它们会挪到这一栏最后的「看过的」里，什么都不会删。",
      markAllKeep: "先不",
      markFailed: "没记上，再试一次。",
      seen: "看过的",
      showRest: { other: "再看 {n} 条" },
      change: "改照片或描述",
    },
    status: { updated: "成品库更新了。" },
    video: {
      play: "播放视频",
      check: "发之前，对着实物看一遍：颜色、大小、商品上的字，还有字幕里的价格。AI 会弄错。",
      checkRemake: "走样了就点下面的「整条重拍」，不算新的一条。",
      postTitle: "发布文案",
      labelHow: "怎么开",
      labelInFile: "下载的文件画面里带着「AI 生成」小字。",
      ways: {
        changeCost: "不算条数，一两分钟",
        againCost: "不算条数，同一份脚本再拍一遍",
        another: "再做一条",
        anotherCost: "算 1 条",
        anotherIntro: "这几种都是新做一条：先给你看新脚本，开拍时算 1 条。",
        language: "语言",
        opening: "开头",
        openingAny: "由 AI 导演定",
        write: "写新脚本",
        changeFirst: "先改照片或描述",
        nothingChanged: "还没有要更新的。先在上面改一样。",
      },
      details: { title: "详细信息", lines: "片里说的话", carries: "文件里带着", made: "做于", steps: "做到了哪一步" },
      waiting: { meanwhile: "趁这会儿再做一条", lines: "片里会说的话" },
      became: { ready: "视频做好了。", failed: "这条没做成。", cancelled: "这条已经取消。", newVersion: "新的一版换上了。" },
      tooLong: "多了 {n} 个字（最多 {max} 个），删短一点再发。",
      pickReason: "选一个原因，或者写一句，再提交。",
      closeUnsent: { title: "不发了，关掉？", body: "写的内容不会留下。", close: "关掉", keep: "接着写" },
    },
  },
};

export function getLibraryCopy(locale: Locale): LibraryCopy {
  return COPY[locale];
}
